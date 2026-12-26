import { error } from "@sveltejs/kit";
import { OAuthClient, AtprotoDohHandleResolver, OAuthResponseError, TokenRefreshError, TokenRevokedError } from "@atproto/oauth-client-node";
import type { AuthorizationServerMetadataCache, DpopNonceCache, ProtectedResourceMetadataCache } from "@atproto/oauth-client-node";
import { JoseKey } from "@atproto/jwk-jose";
import type { CloudflareStore } from "./store.server.js";
import { appOrigin } from "./api.server.js";
import { edgeGet, edgePut } from "./edgeCache.server.js";
import { memoryCache } from "./memoryCache.js";
import { finishAfterDisconnect, requestColo } from "./requestScope.server.js";

export type SessionFetch = (pathname: string, init?: RequestInit) => Promise<Response>;

const workerFetch: typeof fetch = (input, init) =>
  init?.redirect === "error"
    ? fetch(input, { ...init, redirect: "manual" })
    : fetch(input, init);

const STORE_RETRIES = 2;
const LOCK_WAIT_MS = 10_000;
const LOCK_RETRY_WAIT_MS = 900;
const STORE_RETRY_WAIT_MS = 1100;
const FRESH_FOR_MS = 60_000;

function refreshTokenOf(raw: unknown): string | undefined {
  const token = (raw as { tokenSet?: { refresh_token?: unknown } } | undefined)?.tokenSet?.refresh_token;
  return typeof token === "string" ? token : undefined;
}

async function withRetry<T>(write: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await write();
    } catch (err) {
      if (attempt >= STORE_RETRIES) throw err;
      console.warn("[oauth] store write failed, retrying:", err);
      await new Promise((r) => setTimeout(r, STORE_RETRY_WAIT_MS));
    }
  }
}

async function shortHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`mado-oauth-events:${text}`));
  return [...new Uint8Array(digest).slice(0, 5)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type SessionEvent = "deleted-same-token" | "deleted-unread" | "kept-refreshed-elsewhere";

function sessionEventReporter(env: App.Platform["env"]) {
  return async (event: SessionEvent, key: string) => {
    console.warn(`[oauth] session ${event}`);
    if (!env.EVENTS) return;
    try {
      const didHash = await shortHash(key);
      env.EVENTS.writeDataPoint({ blobs: [event, requestColo() ?? "?", didHash], doubles: [1], indexes: [event] });
    } catch (err) {
      console.warn("[oauth] writing the session event failed:", err);
    }
  };
}

function wrapDpopStore<T>(
  store: {
    get: (k: string) => Promise<unknown>;
    set: (k: string, v: unknown) => Promise<void>;
    update?: (k: string, v: unknown) => Promise<boolean>;
    del: (k: string) => Promise<void>;
  },
  report?: (event: SessionEvent, key: string) => Promise<void>,
) {
  const seenRefreshToken = new Map<string, string>();
  const known = new Set<string>();
  return {
    async get(key: string): Promise<T | undefined> {
      const raw = (await store.get(key)) as (Record<string, unknown> & { dpopJwk?: Record<string, unknown> }) | undefined;
      if (!raw) return undefined;
      known.add(key);
      const token = refreshTokenOf(raw);
      if (token) seenRefreshToken.set(key, token);
      const { dpopJwk, ...rest } = raw;
      if (!dpopJwk) return raw as T;
      const dpopKey = await JoseKey.fromJWK(dpopJwk);
      return { ...rest, dpopKey } as T;
    },
    async set(key: string, value: T & { dpopKey?: { privateJwk?: Record<string, unknown> } }): Promise<void> {
      const { dpopKey, ...rest } = value as Record<string, unknown> & { dpopKey?: { privateJwk?: Record<string, unknown> } };
      let stored: unknown = value;
      if (dpopKey) {
        const dpopJwk = dpopKey.privateJwk;
        if (!dpopJwk) throw new Error("Private DPoP JWK is missing.");
        stored = { ...rest, dpopJwk };
      }
      const { update } = store;
      if (update && known.has(key)) {
        if (!(await withRetry(() => update(key, stored)))) throw new Error("the session was ended while it was being refreshed");
      } else {
        await withRetry(() => store.set(key, stored));
        known.add(key);
      }
      const token = refreshTokenOf(stored);
      if (token) seenRefreshToken.set(key, token);
    },
    async del(key: string): Promise<void> {
      const seen = seenRefreshToken.get(key);
      if (seen) {
        const current = refreshTokenOf(await store.get(key));
        if (current && current !== seen) {
          await report?.("kept-refreshed-elsewhere", key);
          return;
        }
      }
      seenRefreshToken.delete(key);
      known.delete(key);
      await store.del(key);
      await report?.(seen ? "deleted-same-token" : "deleted-unread", key);
    },
  };
}

let keysetCache: { raw: string; keyset: JoseKey[] } | null = null;

function withKeyOps(jwk: Record<string, unknown>): Record<string, unknown> {
  if (!("use" in jwk)) return jwk;
  const { use, ...rest } = jwk;
  return use === "sig" && !rest.key_ops ? { ...rest, key_ops: ["sign"] } : rest;
}

async function getKeyset(rawKeys: string): Promise<JoseKey[]> {
  if (keysetCache && keysetCache.raw === rawKeys) return keysetCache.keyset;
  const keyset = await Promise.all(
    (JSON.parse(rawKeys) as Record<string, unknown>[]).map((k) => JoseKey.fromJWK(withKeyOps(k)))
  );
  keysetCache = { raw: rawKeys, keyset };
  return keyset;
}

function layeredCache<V>(prefix: string, ttlMs: number, max: number) {
  const memory = memoryCache<V>(ttlMs, max);
  return {
    async get(key: string): Promise<V | undefined> {
      const hit = memory.get(key);
      if (hit !== undefined) return hit;
      const raw = await edgeGet(`${prefix}:${key}`);
      if (raw === null) return undefined;
      try {
        const value = JSON.parse(raw) as V;
        memory.set(key, value);
        return value;
      } catch {
        return undefined;
      }
    },
    async set(key: string, value: V): Promise<void> {
      memory.set(key, value);
      await edgePut(`${prefix}:${key}`, JSON.stringify(value), ttlMs / 1000);
    },
    async del(key: string): Promise<void> {
      memory.del(key);
    },
  };
}

const sharedCaches = {
  dpopNonceCache: layeredCache("oauth-nonce", 60e3, 100) as DpopNonceCache,
  authorizationServerMetadataCache: layeredCache("oauth-as", 600e3, 100) as AuthorizationServerMetadataCache,
  protectedResourceMetadataCache: layeredCache("oauth-pr", 600e3, 100) as ProtectedResourceMetadataCache,
};

export const OAUTH_SCOPE = [
  "atproto",
  "repo:blue.mado.box",
  "repo:blue.mado.koe",
  "repo:blue.mado.answer",
  "repo:app.bsky.feed.post?action=create",
  "repo:app.bsky.graph.follow?action=create",
  "blob:image/*",
  "rpc:app.bsky.actor.getProfile?aud=*",
].join(" ");

export const LEGACY_OAUTH_SCOPE = "atproto transition:generic";

async function withStoreLock<T>(store: CloudflareStore, lockKey: string, fn: () => T | PromiseLike<T>): Promise<T> {
  const token = crypto.randomUUID();
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (Date.now() < deadline) {
    if (await store.acquireLock(lockKey, token, 60)) {
      try {
        return await fn();
      } finally {
        await store.releaseLock(lockKey, token);
      }
    }
    await new Promise((r) => setTimeout(r, LOCK_RETRY_WAIT_MS + Math.floor(Math.random() * 200)));
  }
  throw new Error("timed out waiting for the OAuth lock");
}

type StoredSession = { tokenSet: { sub: string; expires_at?: string } };
type ReadOptions = { noCache?: boolean; allowStale?: boolean };
type SessionGetter = {
  get(sub: string, options?: ReadOptions): Promise<StoredSession>;
  getStored(sub: string): Promise<StoredSession | undefined>;
};

function readFreshWithoutLock(client: OAuthClient): OAuthClient {
  const getter = (client as unknown as { sessionGetter: SessionGetter }).sessionGetter;
  const lockedGet = getter.get.bind(getter);
  getter.get = async (sub, options) => {
    if (!options?.noCache && !options?.allowStale) {
      const stored = await getter.getStored(sub);
      const expiresAt = Date.parse(stored?.tokenSet.expires_at ?? "");
      if (stored?.tokenSet.sub === sub && expiresAt > Date.now() + FRESH_FOR_MS) return stored;
    }
    return lockedGet(sub, options);
  };
  return client;
}

export async function createOAuthClient(
  env: App.Platform["env"],
  store: CloudflareStore,
  deviceKey?: string
): Promise<OAuthClient> {
  const appUrl = appOrigin(env);
  const rawKeys = env.OAUTH_PRIVATE_KEYS ?? "[]";
  const keyset = await getKeyset(rawKeys);

  const sessionKey = (did: string) => (deviceKey ? store.oauthSessionKey(deviceKey, did) : did);

  return readFreshWithoutLock(new OAuthClient({
    fetch: workerFetch,
    handleResolver: new AtprotoDohHandleResolver({
      dohEndpoint: "https://cloudflare-dns.com/dns-query",
      fetch: workerFetch,
    }),
    responseMode: "query",
    ...sharedCaches,
    runtimeImplementation: {
      createKey: (algs) => JoseKey.generate(algs),
      getRandomValues: (n: number) => crypto.getRandomValues(new Uint8Array(n)) as Uint8Array,
      digest: async (bytes, algorithm) => {
        const name = algorithm.name.toUpperCase().replace(/^SHA/, "SHA-");
        return new Uint8Array(await crypto.subtle.digest(name, bytes as unknown as ArrayBuffer));
      },
      requestLock: <T>(name: string, fn: () => T | PromiseLike<T>): Promise<T> =>
        finishAfterDisconnect(withStoreLock(store, deviceKey ? `oauthlock:${deviceKey}:${name}` : `oauthlock:${name}`, fn)),
    },
    clientMetadata: {
      client_id: `${appUrl}/api/oauth/client-metadata.json`,
      client_name: "Mado",
      client_uri: appUrl,
      redirect_uris: [`${appUrl}/api/auth/callback`],
      scope: [...new Set(`${OAUTH_SCOPE} ${LEGACY_OAUTH_SCOPE}`.split(" "))].join(" "),
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "private_key_jwt",
      token_endpoint_auth_signing_alg: "ES256",
      application_type: "web",
      dpop_bound_access_tokens: true,
      jwks_uri: `${appUrl}/api/oauth/jwks.json`,
    } as never,
    allowHttp: appUrl.startsWith("http://"),
    keyset,
    stateStore: wrapDpopStore({
      get: (k) => store.getOAuthState(k),
      set: (k, v) => store.setOAuthState(k, v),
      del: (k) => store.delOAuthState(k),
    }),
    sessionStore: wrapDpopStore({
      get: (k) => store.getOAuthSession(sessionKey(k)),
      set: (k, v) => store.setOAuthSession(sessionKey(k), v),
      update: (k, v) => store.updateOAuthSession(sessionKey(k), v),
      del: (k) => store.delOAuthSession(sessionKey(k)),
    }, sessionEventReporter(env)),
  }));
}

type Unusable = "signed-out" | "unavailable";

async function openSession(
  env: App.Platform["env"],
  store: CloudflareStore,
  did: string,
  deviceKey: string
): Promise<SessionFetch | Unusable> {
  try {
    const client = await createOAuthClient(env, store, deviceKey);
    const session = await client.restore(did);
    return session.fetchHandler.bind(session) as SessionFetch;
  } catch (err) {
    const stored = await store.hasOAuthSession(store.oauthSessionKey(deviceKey, did)).catch(() => true);
    if (!stored) return "signed-out";
    console.warn(`[oauth] opening a session failed: ${describeError(err)}`);
    return "unavailable";
  }
}

export async function restoreOAuthSession(
  env: App.Platform["env"],
  store: CloudflareStore,
  did: string,
  deviceKey: string
): Promise<SessionFetch> {
  const session = await openSession(env, store, did, deviceKey);
  if (session === "signed-out") error(401, "再ログインが必要です");
  if (session === "unavailable") error(503, "ログインの状態を確かめられませんでした。時間をおいてもう一度お試しください");
  return session;
}

export async function restoreAnyOAuthSession(
  env: App.Platform["env"],
  store: CloudflareStore,
  did: string
): Promise<SessionFetch | Unusable> {
  let result: Unusable = "signed-out";
  for (const deviceKey of await store.listDeviceKeysForDid(did)) {
    const session = await openSession(env, store, did, deviceKey);
    if (typeof session === "function") return session;
    if (session === "unavailable") result = session;
  }
  return result;
}

export type OAuthSessionCheck =
  | { status: "valid" }
  | { status: "revoked"; reason: string }
  | { status: "error"; error: unknown };

export async function checkOAuthSession(
  env: App.Platform["env"],
  store: CloudflareStore,
  did: string,
  deviceKey: string
): Promise<OAuthSessionCheck> {
  const key = store.oauthSessionKey(deviceKey, did);
  if (!(await store.hasOAuthSession(key))) return { status: "revoked", reason: "no stored session" };
  try {
    const client = await createOAuthClient(env, store, deviceKey);
    await client.restore(did);
    return { status: "valid" };
  } catch (err) {
    if (isRevocationError(err) && !(await store.hasOAuthSession(key))) {
      return { status: "revoked", reason: describeError(err) };
    }
    return { status: "error", error: err };
  }
}

function isRevocationError(err: unknown): boolean {
  if (err instanceof TokenRevokedError) return true;
  if (!(err instanceof TokenRefreshError)) return false;
  const cause = err.cause;
  return cause instanceof OAuthResponseError && cause.status === 400 && cause.error === "invalid_grant";
}

export function isSubrequestLimitError(err: unknown): boolean {
  return collectErrorText(err).toLowerCase().includes("too many subrequests");
}

export function describeError(err: unknown): string {
  return collectErrorText(err).replace(/did:[a-z]+:[\w.:%-]+/g, "<did>").slice(0, 300);
}

function collectErrorText(err: unknown, depth = 0): string {
  if (err == null || depth > 4) return "";
  if (typeof err === "string") return err;
  if (typeof err !== "object") return String(err);
  const e = err as Record<string, unknown>;
  const fields = [e.message, e.error, e.error_description, e.name, e.code]
    .filter((v) => typeof v === "string")
    .join(" ");
  const cause = e.cause ? " " + collectErrorText(e.cause, depth + 1) : "";
  return fields + cause;
}

export async function endDeviceSession(
  env: App.Platform["env"],
  store: CloudflareStore,
  did: string,
  deviceKey: string
): Promise<void> {
  await revokeOAuthSession(env, store, did, deviceKey);
  await store.forgetDevice(deviceKey, did);
}

export async function revokeOAuthSession(
  env: App.Platform["env"],
  store: CloudflareStore,
  did: string,
  deviceKey: string
): Promise<void> {
  try {
    const client = await createOAuthClient(env, store, deviceKey);
    await client.revoke(did);
  } catch (err) {
    console.warn("[oauth] revoke failed:", err);
  }
}

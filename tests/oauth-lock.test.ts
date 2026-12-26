import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JoseKey } from "@atproto/jwk-jose";
import { CloudflareStore } from "$lib/store.server.js";
import { restoreAnyOAuthSession, restoreOAuthSession } from "$lib/oauth.server.js";
import { d1, kv } from "./fakes.js";

const DID = "did:plc:lockedlockedlockedlocked";
const DEVICE = "devicekeydevicekeydevicekey0001";
const KEY = `${DEVICE}:${DID}`;
const LOCK = `oauthlock:${DEVICE}:@atproto-oauth-client-${DID}`;
const ISSUER = "https://auth.test";
const PDS = "https://pds.test";

let accepted: string;
let refreshed: string[];
let refreshing: () => void | Response | Promise<void | Response>;

const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

beforeEach(() => {
  accepted = "a1";
  refreshed = [];
  refreshing = () => {};
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input as RequestInfo, init);
    const url = new URL(request.url);
    if (url.host === "plc.directory") return json({ "@context": ["https://www.w3.org/ns/did/v1"], id: DID, service: [{ id: "#atproto_pds", type: "AtprotoPersonalDataServer", serviceEndpoint: PDS }] });
    if (url.pathname === "/.well-known/oauth-protected-resource") return json({ resource: PDS, authorization_servers: [ISSUER] });
    if (url.pathname === "/.well-known/oauth-authorization-server")
      return json({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/authorize`,
        token_endpoint: `${ISSUER}/token`,
        pushed_authorization_request_endpoint: `${ISSUER}/par`,
        require_pushed_authorization_requests: true,
        client_id_metadata_document_supported: true,
        response_types_supported: ["code"],
        token_endpoint_auth_methods_supported: ["private_key_jwt"],
        token_endpoint_auth_signing_alg_values_supported: ["ES256"],
        dpop_signing_alg_values_supported: ["ES256"],
      });
    if (url.pathname === "/token") {
      const token = String(new URLSearchParams(await request.text()).get("refresh_token"));
      refreshed.push(token);
      const refused = await refreshing();
      if (refused instanceof Response) return refused;
      const n = Number(token.slice(1)) + 1;
      accepted = `a${n}`;
      return json({ access_token: accepted, refresh_token: `r${n}`, token_type: "DPoP", scope: "atproto", sub: DID, expires_in: 3600 });
    }
    if (request.headers.get("authorization") === `DPoP ${accepted}`) return json({ ok: true });
    return json({ error: "invalid_token" }, 401, { "www-authenticate": 'DPoP error="invalid_token"' });
  });
});
afterEach(() => vi.unstubAllGlobals());

async function setup(expiresInSeconds: number) {
  const key = await JoseKey.generate(["ES256"], "k1");
  const env = {
    DB: d1(), OAUTH_SESSION: kv(), OAUTH_STATE: kv(), MADO_SESSION: kv(), APP_URL: "https://mado.test",
    OAUTH_PRIVATE_KEYS: JSON.stringify([key.privateJwk]),
  } as unknown as App.Platform["env"];
  const store = new CloudflareStore(env);
  await store.setOAuthSession(KEY, {
    dpopJwk: (await JoseKey.generate(["ES256"])).privateJwk,
    authMethod: { method: "private_key_jwt", kid: "k1" },
    tokenSet: { iss: ISSUER, aud: PDS, sub: DID, scope: "atproto", token_type: "DPoP", access_token: "a1", refresh_token: "r1", expires_at: new Date(Date.now() + expiresInSeconds * 1000).toISOString() },
  });
  const open = async () => {
    const session = await restoreOAuthSession(env, store, DID, DEVICE);
    return session ? (await session("/xrpc/x", { method: "POST", body: "{}" })).status : null;
  };
  return { env, store, open };
}

describe("鍵のロック", () => {
  it("更新が要らなければ、ほかの処理がロックを持っていても待たずに使える", async () => {
    const { store, open } = await setup(3600);
    await store.acquireLock(LOCK, "someone", 60);
    const started = Date.now();
    expect(await Promise.all(Array.from({ length: 30 }, open))).toEqual(Array(30).fill(200));
    expect(Date.now() - started).toBeLessThan(3000);
    expect(refreshed).toEqual([]);
  }, 20_000);

  it.each([-60, 5, 35])("期限まで %s 秒なら、同時に使っても更新は1回だけ", async (seconds) => {
    const { store, open } = await setup(seconds);
    refreshing = async () => expect(await store.acquireLock(LOCK, "other", 60)).toBe(false);
    expect(await Promise.all([open(), open(), open()])).toEqual([200, 200, 200]);
    expect(refreshed.length).toBeLessThanOrEqual(1);
    if (seconds < 10) expect(refreshed).toEqual(["r1"]);
  }, 20_000);

  it("期限の前に断られた鍵の更新も、ロックを取ってから行う", async () => {
    const { store, open } = await setup(3600);
    accepted = "none";
    refreshing = async () => expect(await store.acquireLock(LOCK, "other", 60)).toBe(false);
    expect(await open()).toBe(200);
    expect(refreshed).toEqual(["r1"]);
    expect((await store.getOAuthSession(KEY)).tokenSet.refresh_token).toBe("r2");
  }, 20_000);
});

describe("鍵を使えなかったとき", () => {
  const refusals: [string, () => Response, number][] = [
    ["認可サーバーが 500 を返した", () => json({ error: "server_error" }, 500), 503],
    ["認可サーバーに届かなかった", () => { throw new TypeError("fetch failed"); }, 503],
    ["鍵が取り消されていた", () => json({ error: "invalid_grant" }, 400), 401],
  ];

  it.each(refusals)("%s", async (_, answer, status) => {
    const { env, store } = await setup(-60);
    refreshing = answer;
    await expect(restoreOAuthSession(env, store, DID, DEVICE)).rejects.toMatchObject({ status });
    expect(await store.hasOAuthSession(KEY)).toBe(status === 503);
  });

  it("ロックが空かなければ、鍵を残して 503", async () => {
    const { env, store } = await setup(-60);
    await store.acquireLock(LOCK, "someone", 60);
    await expect(restoreOAuthSession(env, store, DID, DEVICE)).rejects.toMatchObject({ status: 503 });
    expect(await store.hasOAuthSession(KEY)).toBe(true);
  }, 20_000);

  it("どの端末の鍵でもよいときは、使える端末を探し、無ければ理由を分ける", async () => {
    const { env, store } = await setup(3600);
    expect(await restoreAnyOAuthSession(env, store, DID)).toBe("signed-out");
    await store.addDeviceSession("dead", DID);
    expect(await restoreAnyOAuthSession(env, store, DID)).toBe("signed-out");
    await store.addDeviceSession(DEVICE, DID);
    expect(await restoreAnyOAuthSession(env, store, DID)).toBeTypeOf("function");
    await store.acquireLock(LOCK, "someone", 60);
    env.OAUTH_PRIVATE_KEYS = "[]";
    expect(await restoreAnyOAuthSession(env, store, DID)).toBe("unavailable");
  }, 20_000);
});

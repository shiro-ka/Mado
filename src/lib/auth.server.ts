import type { Cookies } from "@sveltejs/kit";
import type { CloudflareStore, AppSession, SessionEntry } from "./store.server.js";
import { getProfile } from "./atproto/index.js";
import { customAlphabet } from "nanoid";
import { MAX_ACCOUNTS, type AccountSummary } from "./accounts.js";
import { endDeviceSession } from "./oauth.server.js";
import { appOrigin } from "./api.server.js";
import { finishAfterDisconnect } from "./requestScope.server.js";

const SESSION_COOKIE = "mado_session";
const ACCOUNTS_COOKIE = "mado_accounts";
const SESSION_TTL = 30 * 24 * 60 * 60;
const SESSION_ID = /^[A-Za-z0-9]{32}$/;

function activeSessionId(cookies: Cookies): string | undefined {
  const value = cookies.get(SESSION_COOKIE);
  return value && SESSION_ID.test(value) ? value : undefined;
}

type EndedSession = NonNullable<AppSession["replaces"]>[number];

export async function getSessionEntry(
  cookies: Cookies,
  env: App.Platform["env"],
  store: CloudflareStore
): Promise<SessionEntry | undefined> {
  const sessionId = activeSessionId(cookies);
  if (!sessionId) return undefined;
  const entry = await store.getSessionEntry(sessionId);
  if (entry) {
    const { signedIn, ended } = await store.signInState(sessionId, entry.session);
    if (signedIn && !ended) return entry;
    if (!ended) {
      await forgetSession(store, sessionId);
      cookies.delete(SESSION_COOKIE, { path: "/" });
      return undefined;
    }
    if (signedIn) {
      const { did, deviceKey } = entry.session;
      const finish = endDeviceSession(env, store, did, deviceKey).then(() => forgetSession(store, sessionId));
      finishAfterDisconnect(finish).catch((err) => console.error("[auth] finishing the sign-out failed", err));
    } else {
      await forgetSession(store, sessionId);
    }
  } else {
    const ended = await store.isEndedSession(sessionId).catch((err) => {
      console.error("[auth] reading the sign-out record failed", err);
      return false;
    });
    if (!ended) return undefined;
  }

  const next = await moveToUsableAccount(cookies, env, store, sessionId);
  if (!next) cookies.delete(SESSION_COOKIE, { path: "/" });
  return next;
}

async function moveToUsableAccount(
  cookies: Cookies,
  env: App.Platform["env"],
  store: CloudflareStore,
  leaving: string | undefined
): Promise<SessionEntry | undefined> {
  const rest = readAccounts(cookies).filter((e) => e.id !== leaving);
  for (const { id } of rest) {
    const entry = await store.getSessionEntry(id);
    if (entry && (await isSignedIn(store, entry))) {
      setSessionCookie(cookies, env, id);
      writeAccounts(cookies, env, rest);
      return entry;
    }
  }
  return undefined;
}

function forgetSession(store: CloudflareStore, sessionId: string): Promise<void> {
  return store.delSession(sessionId).catch((err) => console.error("[auth] deleting the session failed", err));
}

function isSignedIn(store: CloudflareStore, { session }: SessionEntry): Promise<boolean> {
  return store.hasOAuthSession(store.oauthSessionKey(session.deviceKey, session.did));
}

export async function createSession(
  cookies: Cookies,
  env: App.Platform["env"],
  store: CloudflareStore,
  session: AppSession
): Promise<string> {
  const nanoid = customAlphabet(
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
    32
  );
  const sessionId = nanoid();

  const replaces: EndedSession[] = [];
  const others: EndedSession[] = [];
  const unreadable: AccountEntry[] = [];
  for (const entry of readAccounts(cookies)) {
    const existing = await store.getSession(entry.id);
    if (!existing) {
      const kept = keepUnreadable(entry);
      if (kept) unreadable.push(kept);
      continue;
    }
    const old = { sessionId: entry.id, deviceKey: existing.deviceKey, did: existing.did };
    if (existing.did === session.did) replaces.push(old);
    else others.push(old);
  }
  const kept = others.slice(0, MAX_ACCOUNTS - 1).map((o) => ({ id: o.sessionId }));
  replaces.push(...others.slice(MAX_ACCOUNTS - 1));

  await store.setSession(sessionId, replaces.length ? { ...session, replaces } : session, SESSION_TTL);

  setSessionCookie(cookies, env, sessionId);
  writeAccounts(cookies, env, [{ id: sessionId }, ...kept, ...unreadable]);

  return sessionId;
}

type AccountEntry = { id: string; unreadableSince?: number };

const UNREADABLE_GRACE_SECONDS = 600;

function readAccounts(cookies: Cookies): AccountEntry[] {
  const entries: AccountEntry[] = [];
  for (const part of (cookies.get(ACCOUNTS_COOKIE) ?? "").split(".")) {
    const m = /^([A-Za-z0-9]{32})(?:~(\d+))?$/.exec(part);
    if (m) entries.push(m[2] ? { id: m[1], unreadableSince: Number(m[2]) } : { id: m[1] });
  }
  const active = activeSessionId(cookies);
  if (active && !entries.some((e) => e.id === active)) entries.unshift({ id: active });
  return entries;
}

function knownAccountIds(cookies: Cookies): string[] {
  return readAccounts(cookies).map((e) => e.id);
}

function keepUnreadable(entry: AccountEntry): AccountEntry | null {
  const now = Math.floor(Date.now() / 1000);
  if (entry.unreadableSince === undefined) return { id: entry.id, unreadableSince: now };
  return now - entry.unreadableSince < UNREADABLE_GRACE_SECONDS ? entry : null;
}

function writeAccounts(cookies: Cookies, env: App.Platform["env"], entries: AccountEntry[]): void {
  if (entries.length === 0) {
    cookies.delete(ACCOUNTS_COOKIE, { path: "/" });
    return;
  }
  const value = entries.map((e) => (e.unreadableSince === undefined ? e.id : `${e.id}~${e.unreadableSince}`)).join(".");
  const appUrl = appOrigin(env);
  cookies.set(ACCOUNTS_COOKIE, value, {
    httpOnly: true,
    secure: appUrl.startsWith("https://"),
    sameSite: "lax",
    maxAge: SESSION_TTL,
    path: "/",
  });
}

export async function listAccounts(
  cookies: Cookies,
  env: App.Platform["env"],
  store: CloudflareStore,
  current?: AppSession
): Promise<AccountSummary[]> {
  const active = activeSessionId(cookies);
  const entries = readAccounts(cookies);
  const sessions = await Promise.all(
    entries.map((e) => (e.id === active && current ? current : store.getSession(e.id)))
  );
  const accounts: AccountSummary[] = [];
  const next: AccountEntry[] = [];
  for (const [i, entry] of entries.entries()) {
    const session = sessions[i];
    if (!session) {
      const kept = keepUnreadable(entry);
      if (kept) next.push(kept);
      continue;
    }
    next.push({ id: entry.id });
    accounts.push({
      did: session.did,
      handle: session.handle,
      displayName: session.displayName,
      avatar: session.avatar,
      active: entry.id === active,
    });
  }
  const changed =
    next.length !== entries.length ||
    next.some((e, i) => e.id !== entries[i].id || e.unreadableSince !== entries[i].unreadableSince);
  if (changed) writeAccounts(cookies, env, next);
  return accounts;
}

export async function switchAccount(
  cookies: Cookies,
  env: App.Platform["env"],
  store: CloudflareStore,
  did: string
): Promise<boolean> {
  for (const id of knownAccountIds(cookies)) {
    const entry = await store.getSessionEntry(id);
    if (entry?.session.did === did && (await isSignedIn(store, entry))) {
      setSessionCookie(cookies, env, id);
      return true;
    }
  }
  return false;
}

function setSessionCookie(cookies: Cookies, env: App.Platform["env"], sessionId: string): void {
  const appUrl = appOrigin(env);
  cookies.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    secure: appUrl.startsWith("https://"),
    sameSite: "lax",
    maxAge: SESSION_TTL,
    path: "/",
  });
}

const SESSION_RENEW_AFTER = 24 * 60 * 60;

export function finishReplacedSessions(
  cookies: Cookies,
  env: App.Platform["env"],
  store: CloudflareStore,
  entry: SessionEntry,
  ctx: App.Platform["ctx"] | undefined,
): AppSession {
  const { replaces, ...session } = entry.session;
  const sessionId = activeSessionId(cookies);
  if (!replaces?.length || !sessionId) return entry.session;
  const remaining = entry.expiresAt === null ? 0 : entry.expiresAt - Math.floor(Date.now() / 1000);
  const work = (async () => {
    await store.setSession(sessionId, session, remaining > 0 ? remaining : SESSION_TTL);
    for (const old of replaces) {
      try {
        await endDeviceSession(env, store, old.did, old.deviceKey);
        await store.delSession(old.sessionId);
      } catch (err) {
        console.warn("[auth] ending the replaced session failed:", err);
      }
    }
  })().catch((err) => console.warn("[auth] finishing replaced sessions failed:", err));
  if (ctx) ctx.waitUntil(work);
  return session;
}

export async function renewSession(
  cookies: Cookies,
  env: App.Platform["env"],
  store: CloudflareStore,
  entry: SessionEntry
): Promise<AppSession> {
  const sessionId = activeSessionId(cookies);
  if (!sessionId) return entry.session;
  const remaining = entry.expiresAt === null ? 0 : entry.expiresAt - Math.floor(Date.now() / 1000);
  if (remaining > SESSION_TTL - SESSION_RENEW_AFTER) return entry.session;
  const profile = await getProfile(entry.session.did).catch(() => null);
  const session: AppSession = profile
    ? {
        ...entry.session,
        handle: profile.handle,
        displayName: profile.displayName || undefined,
        avatar: profile.avatar || undefined,
      }
    : entry.session;
  try {
    await store.setSession(sessionId, session, SESSION_TTL);
  } catch (err) {
    console.error("[auth] renewing the session failed", err);
    return entry.session;
  }
  setSessionCookie(cookies, env, sessionId);
  writeAccounts(cookies, env, readAccounts(cookies));
  return session;
}

async function endSession(env: App.Platform["env"], store: CloudflareStore, sessionId: string, session: AppSession): Promise<void> {
  await store
    .markSessionEnded(sessionId, SESSION_TTL)
    .catch((err) => console.error("[auth] marking the session as ended failed", err));
  await endDeviceSession(env, store, session.did, session.deviceKey).catch((err) =>
    console.error("[auth] deleting the stored login failed", err)
  );
  await forgetSession(store, sessionId);
}

export async function signOut(
  cookies: Cookies,
  env: App.Platform["env"],
  store: CloudflareStore,
  shownDid?: string
): Promise<boolean> {
  const sessionId = activeSessionId(cookies);
  const session = sessionId ? await store.getSession(sessionId) : undefined;
  if (session && shownDid && session.did !== shownDid) {
    await signOutOther(cookies, env, store, shownDid);
    return true;
  }
  if (sessionId && session) await endSession(env, store, sessionId, session);
  else if (sessionId) await forgetSession(store, sessionId);
  return leaveSession(cookies, env, store);
}

async function signOutOther(cookies: Cookies, env: App.Platform["env"], store: CloudflareStore, did: string): Promise<void> {
  const entries = readAccounts(cookies);
  for (const { id } of entries) {
    const session = await store.getSession(id);
    if (session?.did !== did) continue;
    await endSession(env, store, id, session);
    writeAccounts(cookies, env, entries.filter((e) => e.id !== id));
    return;
  }
}

async function leaveSession(
  cookies: Cookies,
  env: App.Platform["env"],
  store: CloudflareStore
): Promise<boolean> {
  if (await moveToUsableAccount(cookies, env, store, activeSessionId(cookies))) return true;
  cookies.delete(SESSION_COOKIE, { path: "/" });
  writeAccounts(cookies, env, []);
  return false;
}

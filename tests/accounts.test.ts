import { describe, expect, it } from "vitest";
import type { Cookies } from "@sveltejs/kit";
import { createSession, getSessionEntry, signOut } from "$lib/auth.server.js";
import { CloudflareStore } from "$lib/store.server.js";
import { d1, kv } from "./fakes.js";

function jar(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  const cookies = {
    get: (name: string) => map.get(name),
    set: (name: string, value: string) => void map.set(name, value),
    delete: (name: string) => void map.delete(name),
  } as unknown as Cookies;
  return { cookies, all: () => Object.fromEntries(map) };
}

async function setup(...dids: string[]) {
  const env = { DB: d1(), OAUTH_SESSION: kv(), OAUTH_STATE: kv(), MADO_SESSION: kv(), APP_URL: "https://mado.test" } as unknown as App.Platform["env"];
  const store = new CloudflareStore(env);
  const browser = jar();
  for (const did of dids) {
    await store.setOAuthSession(store.oauthSessionKey(`device-${did}`, did), { tokenSet: { refresh_token: "r" } });
    await createSession(browser.cookies, env, store, { did, handle: `${did.slice(-1)}.test`, deviceKey: `device-${did}` });
  }
  const signOutUnseen = async (did: string) => {
    const before = browser.all();
    await store.delOAuthSession(store.oauthSessionKey(`device-${did}`, did));
    await signOut(jar(before).cookies, env, store);
  };
  const who = async () => (await getSessionEntry(browser.cookies, env, store))?.session.did;
  return { env, store, browser, signOutUnseen, who };
}

const [A, B, C] = ["did:plc:a", "did:plc:b", "did:plc:c"];

describe("ログアウトの返事を受け取らずに離れたとき", () => {
  it("残りのアカウントに切り替わり、次も同じアカウントのまま", async () => {
    const { signOutUnseen, who } = await setup(B, A);
    expect(await who()).toBe(A);
    await signOutUnseen(A);
    expect(await who()).toBe(B);
    expect(await who()).toBe(B);
  });

  it("残りが無ければ、ログアウトになる", async () => {
    const { signOutUnseen, who } = await setup(A);
    await signOutUnseen(A);
    expect(await who()).toBeUndefined();
  });

  it("セッションが一時的に読めないだけなら、ほかのアカウントに切り替えない", async () => {
    const { env, browser, who } = await setup(B, A);
    const before = browser.all();
    const id = before.mado_session;
    const kept = await env.MADO_SESSION.get(id);
    await env.MADO_SESSION.delete(id);
    expect(await who()).toBeUndefined();
    expect(browser.all()).toEqual(before);
    await env.MADO_SESSION.put(id, kept!);
    expect(await who()).toBe(A);
  });

  it("返事が届かずにログアウトを押し直しても、ほかのアカウントはログアウトしない", async () => {
    const { env, store, browser, signOutUnseen, who } = await setup(C, B, A);
    await signOutUnseen(A);
    expect(await signOut(browser.cookies, env, store)).toBe(true);
    expect(await who()).toBe(B);
    for (const did of [B, C]) expect(await store.hasOAuthSession(store.oauthSessionKey(`device-${did}`, did))).toBe(true);
  });

  it("ログインが切れただけなら、ほかのアカウントに切り替えない", async () => {
    const { store, who } = await setup(B, A);
    await store.delOAuthSession(store.oauthSessionKey(`device-${A}`, A));
    expect(await who()).toBeUndefined();
  });

  it("KV が古い値を返しても、残りのアカウントに切り替わる", async () => {
    const { env, store, browser, signOutUnseen, who } = await setup(C, B, A);
    const id = browser.all().mado_session;
    const stale = (await env.MADO_SESSION.get(id))!;
    await signOutUnseen(A);
    await env.MADO_SESSION.put(id, stale);
    expect(await who()).toBe(B);
    expect(await store.hasOAuthSession(store.oauthSessionKey(`device-${B}`, B))).toBe(true);
  });

  it("KV から消せなくても、残りのアカウントに切り替わる", async () => {
    const { env, store, browser, who } = await setup(B, A);
    env.MADO_SESSION.delete = async () => {
      throw new Error("KV");
    };
    await store.delOAuthSession(store.oauthSessionKey(`device-${A}`, A));
    expect(await signOut(browser.cookies, env, store)).toBe(true);
    expect(await who()).toBe(B);
  });

  it("鍵を消す前に止まっていたら、次に開いたときに消す", async () => {
    const { store, browser, who } = await setup(B, A);
    await store.markSessionEnded(browser.all().mado_session);
    expect(await who()).toBe(B);
    await expect.poll(() => store.hasOAuthSession(store.oauthSessionKey(`device-${A}`, A))).toBe(false);
    expect(await store.hasOAuthSession(store.oauthSessionKey(`device-${B}`, B))).toBe(true);
  });

  it("知らないセッションでログアウトしても、D1 に行を増やさない", async () => {
    const { env, store } = await setup();
    await signOut(jar({ mado_session: "x".repeat(32) }).cookies, env, store);
    expect(await store.isEndedSession("x".repeat(32))).toBe(false);
  });

  it("セッションが無い人は、D1 が読めなくても未ログインになる", async () => {
    const { env, browser, who } = await setup(A);
    await env.MADO_SESSION.delete(browser.all().mado_session);
    env.DB.prepare = () => {
      throw new Error("D1");
    };
    expect(await who()).toBeUndefined();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import type { Cookies } from "@sveltejs/kit";
import { createSession, getSessionEntry, signOut, switchAccount } from "$lib/auth.server.js";
import { CloudflareStore } from "$lib/store.server.js";
import { d1, kv } from "./fakes.js";
import { POST as logout } from "../src/routes/api/auth/logout/+server.js";
import { POST as switchTo } from "../src/routes/api/auth/switch/+server.js";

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

afterEach(() => void vi.useRealTimers());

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
    await store.markSessionEnded(browser.all().mado_session, 600);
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

  it.each([11 * 60, 29 * 24 * 60 * 60])("%s 秒たってから開いても、残りのアカウントに切り替わる", async (later) => {
    const { env, browser, signOutUnseen, who } = await setup(B, A);
    const id = browser.all().mado_session;
    const stale = (await env.MADO_SESSION.get(id))!;
    await signOutUnseen(A);
    await env.MADO_SESSION.put(id, stale);
    vi.useFakeTimers({ now: Date.now() + later * 1000, toFake: ["Date"] });
    expect(await who()).toBe(B);
  });
});

describe("別のタブでアカウントを切り替えたあとのログアウト", () => {
  async function press(shown: string | undefined, ...dids: string[]) {
    const all = await setup(...dids);
    const { env, store, browser, who } = all;
    const body = new URLSearchParams(shown ? { did: shown } : {});
    const request = new Request("https://mado.test/api/auth/logout", { method: "POST", body, headers: { origin: "https://mado.test" } });
    const res = await logout({ request, cookies: browser.cookies, platform: { env }, locals: { store } } as never);
    const left = [];
    for (const did of dids) if (await store.hasOAuthSession(store.oauthSessionKey(`device-${did}`, did))) left.push(did);
    return { ...all, left, now: await who(), to: res.headers.get("location"), accounts: browser.all().mado_accounts?.split(".").length ?? 0 };
  }

  it("画面に出ているほうがログアウトし、今のアカウントは残る", async () => {
    expect(await press(A, C, A, B)).toMatchObject({ left: [C, B], now: B, accounts: 2, to: "https://mado.test/receive" });
  });

  it("画面に出ているほうがもう抜けていれば、何もしない", async () => {
    expect(await press(A, C, B)).toMatchObject({ left: [C, B], now: B, accounts: 2, to: "https://mado.test/receive" });
  });

  it("同じアカウントなら、今までどおりログアウトして残りに切り替わる", async () => {
    expect(await press(B, A, B)).toMatchObject({ left: [A], now: A, accounts: 1, to: "https://mado.test/receive" });
    expect(await press(A, A)).toMatchObject({ left: [], now: undefined, accounts: 0, to: "https://mado.test/" });
  });

  it("開いたままの古い画面は DID を送らないので、今のアカウントがログアウトする", async () => {
    expect(await press(undefined, A, B)).toMatchObject({ left: [A], now: A });
  });

  it("画面に出ているほうを終わらせる途中で失敗しても、今のアカウントは残る", async () => {
    const { env, store, browser, who } = await setup(A, B);
    store.forgetDevice = async () => {
      throw new Error("D1");
    };
    const request = new Request("https://mado.test/api/auth/logout", { method: "POST", body: new URLSearchParams({ did: A }) });
    await logout({ request, cookies: browser.cookies, platform: { env }, locals: { store } } as never);
    expect(await who()).toBe(B);
    expect(browser.all().mado_accounts.split(".")).toHaveLength(1);
  });
});

describe("使えないアカウント(鍵だけ無くなったもの)があるとき", () => {
  async function withDeadB(...dids: string[]) {
    const all = await setup(...dids);
    await all.store.delOAuthSession(all.store.oauthSessionKey(`device-${B}`, B));
    return all;
  }

  it("対照: B が使えれば、切り替えると B になる", async () => {
    const { env, store, browser, who } = await setup(B, A);
    expect(await switchAccount(browser.cookies, env, store, B)).toBe(true);
    expect(await who()).toBe(B);
  });

  it("メニューで B を選んでも、使っていた A のまま残る", async () => {
    const { env, store, browser, who } = await withDeadB(B, A);
    await switchAccount(browser.cookies, env, store, B);
    expect(await who()).toBe(A);
  });

  it("A でログアウトすると、使える C に移る", async () => {
    const { env, store, browser, who } = await withDeadB(C, B, A);
    await signOut(browser.cookies, env, store);
    expect(await who()).toBe(C);
  });

  it("A でログアウトして使えるものが残らなければ、未ログインになる", async () => {
    const { env, store, browser, who } = await withDeadB(B, A);
    expect(await signOut(browser.cookies, env, store)).toBe(false);
    expect(await who()).toBeUndefined();
  });

  it("B を選べなかったことが、受信トレイに伝わる", async () => {
    const { env, store, browser } = await withDeadB(B, A);
    const request = (did: string) => new Request("https://mado.test/api/auth/switch", { method: "POST", body: new URLSearchParams({ did }) });
    const press = async (did: string) =>
      (await switchTo({ request: request(did), cookies: browser.cookies, platform: { env }, locals: { store } } as never)).headers.get("location");
    expect(await press(B)).toBe(`https://mado.test/receive?relogin=${encodeURIComponent(B)}`);
    expect(await press(A)).toBe("https://mado.test/receive");
  });
});

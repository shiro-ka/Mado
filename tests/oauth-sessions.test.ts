import { describe, expect, it } from "vitest";
import { CloudflareStore } from "$lib/store.server.js";
import { d1, kv } from "./fakes.js";

function setup() {
  const env = { DB: d1(), OAUTH_SESSION: kv(), OAUTH_STATE: kv(), MADO_SESSION: kv() } as unknown as App.Platform["env"];
  return { env, store: new CloudflareStore(env) };
}

const KEY = "devicekeydevicekeydevicekey0001:did:plc:someone";
const VALUE = { tokenSet: { sub: "did:plc:someone", refresh_token: "r1" } };

describe("OAuth のセッションの保存先", () => {
  it("KV にだけあるセッションは、読んだときに D1 に移り、KV から消える", async () => {
    const { env, store } = setup();
    await env.OAUTH_SESSION.put(KEY, JSON.stringify(VALUE));
    expect(await store.getOAuthSession(KEY)).toEqual(VALUE);
    expect(await env.OAUTH_SESSION.get(KEY)).toBeNull();
    const row = await env.DB.prepare("SELECT value FROM oauth_sessions WHERE key = ?").bind(KEY).first<{ value: string }>();
    expect(JSON.parse(row!.value)).toEqual(VALUE);
    expect(await store.getOAuthSession(KEY)).toEqual(VALUE);
  });

  it("書くのは D1 だけで、あとから書いた値が読める", async () => {
    const { env, store } = setup();
    await store.setOAuthSession(KEY, VALUE);
    const next = { tokenSet: { ...VALUE.tokenSet, refresh_token: "r2" } };
    await store.setOAuthSession(KEY, next);
    expect(await env.OAUTH_SESSION.get(KEY)).toBeNull();
    expect(await store.getOAuthSession(KEY)).toEqual(next);
  });

  it("消すと D1 と KV の両方から消える", async () => {
    const { env, store } = setup();
    await store.setOAuthSession(KEY, VALUE);
    await env.OAUTH_SESSION.put(KEY, JSON.stringify(VALUE));
    await store.delOAuthSession(KEY);
    expect(await store.hasOAuthSession(KEY)).toBe(false);
    expect(await store.getOAuthSession(KEY)).toBeUndefined();
  });

  it("あるかどうかは D1 と KV のどちらかにあれば true", async () => {
    const { env, store } = setup();
    expect(await store.hasOAuthSession(KEY)).toBe(false);
    await env.OAUTH_SESSION.put(KEY, JSON.stringify(VALUE));
    expect(await store.hasOAuthSession(KEY)).toBe(true);
    await store.getOAuthSession(KEY);
    expect(await store.hasOAuthSession(KEY)).toBe(true);
  });

  it("更新した鍵は、消されたあとには書き戻さない", async () => {
    const { store } = setup();
    const next = { tokenSet: { ...VALUE.tokenSet, refresh_token: "r2" } };
    await store.setOAuthSession(KEY, VALUE);
    expect(await store.updateOAuthSession(KEY, next)).toBe(true);
    expect(await store.getOAuthSession(KEY)).toEqual(next);
    await store.delOAuthSession(KEY);
    expect(await store.updateOAuthSession(KEY, next)).toBe(false);
    expect(await store.hasOAuthSession(KEY)).toBe(false);
  });

  it("KV から移すとき、先に移って更新された鍵を、古い鍵で上書きしない", async () => {
    const { env, store } = setup();
    await env.OAUTH_SESSION.put(KEY, JSON.stringify(VALUE));
    const next = { tokenSet: { ...VALUE.tokenSet, refresh_token: "r2" } };
    const get = env.OAUTH_SESSION.get.bind(env.OAUTH_SESSION);
    env.OAUTH_SESSION.get = (async (key: string, type: "json") => {
      const old = await get(key, type);
      await store.setOAuthSession(key, next);
      return old;
    }) as never;
    expect(await store.getOAuthSession(KEY)).toEqual(next);
    env.OAUTH_SESSION.get = get as never;
    expect(await store.getOAuthSession(KEY)).toEqual(next);
  });
});

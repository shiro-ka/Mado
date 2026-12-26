import { afterEach, expect, it, vi } from "vitest";
import { CloudflareStore } from "$lib/store.server.js";
import { d1, kv } from "./fakes.js";
import { GET } from "../src/routes/api/cron/check-sessions/+server.js";

afterEach(() => void vi.useRealTimers());

const did = (i: number) => `did:plc:u${i}`;
const STORED = { tokenSet: { refresh_token: "r" } };

async function setup(devices: number) {
  const env = { DB: d1(), OAUTH_SESSION: kv(), OAUTH_STATE: kv(), MADO_SESSION: kv(), CRON_SECRET: "s", APP_URL: "https://mado.test" } as unknown as App.Platform["env"];
  const store = new CloudflareStore(env);
  for (let i = 0; i < devices; i++) await store.addDeviceSession(`dev${i}`, did(i));
  const cron = async () => {
    vi.useFakeTimers({ now: Date.now() + 10 * 60 * 1000, toFake: ["Date"] });
    const event = { request: new Request("https://x/", { headers: { authorization: "Bearer s" } }), platform: { env } };
    return (await (await GET(event as never)).json()) as Record<string, number>;
  };
  const hasDevice = async (did: string) => (await store.listDeviceKeysForDid(did)).length > 0;
  return { env, store, cron, hasDevice };
}

it("鍵の無い端末は、台数に関係なく1回で片付け、鍵のある端末は残す", async () => {
  const { env, store, cron, hasDevice } = await setup(12);
  for (const i of [0, 1, 2]) await store.setOAuthSession(`dev${i}:${did(i)}`, STORED);
  await env.OAUTH_SESSION.put(`dev3:${did(3)}`, JSON.stringify(STORED));
  await cron();
  const left = await Promise.all(Array.from({ length: 12 }, (_, i) => hasDevice(did(i))));
  expect(left).toEqual([true, true, true, true, ...Array(8).fill(false)]);
});

it("KV から D1 へ鍵が移る途中に当たっても、端末を消さない", async () => {
  const { env, store, cron, hasDevice } = await setup(1);
  const get = env.OAUTH_SESSION.get.bind(env.OAUTH_SESSION);
  env.OAUTH_SESSION.get = (async (key: string) => {
    await store.setOAuthSession(key, STORED);
    return get(key);
  }) as never;
  await cron();
  expect(await hasDevice(did(0))).toBe(true);
});

it("KV を読めないときは、端末を消さない", async () => {
  const { env, store, cron, hasDevice } = await setup(1);
  env.OAUTH_SESSION.get = (async () => {
    throw new Error("KV");
  }) as never;
  await cron();
  expect(await hasDevice(did(0))).toBe(true);
});

it("ログインしたばかりの端末は、鍵がまだ見えなくても消さない", async () => {
  const { store, cron, hasDevice } = await setup(0);
  vi.useFakeTimers({ now: Date.now() + 10 * 60 * 1000, toFake: ["Date"] });
  await store.addDeviceSession("fresh", did(99));
  vi.useRealTimers();
  await cron();
  expect(await hasDevice(did(99))).toBe(true);
});

it("窓が受け取れるのは、鍵のある端末があるときだけ", async () => {
  const { env, store } = await setup(3);
  expect(await store.canReceive(did(0))).toBe(false);
  await store.setOAuthSession(`dev0:${did(0)}`, STORED);
  expect(await store.canReceive(did(0))).toBe(true);
  await env.OAUTH_SESSION.put(`dev1:${did(1)}`, JSON.stringify(STORED));
  expect(await store.canReceive(did(1))).toBe(true);
  await store.addDeviceSession("alive", did(2));
  await store.setOAuthSession(`alive:${did(2)}`, STORED);
  expect(await store.canReceive(did(2))).toBe(true);
  expect(await store.canReceive(did(9))).toBe(false);
  env.OAUTH_SESSION.get = (async () => {
    throw new Error("KV");
  }) as never;
  await store.delOAuthSession(`dev0:${did(0)}`);
  expect(await store.canReceive(did(0))).toBe(true);
});

it("cron の呼び出しが失敗したら、失敗として終わる", async () => {
  const path = "../cron-worker/src/index.ts";
  const { default: worker } = (await import(path)) as { default: { scheduled(...args: unknown[]): Promise<void> } };
  const run = (status: number) => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status }));
    return worker.scheduled({}, { CRON_SECRET: "s", APP_URL: "https://mado.test" }, {});
  };
  await expect(run(200)).resolves.toBeUndefined();
  await expect(run(401)).rejects.toThrow("401");
  await expect(run(503)).rejects.toThrow("503");
  vi.unstubAllGlobals();
});

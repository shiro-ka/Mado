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
  return { env, store, cron };
}

it("鍵の無い端末は、台数に関係なく1回で片付け、鍵のある端末は残す", async () => {
  const { env, store, cron } = await setup(12);
  for (const i of [0, 1, 2]) await store.setOAuthSession(`dev${i}:${did(i)}`, STORED);
  await env.OAUTH_SESSION.put(`dev3:${did(3)}`, JSON.stringify(STORED));
  await cron();
  const left = await Promise.all(Array.from({ length: 12 }, (_, i) => store.canReceive(did(i))));
  expect(left).toEqual([true, true, true, true, ...Array(8).fill(false)]);
});

it("KV から D1 へ鍵が移る途中に当たっても、端末を消さない", async () => {
  const { env, store, cron } = await setup(1);
  const get = env.OAUTH_SESSION.get.bind(env.OAUTH_SESSION);
  env.OAUTH_SESSION.get = (async (key: string) => {
    await store.setOAuthSession(key, STORED);
    return get(key);
  }) as never;
  await cron();
  expect(await store.canReceive(did(0))).toBe(true);
});

it("KV を読めないときは、端末を消さない", async () => {
  const { env, store, cron } = await setup(1);
  env.OAUTH_SESSION.get = (async () => {
    throw new Error("KV");
  }) as never;
  await cron();
  expect(await store.canReceive(did(0))).toBe(true);
});

it("ログインしたばかりの端末は、鍵がまだ見えなくても消さない", async () => {
  const { store, cron } = await setup(0);
  vi.useFakeTimers({ now: Date.now() + 10 * 60 * 1000, toFake: ["Date"] });
  await store.addDeviceSession("fresh", did(99));
  vi.useRealTimers();
  await cron();
  expect(await store.canReceive(did(99))).toBe(true);
});

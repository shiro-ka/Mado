import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { JoseKey } from "@atproto/jwk-jose";
import { CloudflareStore } from "$lib/store.server.js";
import { POST } from "../src/routes/api/auth/login/+server.js";
import { d1, kv } from "./fakes.js";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let dns: () => Response;

beforeEach(() => {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === "cloudflare-dns.com") return dns();
    return new Response("down", { status: 502 });
  });
});
afterEach(() => vi.unstubAllGlobals());

async function login(body: object) {
  const key = await JoseKey.generate(["ES256"], "k1");
  const env = { DB: d1(), OAUTH_SESSION: kv(), OAUTH_STATE: kv(), MADO_SESSION: kv(), APP_URL: "https://mado.test", OAUTH_PRIVATE_KEYS: JSON.stringify([key.privateJwk]) };
  const store = new CloudflareStore(env as never);
  const cookies = { get: () => undefined, set: () => {}, delete: () => {} };
  const request = new Request("https://mado.test/api/auth/login", { method: "POST", body: JSON.stringify(body) });
  const res = await POST({ request, cookies, platform: { env }, locals: { store } } as never);
  return { status: res.status, message: ((await res.json()) as { message: string }).message };
}

it("無いハンドルは、見つからないと伝える", async () => {
  dns = () => new Response(JSON.stringify({ Status: 3, TC: false, RD: true, RA: true, AD: false, CD: false, Question: [{ name: "_atproto.nobody.example.com", type: 16 }] }), { headers: { "content-type": "application/dns-json" } });
  expect(await login({ handle: "nobody.example.com" })).toMatchObject({ status: 404, message: expect.stringContaining("見つかりませんでした") });
});

it("ハンドルを調べる先が落ちているときは、見つからないと言わない", async () => {
  dns = () => new Response("down", { status: 500 });
  expect(await login({ handle: "alive.example.com" })).toMatchObject({ status: 503, message: expect.stringContaining("時間をおいて") });
});

it("ハンドルを聞いていないログインで、ハンドルの話をしない", async () => {
  dns = () => new Response("down", { status: 500 });
  expect(await login({})).toMatchObject({ status: 503, message: expect.stringContaining("時間をおいて") });
});

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CloudflareStore } from "$lib/store.server.js";
import { d1, kv } from "./fakes.js";

const ME = "did:plc:renamedrenamedrenamedren";
const CID = "bafyreib2rxk3rybk3aobmv5cjuql3bm2twh4jo5uxgf5kpqcsgz7soitae";
const at = "2027-01-01T00:00:00.000Z";
let profile: string | null;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const created: string[] = [];
let refuse = false;

vi.mock("$lib/oauth.server.js", async (original) => ({
  ...(await original<object>()),
  restoreOAuthSession: async () => async (_path: string, init: RequestInit) => {
    if (refuse) return json({ error: "x" }, 500);
    const { record } = JSON.parse(String(init.body));
    created.push(record.slug);
    return json({ uri: `at://${ME}/blue.mado.box/b${created.length}`, cid: CID });
  },
}));

beforeAll(() =>
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === "plc.directory") return json({ service: [{ id: "#atproto_pds", serviceEndpoint: "https://pds.test" }] });
    if (url.pathname.endsWith("listRecords"))
      return json({ records: [{ uri: `at://${ME}/blue.mado.box/b0`, cid: CID, value: { slug: "main", title: "窓", isOpen: true, createdAt: at } }] });
    if (url.pathname.endsWith("getProfile") && profile) return json({ did: ME, handle: profile });
    return json({ error: "x", message: "x" }, 502);
  }),
);
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  profile = "new.test";
  refuse = false;
  created.length = 0;
});

function setup() {
  const env = { DB: d1(), OAUTH_SESSION: kv(), OAUTH_STATE: kv(), MADO_SESSION: kv(), APP_URL: "https://mado.test" } as unknown as App.Platform["env"];
  const session = { did: ME, handle: "old.test", deviceKey: "d" };
  return { env, locals: { store: new CloudflareStore(env), getSession: async () => session } };
}

describe("窓の設定", () => {
  const open = async () => {
    const { load } = await import("../src/routes/(shell)/[handle]/[slug]/settings/+page.server.js");
    const { env, locals } = setup();
    return (await load({ params: { handle: "@old.test", slug: "main" }, url: new URL("https://mado.test/"), platform: { env }, locals } as never)) as { publicHandle: string };
  };

  it("配る URL は、変えたばかりでも今のハンドルで作る", async () => {
    expect((await open()).publicHandle).toBe("new.test");
  });

  it("ハンドルを確かめられなければ、ログインしたときのもので作る", async () => {
    profile = null;
    expect((await open()).publicHandle).toBe("old.test");
  });
});

describe("窓を開ける", () => {
  function setupCreate() {
    const { env, locals } = setup();
    return async (body: object) => {
      const { POST } = await import("../src/routes/api/boxes/create/+server.js");
      const request = new Request("https://mado.test/api/boxes/create", { method: "POST", body: JSON.stringify(body), headers: { "x-mado-viewer": ME } });
      return (await POST({ request, url: new URL(request.url), platform: { env }, locals } as never)).status;
    };
  }

  it("同じ中身を続けて送っても、1つしか開けない", async () => {
    const create = setupCreate();
    expect([await create({ title: "質問" }), await create({ title: "質問" })]).toEqual([200, 429]);
    expect(created).toHaveLength(1);
    expect(await create({ title: "別の窓" })).toBe(200);
  });

  it("開けられなかったときは、同じ中身をすぐ送り直せる", async () => {
    const create = setupCreate();
    refuse = true;
    expect(await create({ title: "質問" })).toBe(500);
    refuse = false;
    expect(await create({ title: "質問" })).toBe(200);
  });
});

describe("ログインに失敗して戻ったとき", () => {
  it.each([["/?login_error=1", "/receive?login_error=1"], ["/", "/receive"]])("ログイン中に %s を開くと %s へ移る", async (from, to) => {
    const { load } = await import("../src/routes/(shell)/+page.server.js");
    await expect(load({ url: new URL(from, "https://mado.test"), ...setup() } as never)).rejects.toMatchObject({ status: 303, location: to });
  });
});

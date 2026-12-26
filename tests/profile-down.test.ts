import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CloudflareStore } from "$lib/store.server.js";
import { d1, deliver, kv } from "./fakes.js";

const OWNER = "did:plc:ownerdownownerdownownerd";
const SENDER = "did:plc:senderdownsenderdownsend";
const at = "2026-12-26T00:00:00.000Z";
const RECORDS: Record<string, unknown> = {
  "blue.mado.box/b1": { slug: "main", title: "窓", isOpen: true, createdAt: at },
  "blue.mado.koe/k1": { box: `at://${OWNER}/blue.mado.box/b1`, body: "声", createdAt: at },
};
const CID = "bafyreib2rxk3rybk3aobmv5cjuql3bm2twh4jo5uxgf5kpqcsgz7soitae";
let down: (actor: string) => boolean;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeAll(() =>
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === "plc.directory") return json({ service: [{ id: "#atproto_pds", serviceEndpoint: "https://pds.test" }] });
    const collection = url.searchParams.get("collection");
    if (url.pathname.endsWith("getRecord")) {
      const key = `${collection}/${url.searchParams.get("rkey")}`;
      return RECORDS[key] ? json({ uri: `at://${OWNER}/${key}`, cid: CID, value: RECORDS[key] }) : json({ error: "RecordNotFound", message: "x" }, 400);
    }
    if (url.pathname.endsWith("listRecords")) {
      const records = Object.entries(RECORDS).filter(([key]) => key.startsWith(`${collection}/`));
      return json({ records: records.map(([key, value]) => ({ uri: `at://${OWNER}/${key}`, cid: CID, value })) });
    }
    const actor = url.searchParams.get("actor") ?? "";
    if (url.pathname.endsWith("getProfile") && !down(actor)) return json({ did: actor, handle: "name.test", displayName: "名前" });
    return json({ error: "UpstreamFailure", message: "x" }, 502);
  }),
);
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => void (down = () => true));

async function open(page: string, viewer: string) {
  const env = { DB: d1(), OAUTH_SESSION: kv(), OAUTH_STATE: kv(), MADO_SESSION: kv(), MADO_OFFICIAL_HANDLE: "official.test" } as unknown as App.Platform["env"];
  const store = new CloudflareStore(env);
  await deliver(store, { ownerDid: OWNER, koeRkey: "k1", boxRkey: "b1", senderDid: SENDER, body: "声" });
  const loads = {
    box: () => import("../src/routes/(shell)/[handle]/[slug]/+page.server.js"),
    koe: () => import("../src/routes/(shell)/[handle]/[slug]/[rkey]/+page.server.js"),
    settings: () => import("../src/routes/(shell)/[handle]/[slug]/settings/+page.server.js"),
    notifications: () => import("../src/routes/(shell)/settings/notifications/+page.server.js"),
  } as Record<string, () => Promise<{ load: unknown }>>;
  const { load } = (await loads[page]()) as { load: (event: unknown) => Promise<Record<string, unknown>> };
  return load({
    params: { handle: OWNER, slug: "main", rkey: "k1" },
    url: new URL("https://mado.test/"),
    platform: { env },
    locals: { store, getSession: async () => ({ did: viewer, handle: "viewer.test", deviceKey: "d" }) },
  });
}

describe("プロフィールの取得先が落ちているとき", () => {
  it.each([["窓", "box", OWNER], ["窓", "box", SENDER], ["声", "koe", OWNER], ["声", "koe", SENDER], ["窓の設定", "settings", OWNER]])(
    "%s のページは名前なしで開ける(%s・%s)",
    async (_, page, viewer) => expect(await open(page, viewer)).toMatchObject({ box: { title: "窓" } }),
  );

  it("送り主だけ取れないときも、声が開けて DID が出る", async () => {
    down = (actor) => actor === SENDER;
    expect(await open("koe", OWNER)).toMatchObject({ ownerName: "名前", senderDid: SENDER, senderProfile: null });
  });

  it("公式アカウントを引けないときも、通知の設定が開ける", async () => {
    expect(await open("notifications", OWNER)).toMatchObject({ official: { handle: "official.test" }, following: null });
  });
});

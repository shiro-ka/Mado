import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CloudflareStore } from "$lib/store.server.js";
import { withRequestScope } from "$lib/requestScope.server.js";
import type { KoeAnswers, SentItem } from "$lib/types.js";
import { tidSeconds } from "$lib/urls.js";
import { d1, kv } from "./fakes.js";
import { load as openKoe } from "../src/routes/(shell)/[handle]/[slug]/[rkey]/+page.server.js";
import { load } from "../src/routes/(shell)/sent/+page.server.js";
import { POST } from "../src/routes/api/sent/answers/+server.js";

const SENDER = "did:plc:sendersendersendersender";
const STRANGER = "did:plc:strangerstrangerstranger";
const CID = "bafyreia3w4sg2sdfgw2v5bhu3ruhuv5ztwp3yzwj2ygc5kvxqjz5bqhx6u";
const AT = "2026-12-01T00:00:00.000Z";
const AT_SEC = Date.parse(AT) / 1000;

const records = new Map<string, unknown>();
const broken = new Set<string>();
let calls: string[] = [];
const cached = new Map<string, string>();
const cache = {
  match: async (key: string) => {
    calls.push("cache match");
    const value = cached.get(key);
    return value === undefined ? undefined : new Response(value);
  },
  put: async (key: string, res: Response) => {
    calls.push("cache put");
    cached.set(key, await res.text());
  },
  delete: async (key: string) => cached.delete(key),
};
const outside = () => calls.filter((c) => !c.startsWith("cache"));

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function network(input: RequestInfo | URL) {
  const url = new URL(input instanceof Request ? input.url : String(input));
  calls.push(url.pathname.split("/").at(-1)!);
  if (url.host === "plc.directory") {
    const id = decodeURIComponent(url.pathname.slice(1));
    return json({ id, service: [{ id: "#atproto_pds", type: "AtprotoPersonalDataServer", serviceEndpoint: "https://pds.test" }] });
  }
  const repo = url.searchParams.get("repo") ?? "";
  if (broken.has(repo)) return json({ error: "RepoDeactivated", message: "deactivated" }, 400);
  if (url.pathname.endsWith("getRecord")) {
    const uri = `at://${repo}/${url.searchParams.get("collection")}/${url.searchParams.get("rkey")}`;
    const value = records.get(uri);
    return value ? json({ uri, cid: CID, value }) : json({ error: "RecordNotFound", message: "not found" }, 400);
  }
  if (url.pathname.endsWith("getProfiles")) {
    return json({ profiles: url.searchParams.getAll("actors").map((did) => ({ did, handle: `${did.slice(-6)}.test` })) });
  }
  if (url.pathname.endsWith("listRecords")) return json({ records: [] });
  if (url.pathname.endsWith("getProfile")) {
    const did = url.searchParams.get("actor") ?? "";
    return json({ did, handle: "owner.test" });
  }
  return json({ error: "NotFound" }, 404);
}

let round = 0;
const ownerDid = (i: number) => `did:plc:owner${String(round).padStart(9, "a")}${String(i).padStart(10, "b")}`;

async function setup(owners: number, answersEach: number) {
  const env = { DB: d1(), OAUTH_SESSION: kv(), OAUTH_STATE: kv(), MADO_SESSION: kv() } as unknown as App.Platform["env"];
  const store = new CloudflareStore(env);
  for (let i = 0; i < owners; i++) {
    const did = ownerDid(i);
    await store.recordDelivery({ ownerDid: did, koeRkey: "k1", boxRkey: "b1", senderDid: SENDER, body: "声" });
    await store.upsertBox({ ownerDid: did, rkey: "b1", slug: "main", title: "窓" });
    for (let n = 0; n < answersEach; n++) {
      await store.upsertAnswer({ ownerDid: did, rkey: `a${n}`, koeRkey: "k1", createdAt: AT_SEC + n });
      records.set(`at://${did}/blue.mado.answer/a${n}`, {
        $type: "blue.mado.answer",
        koe: `at://${did}/blue.mado.koe/k1`,
        body: `返信${n}`,
        createdAt: new Date((AT_SEC + n) * 1000).toISOString(),
      });
    }
  }
  const locals = (did: string) => ({ store, getSession: async () => ({ did, handle: "viewer.test", deviceKey: "d" }) });
  const open = async (tab = "new", did = SENDER) => {
    const url = new URL(`https://mado.test/sent?tab=${tab}`);
    return (await withRequestScope(undefined, () => load({ locals: locals(did), url, untrack: (f: () => unknown) => f() } as never))) as {
      sent: Promise<SentItem[]>;
      firstAnswers: Promise<KoeAnswers[]>;
    };
  };
  const list = async () => (await open()).sent;
  const read = async (koes: { ownerDid: string; koeRkey: string }[], did = SENDER) => {
    const request = new Request("https://mado.test/api/sent/answers", {
      method: "POST",
      headers: { "x-mado-viewer": did },
      body: JSON.stringify({ koes }),
    });
    const event = { request, locals: locals(did), platform: { env }, url: new URL(request.url) };
    const res = await withRequestScope(undefined, () => Promise.resolve(POST(event as never)));
    expect(res.status).toBe(200);
    return ((await res.json()) as { koes: { answers: string[]; failed: boolean }[] }).koes;
  };
  return { store, open, list, read, locals };
}

describe("送信トレイ", () => {
  beforeAll(() => {
    vi.stubGlobal("fetch", network);
    vi.stubGlobal("caches", { default: cache });
  });
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(() => {
    round++;
    records.clear();
    broken.clear();
    cached.clear();
    calls = [];
  });

  it("相手が20人いても、一覧と最初の本文を50回までの問い合わせで読む", async () => {
    const { open } = await setup(20, 1);
    const { sent, firstAnswers } = await open();
    const [items, first] = await Promise.all([sent, firstAnswers]);
    expect(items).toHaveLength(20);
    expect(items.every((i) => i.answerCount === 1 && i.hasNewAnswer && i.boxTitle === "窓")).toBe(true);
    expect(first.map((k) => k.answers)).toEqual(Array(6).fill(["返信0"]));
    expect(items.filter((i) => i.answersIncluded).map((i) => i.ownerDid).sort()).toEqual(first.map((k) => k.ownerDid).sort());
    expect(calls).toHaveLength(37);
  });

  it("2回目は、本文を PDS に読みに行かない", async () => {
    const { open } = await setup(6, 1);
    await (await open()).firstAnswers;
    calls = [];
    const first = await (await open()).firstAnswers;
    expect(first.map((k) => k.answers)).toEqual(Array(6).fill(["返信0"]));
    expect(outside()).toEqual(["app.bsky.actor.getProfiles"]);
  });

  it("すべてのタブでは、返信が新しくない声の本文も先に読む", async () => {
    const { store, open } = await setup(1, 1);
    await store.markSentRead(SENDER, ownerDid(0), "k1", AT_SEC + 10);
    expect(await (await open("new")).firstAnswers).toEqual([]);
    expect((await (await open("all")).firstAnswers).map((k) => k.answers)).toEqual([["返信0"]]);
  });

  it("返信8件の本文は、相手が全員ちがっても50回までで読める", async () => {
    const { read } = await setup(8, 1);
    const koes = await read(Array.from({ length: 8 }, (_, i) => ({ ownerDid: ownerDid(i), koeRkey: "k1" })));
    expect(koes.map((k) => k.answers)).toEqual(Array(8).fill(["返信0"]));
    expect(outside()).toHaveLength(16);
    expect(calls).toHaveLength(48);
  });

  it("新しい2件を古い順に返す", async () => {
    const { read } = await setup(1, 4);
    const [koe] = await read([{ ownerDid: ownerDid(0), koeRkey: "k1" }]);
    expect(koe.answers).toEqual(["返信2", "返信3"]);
  });

  it("ほかの人が送った声の返信は返さず、PDS も読まない", async () => {
    const { read } = await setup(1, 1);
    const [koe] = await read([{ ownerDid: ownerDid(0), koeRkey: "k1" }], STRANGER);
    expect(koe.answers).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("PDS で消えた返信の行だけを消す", async () => {
    const { store, read } = await setup(1, 2);
    records.delete(`at://${ownerDid(0)}/blue.mado.answer/a0`);
    const [koe] = await read([{ ownerDid: ownerDid(0), koeRkey: "k1" }]);
    expect(koe).toMatchObject({ failed: false, answers: ["返信1"] });
    expect((await store.listAnswerRefs(ownerDid(0), "k1")).map((r) => r.rkey)).toEqual(["a1"]);
  });

  it("相手の PDS が読めないだけなら、行を消さずに失敗と返す", async () => {
    const { store, read } = await setup(1, 2);
    broken.add(ownerDid(0));
    const [koe] = await read([{ ownerDid: ownerDid(0), koeRkey: "k1" }]);
    expect(koe).toMatchObject({ failed: true, answers: [] });
    expect(await store.listAnswerRefs(ownerDid(0), "k1")).toHaveLength(2);
  });

  it("声と窓を消すと、返信と窓の行も消える", async () => {
    const { store, list } = await setup(2, 2);
    await store.deleteDeliveries(ownerDid(0), ["k1"], "b1");
    expect(await store.listAnswerRefs(ownerDid(0), "k1")).toEqual([]);
    expect((await list()).map((i) => i.ownerDid)).toEqual([ownerDid(1)]);
    expect(await store.listAnswerRefs(ownerDid(1), "k1")).toHaveLength(2);
  });

  it("突き合わせは、足りない行を足し、変わった行を直し、消えた行を消す", async () => {
    const { store, list } = await setup(1, 3);
    const did = ownerDid(0);
    const answers = [1, 2, 3].map((n) => ({ ownerDid: did, rkey: `a${n}`, koeRkey: "k1", createdAt: AT_SEC + n }));
    await store.syncAnswers(did, answers, AT_SEC + 100);
    expect(await store.listAnswerRefs(did, "k1")).toEqual(answers);
    await store.syncBoxes(did, [{ ownerDid: did, rkey: "b1", slug: "new", title: "新しい窓" }], AT_SEC + 100);
    expect((await list())[0].boxTitle).toBe("新しい窓");
  });

  it("突き合わせは、書いたばかりの行と、何も読めなかったときの行を消さない", async () => {
    const { store } = await setup(1, 3);
    const did = ownerDid(0);
    await store.syncAnswers(did, [], AT_SEC + 100);
    expect(await store.listAnswerRefs(did, "k1")).toHaveLength(3);
    await store.syncAnswers(did, [{ ownerDid: did, rkey: "a0", koeRkey: "k1", createdAt: AT_SEC }], AT_SEC + 2);
    expect((await store.listAnswerRefs(did, "k1")).map((r) => r.rkey)).toEqual(["a0", "a2"]);
  });

  it("窓の突き合わせは、作ったばかりの窓を残して、消えた窓の行を消す", async () => {
    const { store, list } = await setup(1, 0);
    const did = ownerDid(0);
    const box = "3mqtms4wt662r";
    const made = tidSeconds(box);
    expect(new Date(made * 1000).getUTCFullYear()).toBe(2026);
    await store.recordDelivery({ ownerDid: did, koeRkey: "k1", boxRkey: box, senderDid: SENDER, body: "声" });
    await store.upsertBox({ ownerDid: did, rkey: box, slug: "s", title: "消えた窓" });
    const live = [{ ownerDid: did, rkey: "b1", slug: "main", title: "窓" }];
    await store.syncBoxes(did, [], made + 100);
    await store.syncBoxes(did, live, made);
    expect((await list())[0].boxTitle).toBe("消えた窓");
    await store.syncBoxes(did, live, made + 1);
    expect((await list())[0].boxTitle).toBeUndefined();
  });

  it("消えた窓の声を開くと 404 になり、窓の行が消える。読めないだけなら残す", async () => {
    const { list, locals } = await setup(1, 0);
    const did = ownerDid(0);
    const open = () =>
      withRequestScope(undefined, () =>
        openKoe({ params: { handle: did, slug: "main", rkey: "k1" }, locals: locals(SENDER), url: new URL("https://mado.test/") } as never),
      );
    broken.add(did);
    await expect(open()).rejects.toMatchObject({ status: 404 });
    expect((await list())[0].boxTitle).toBe("窓");
    broken.clear();
    await expect(open()).rejects.toMatchObject({ status: 404 });
    expect((await list())[0].boxTitle).toBeUndefined();
  });
});

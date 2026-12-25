import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CloudflareStore } from "$lib/store.js";
import { load } from "../src/routes/(shell)/[handle]/[slug]/[rkey]/+page.server.js";

const OWNER = "did:plc:ownerownerownerownerowne";
const SENDER = "did:plc:sendersendersendersender";
const STRANGER = "did:plc:strangerstrangerstranger";
const PDS = "https://pds.test";
const BOX_RKEY = "3lboxboxboxbo";
const KOE_RKEY = "3lkoekoekoeko";

type Records = Map<string, unknown>;

function d1() {
  const db = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(dir).sort()) db.exec(readFileSync(new URL(file, dir), "utf8"));
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...values: unknown[]) => statement(sql, values),
    rows: () => db.prepare(sql).all(...(args as never[])) as Record<string, unknown>[],
    async first() {
      return this.rows()[0] ?? null;
    },
    async all() {
      return { results: this.rows() };
    },
    async run() {
      db.prepare(sql).run(...(args as never[]));
      return {};
    },
  });
  return { prepare: (sql: string) => statement(sql), batch: async (list: { rows(): unknown }[]) => list.map((s) => s.rows()) };
}

function kv() {
  const map = new Map<string, string>();
  return {
    get: async (key: string, type?: string) => {
      const value = map.get(key);
      return value === undefined ? null : type === "json" ? JSON.parse(value) : value;
    },
    put: async (key: string, value: string) => void map.set(key, value),
    delete: async (key: string) => void map.delete(key),
  };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

let records: Records = new Map();

function fakeNetwork() {
  return async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === "plc.directory") {
      return json({ id: decodeURIComponent(url.pathname.slice(1)), service: [{ id: "#atproto_pds", type: "AtprotoPersonalDataServer", serviceEndpoint: PDS }] });
    }
    const collection = url.searchParams.get("collection") ?? "";
    if (url.pathname.endsWith("com.atproto.repo.getRecord")) {
      const key = `${collection}/${url.searchParams.get("rkey")}`;
      const value = records.get(key);
      return value
        ? json({ uri: `at://${OWNER}/${key}`, cid: "bafyreia3w4sg2sdfgw2v5bhu3ruhuv5ztwp3yzwj2ygc5kvxqjz5bqhx6u", value })
        : json({ error: "RecordNotFound", message: "not found" }, 400);
    }
    if (url.pathname.endsWith("com.atproto.repo.listRecords")) {
      const list = [...records].filter(([key]) => key.startsWith(`${collection}/`));
      return json({
        records: list.map(([key, value]) => ({ uri: `at://${OWNER}/${key}`, cid: "bafyreia3w4sg2sdfgw2v5bhu3ruhuv5ztwp3yzwj2ygc5kvxqjz5bqhx6u", value })),
      });
    }
    if (url.pathname.endsWith("app.bsky.actor.getProfile")) {
      const actor = url.searchParams.get("actor") ?? "";
      return json({ did: actor, handle: `${actor.slice(8, 14)}.test` });
    }
    return json({ error: "NotFound" }, 404);
  };
}

async function setup(withKoe: boolean) {
  records = new Map();
  const now = new Date().toISOString();
  records.set(`blue.mado.box/${BOX_RKEY}`, { $type: "blue.mado.box", slug: "main", title: "窓", isOpen: true, createdAt: now });
  if (withKoe) records.set(`blue.mado.koe/${KOE_RKEY}`, { $type: "blue.mado.koe", box: `at://${OWNER}/blue.mado.box/${BOX_RKEY}`, body: "こんにちは", createdAt: now });
  const env = { DB: d1(), OAUTH_SESSION: kv(), OAUTH_STATE: kv(), MADO_SESSION: kv() } as unknown as App.Platform["env"];
  const store = new CloudflareStore(env);
  await store.recordDelivery({ ownerDid: OWNER, koeRkey: KOE_RKEY, boxRkey: BOX_RKEY, senderDid: SENDER, body: "こんにちは" });
  return (viewer: string | null) =>
    load({
      params: { handle: OWNER, slug: "main", rkey: KOE_RKEY },
      locals: { store, getSession: async () => (viewer ? { did: viewer, handle: "viewer.test", deviceKey: "d" } : undefined) },
      url: new URL("https://mado.test/"),
      platform: { env, ctx: { waitUntil() {} } },
    } as never) as Promise<Record<string, unknown>>;
}

const viewers = [
  ["未ログイン", null],
  ["第三者", STRANGER],
  ["送り主", SENDER],
] as const;

describe("声のページで、送り主は持ち主にしか見えない", () => {
  beforeAll(() => vi.stubGlobal("fetch", fakeNetwork()));
  afterAll(() => vi.unstubAllGlobals());

  it.each(viewers)("%s には送り主の DID が渡らない", async (_, viewer) => {
    const open = await setup(true);
    const data = await open(viewer);
    expect(data.isOwner).toBe(false);
    expect(JSON.stringify(data)).not.toContain(SENDER);
  });

  it("持ち主には送り主の DID が渡る", async () => {
    const open = await setup(true);
    const data = await open(OWNER);
    expect(data.isOwner).toBe(true);
    expect(data.senderDid).toBe(SENDER);
  });

  it.each([
    ["未ログイン", null],
    ["第三者", STRANGER],
    ["持ち主", OWNER],
  ] as const)("消えた声は %s には 404", async (_, viewer) => {
    const open = await setup(false);
    await expect(open(viewer)).rejects.toMatchObject({ status: 404 });
  });

  it("消えた声は送り主にだけ自分の控えが見える", async () => {
    const open = await setup(false);
    const data = await open(SENDER);
    expect((data.question as { body: string }).body).toBe("こんにちは");
    expect(JSON.stringify(data)).not.toContain(SENDER);
  });
});

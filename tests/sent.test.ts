import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { CloudflareStore } from "$lib/store.server.js";
import type { SentItem } from "$lib/types.js";
import { d1, deliver, kv } from "./fakes.js";
import { load } from "../src/routes/(shell)/sent/+page.server.js";

const ME = "did:plc:sentmesentmesentmesentme";
const QUIET = "did:plc:quietquietquietquietquie";
const BROKEN = "did:plc:brokenpdsbrokenpdsbroken";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeAll(() =>
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === "plc.directory") return json({ service: [{ id: "#atproto_pds", serviceEndpoint: "https://pds.test" }] });
    if (url.pathname.endsWith("getProfiles")) return json({ profiles: url.searchParams.getAll("actors").map((did) => ({ did, handle: "name.test" })) });
    return url.searchParams.get("repo") === BROKEN ? json({ error: "UpstreamFailure", message: "x" }, 502) : json({ records: [] });
  }),
);
afterAll(() => vi.unstubAllGlobals());

it("相手の記録を読めなかった声は、返信の無い声と区別する", async () => {
  const env = { DB: d1(), OAUTH_SESSION: kv(), OAUTH_STATE: kv(), MADO_SESSION: kv() } as unknown as App.Platform["env"];
  const store = new CloudflareStore(env);
  for (const ownerDid of [QUIET, BROKEN]) await deliver(store, { ownerDid, koeRkey: "k1", boxRkey: "b1", senderDid: ME, body: "声" });
  const event = { locals: { store, getSession: async () => ({ did: ME, handle: "me.test", deviceKey: "d" }) }, platform: { env } };
  const { sent } = (await load(event as never)) as { sent: Promise<SentItem[]> };
  const failed = Object.fromEntries((await sent).map((i) => [i.ownerDid, i.failed]));
  expect(failed).toEqual({ [QUIET]: false, [BROKEN]: true });
});

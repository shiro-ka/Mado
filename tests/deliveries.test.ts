import { describe, expect, it } from "vitest";
import { CloudflareStore } from "$lib/store.server.js";
import { d1, kv } from "./fakes.js";

const OWNER = "did:plc:ownerownerownerownerowne";
const OTHER = "did:plc:otherotherotherotherothe";
const SENDER = "did:plc:sendersendersendersender";

function setup() {
  const env = { DB: d1(), OAUTH_SESSION: kv(), OAUTH_STATE: kv(), MADO_SESSION: kv() } as unknown as App.Platform["env"];
  return { env, store: new CloudflareStore(env) };
}

async function rkeys(env: App.Platform["env"], owner: string) {
  const { results } = await env.DB.prepare("SELECT koe_rkey FROM deliveries WHERE owner_did = ? ORDER BY koe_rkey")
    .bind(owner)
    .all<{ koe_rkey: string }>();
  return results.map((r: { koe_rkey: string }) => r.koe_rkey);
}

describe("持ち主が消したときの送り主の控え", () => {
  it("声を消すと、その声の控えだけが消える", async () => {
    const { env, store } = setup();
    await store.recordDelivery({ ownerDid: OWNER, koeRkey: "k1", boxRkey: "b1", senderDid: SENDER, body: "a" });
    await store.recordDelivery({ ownerDid: OWNER, koeRkey: "k2", boxRkey: "b1", senderDid: SENDER, body: "b" });
    await store.recordDelivery({ ownerDid: OTHER, koeRkey: "k1", boxRkey: "b1", senderDid: SENDER, body: "c" });
    await store.deleteDeliveries(OWNER, ["k1"]);
    expect(await rkeys(env, OWNER)).toEqual(["k2"]);
    expect(await rkeys(env, OTHER)).toEqual(["k1"]);
  });

  it("窓を消すと、PDS に残っていた声と、その窓の控えが消える", async () => {
    const { env, store } = setup();
    await store.recordDelivery({ ownerDid: OWNER, koeRkey: "k1", boxRkey: "b1", senderDid: SENDER, body: "a" });
    await store.recordDelivery({ ownerDid: OWNER, koeRkey: "k2", boxRkey: "b1", senderDid: SENDER, body: "b" });
    await store.recordDelivery({ ownerDid: OWNER, koeRkey: "k3", boxRkey: "b2", senderDid: SENDER, body: "c" });
    await store.markHandled(OWNER, "k4");
    const many = Array.from({ length: 200 }, (_, i) => `x${i}`);
    await store.deleteDeliveries(OWNER, [...many, "k4"], "b1");
    expect(await rkeys(env, OWNER)).toEqual(["k3"]);
  });
});

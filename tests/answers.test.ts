import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppBskyFeedPost } from "@atproto/api";
import { answerKoe } from "$lib/koe.server.js";
import { linkFacets } from "$lib/atproto/bsky.js";
import { CloudflareStore } from "$lib/store.server.js";
import { d1, kv } from "./fakes.js";

const OWNER = "did:plc:ownerownerownerownerowne";
const KOE = `at://${OWNER}/blue.mado.koe/k1`;

let written: { collection: string; record: { body: string } }[] = [];
let down = false;
const pds = async (_path: string, init?: RequestInit) => {
  if (down) return new Response("{}", { status: 500 });
  const body = JSON.parse(String(init?.body));
  written.push(body);
  return new Response(JSON.stringify({ uri: `at://${OWNER}/${body.collection}/r${written.length}`, cid: "c" }), { headers: { "content-type": "application/json" } });
};

function setup() {
  const env = { DB: d1(), OAUTH_SESSION: kv(), OAUTH_STATE: kv(), MADO_SESSION: kv(), APP_URL: "https://mado.test" } as unknown as App.Platform["env"];
  const store = new CloudflareStore(env);
  return (body: string, koeUri = KOE) => answerKoe(env, store, { did: OWNER, handle: "owner.test", deviceKey: "d" }, pds, { koeUri, body, crosspost: false });
}

beforeAll(() =>
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const known = url.searchParams.get("handle") === "friend.bsky.social";
    return new Response(JSON.stringify(known ? { did: "did:plc:friend" } : { error: "InvalidRequest", message: "Unable to resolve handle" }), {
      status: known ? 200 : 400,
      headers: { "content-type": "application/json" },
    });
  }),
);
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  written = [];
  down = false;
});

describe("返信の送り直し", () => {
  it("同じ声への同じ文は、続けて送っても1つしか書かない", async () => {
    const answer = setup();
    expect(await answer("ありがとう")).toMatchObject({ ok: true });
    expect(await answer("ありがとう")).toMatchObject({ ok: false, status: 429 });
    expect(written).toHaveLength(1);
  });

  it("文か声が違えば、続けて送れる", async () => {
    const answer = setup();
    await answer("ありがとう");
    expect(await answer("ありがとう!")).toMatchObject({ ok: true });
    expect(await answer("ありがとう", KOE.replace("k1", "k2"))).toMatchObject({ ok: true });
    expect(written).toHaveLength(3);
  });

  it("同時に2つ届いて書けなかったときも、すぐ送り直せる", async () => {
    const answer = setup();
    down = true;
    await Promise.all([answer("ありがとう"), answer("ありがとう")]);
    down = false;
    expect(await answer("ありがとう")).toMatchObject({ ok: true });
  });

  it("書けなかったときは、同じ文をすぐ送り直せる", async () => {
    const answer = setup();
    down = true;
    expect(await answer("ありがとう")).toMatchObject({ ok: false, status: 500 });
    down = false;
    expect(await answer("ありがとう")).toMatchObject({ ok: true });
  });
});

describe("Bluesky のポストのリンク", () => {
  const links = async (text: string) => {
    const bytes = new TextEncoder().encode(text);
    return (await linkFacets(text)).map((f) => {
      const [feature] = f.features as { uri?: string; did?: string }[];
      return [new TextDecoder().decode(bytes.slice(f.index.byteStart, f.index.byteEnd)), feature.uri ?? feature.did];
    });
  };

  it("URL と、実在する相手への @ だけをリンクにする", async () => {
    expect(await links("詳しくは https://example.com/a?b=1 と @friend.bsky.social さん、 @nobody.bsky.social さん #タグ")).toEqual([
      ["https://example.com/a?b=1", "https://example.com/a?b=1"],
      ["@friend.bsky.social", "did:plc:friend"],
    ]);
  });

  it("日本語の句読点と括弧は URL に含めない", async () => {
    expect(await links("公開は mado.blue。見てね")).toEqual([["mado.blue", "https://mado.blue"]]);
    expect(await links("これ https://example.com/a、いいよ")).toEqual([["https://example.com/a", "https://example.com/a"]]);
    expect(await links("記事 https://ja.wikipedia.org/wiki/水槽 です")).toEqual([["https://ja.wikipedia.org/wiki/水槽", "https://ja.wikipedia.org/wiki/水槽"]]);
  });

  it("空けずに続く日本語は、ホスト名に含めない", async () => {
    expect(await links("mado.blueです")).toEqual([["mado.blue", "https://mado.blue"]]);
    expect(await links("https://mado.blueを見て")).toEqual([["https://mado.blue", "https://mado.blue"]]);
    expect(await links("(https://example.com/a)。")).toEqual([["https://example.com/a", "https://example.com/a"]]);
  });

  it("ポストが断られるような、読めない URL は付けない", async () => {
    for (const text of ["https://、のように", "https://… から始まる", "https://. だよ", "http://「a」", "http://-", "taro.name@gmail.com まで", "https://user.name@example.com/"]) {
      expect(await links(text)).toEqual([]);
    }
    const text = "これ https://example.com/a?b=1#c、と https://、 と mado.blueです @friend.bsky.social";
    const post = { $type: "app.bsky.feed.post", text, createdAt: new Date().toISOString(), facets: await linkFacets(text) };
    expect(post.facets).toHaveLength(3);
    expect(AppBskyFeedPost.validateRecord(post).success).toBe(true);
  });

  it("リンクが無い文には何も付けない", async () => {
    expect(await links("ありがとうございます！")).toEqual([]);
  });
});

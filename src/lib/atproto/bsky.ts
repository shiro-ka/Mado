import { AppBskyRichtextFacet, RichText } from "@atproto/api";
import type { SessionFetch } from "../oauth.server.js";
import { createRecord, resolveHandle, xrpc } from "./client.js";
import { ogImagePath } from "../urls.js";
import { CATCHPHRASE } from "../brand.js";
import { byteLength } from "../text.js";

export async function isFollowing(
  sessionFetch: SessionFetch,
  actorDid: string
): Promise<boolean | null> {
  try {
    const data = await xrpc<{ viewer?: { following?: string } }>({
      sessionFetch,
      method: "GET",
      lexicon: `app.bsky.actor.getProfile?actor=${encodeURIComponent(actorDid)}`,
    });
    return typeof data.viewer?.following === "string";
  } catch (err) {
    console.warn("[bsky] reading the follow relation failed", err);
    return null;
  }
}

export async function writeFollow(params: {
  sessionFetch: SessionFetch;
  did: string;
  subjectDid: string;
}): Promise<{ uri: string; cid: string } | null> {
  const { sessionFetch, did, subjectDid } = params;
  try {
    const record = {
      $type: "app.bsky.graph.follow",
      subject: subjectDid,
      createdAt: new Date().toISOString(),
    };
    return await createRecord(sessionFetch, did, "app.bsky.graph.follow", record);
  } catch (err) {
    console.error("[bsky] writing the follow failed", err);
    return null;
  }
}

async function uploadThumb(
  sessionFetch: SessionFetch,
  imageUrl: string
): Promise<unknown | null> {
  try {
    const imgRes = await fetch(imageUrl);
    if (!imgRes.ok) throw new Error(`the card image answered ${imgRes.status}`);
    const data = await imgRes.arrayBuffer();
    const uploadRes = await sessionFetch("/xrpc/com.atproto.repo.uploadBlob", {
      method: "POST",
      headers: { "Content-Type": "image/png" },
      body: data,
    });
    if (!uploadRes.ok) throw new Error(`uploadBlob answered ${uploadRes.status}: ${await uploadRes.text()}`);
    const json = (await uploadRes.json()) as { blob: unknown };
    return json.blob;
  } catch (err) {
    console.error("[bsky] uploading the card image failed", err);
    return null;
  }
}

const MAX_MENTIONS = 5;
const JAPANESE_PUNCTUATION = /[、。，．！？「」『』（）【】〈〉《》…]/;

const LINK = /^(https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})(:\d+)?(?=$|[^a-z0-9.@-])([/?#].*)?/i;

function trimLink(rich: RichText, facet: AppBskyRichtextFacet.Main): AppBskyRichtextFacet.Main | null {
  const { byteStart, byteEnd } = facet.index;
  const [found] = rich.unicodeText.slice(byteStart, byteEnd).split(JAPANESE_PUNCTUATION);
  const match = LINK.exec(found);
  if (!match) return null;
  const [whole] = match;
  const url = whole.endsWith(")") && !whole.includes("(") ? whole.slice(0, -1) : whole;
  const uri = match[1] ? url : `https://${url}`;
  if (!URL.canParse(uri)) return null;
  return {
    ...facet,
    index: { byteStart, byteEnd: byteStart + byteLength(url) },
    features: [{ $type: "app.bsky.richtext.facet#link", uri }],
  };
}

export async function linkFacets(text: string): Promise<AppBskyRichtextFacet.Main[]> {
  const rich = new RichText({ text });
  rich.detectFacetsWithoutResolution();
  let mentions = 0;
  const facets = await Promise.all(
    (rich.facets ?? []).map(async (facet): Promise<AppBskyRichtextFacet.Main | null> => {
      const [feature] = facet.features;
      if (AppBskyRichtextFacet.isLink(feature)) return trimLink(rich, facet);
      if (!AppBskyRichtextFacet.isMention(feature) || ++mentions > MAX_MENTIONS) return null;
      const did = await resolveHandle(feature.did).catch(() => null);
      return did ? { ...facet, features: [{ $type: "app.bsky.richtext.facet#mention", did }] } : null;
    }),
  );
  return facets.filter((facet) => facet !== null);
}

export async function createBskyPost(params: {
  sessionFetch: SessionFetch;
  ownerDid: string;
  text: string;
  pageUrl?: string;
  ownerName?: string;
}): Promise<{ uri: string; cid: string } | null> {
  const { sessionFetch, ownerDid, text, pageUrl, ownerName } = params;

  const facets = await linkFacets(text);
  const record: Record<string, unknown> = {
    $type: "app.bsky.feed.post",
    text,
    ...(facets.length ? { facets } : {}),
    createdAt: new Date().toISOString(),
    langs: ["ja"],
  };

  if (pageUrl) {
    const page = new URL(pageUrl);
    const ogImageUrl = page.origin + ogImagePath(page.pathname);
    const thumb = await uploadThumb(sessionFetch, ogImageUrl);
    record.embed = {
      $type: "app.bsky.embed.external",
      external: {
        uri: pageUrl,
        title: ownerName ? `${ownerName}への声` : "Mado",
        description: CATCHPHRASE,
        ...(thumb ? { thumb } : {}),
      },
    };
  }

  try {
    return await createRecord(sessionFetch, ownerDid, "app.bsky.feed.post", record);
  } catch (err) {
    console.error("[bsky] writing the post failed", err);
    return null;
  }
}

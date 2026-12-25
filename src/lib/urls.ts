export const NSID = {
  BOX: "blue.mado.box",
  KOE: "blue.mado.koe",
  ANSWER: "blue.mado.answer",
} as const;

export const BSKY_SOCIAL = "https://bsky.social";

export function bskyProfileUrl(handle: string): string {
  return `https://bsky.app/profile/${handle}`;
}

export function bskyPostUrl(atUri: string): string | null {
  const m = atUri.match(/^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/);
  if (!m) return null;
  return `${bskyProfileUrl(m[1])}/post/${m[2]}`;
}

export function profilePath(handle: string): string {
  return `/@${handle}`;
}

export function boxPath(handle: string, slug: string): string {
  return `${profilePath(handle)}/${slug}`;
}

export function koePath(handle: string, slug: string, rkey: string): string {
  return `${boxPath(handle, slug)}/${rkey}`;
}

export function ogImagePath(pagePath: string, version?: number | null): string {
  return `/og${pagePath}${version ? `?v=${version}` : ""}`;
}

export function boxUri(did: string, rkey: string): string {
  return `at://${did}/${NSID.BOX}/${rkey}`;
}

export function koeUri(did: string, rkey: string): string {
  return `at://${did}/${NSID.KOE}/${rkey}`;
}

export function rkeyOfUri(uri: string): string {
  return uri.split("/").pop() ?? "";
}

const TID = /^[234567abcdefghij][234567a-z]{12}$/;
const TID_DIGITS = "234567abcdefghijklmnopqrstuvwxyz";

export function tidSeconds(rkey: string): number {
  if (!TID.test(rkey)) return 0;
  let micros = 0;
  for (const c of rkey.slice(0, 11)) micros = micros * 32 + TID_DIGITS.indexOf(c);
  return Math.floor(micros / 1_000_000);
}

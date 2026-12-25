import type { CloudflareStore } from "./store.server.js";
import type { Answer, QuestionBox } from "./types.js";
import { koeUri, rkeyOfUri } from "./urls.js";

type Ctx = { waitUntil(work: Promise<unknown>): void } | undefined;

const SCAN_LAG_SECONDS = 300;
const SCAN_CAP = 3000;

function goneBefore(found: number): number {
  return found < SCAN_CAP ? Math.floor(Date.now() / 1000) - SCAN_LAG_SECONDS : 0;
}

export function syncBoxes(store: CloudflareStore, ctx: Ctx, ownerDid: string, boxes: QuestionBox[]): void {
  const refs = boxes.map((b) => ({ ownerDid, rkey: b.rkey, slug: b.slug, title: b.title }));
  const work = store.syncBoxes(ownerDid, refs, goneBefore(refs.length)).catch((err) => console.error("[sync] syncing the boxes failed", err));
  ctx?.waitUntil(work);
}

export function syncAnswers(store: CloudflareStore, ctx: Ctx, ownerDid: string, answers: Map<string, Answer[]>): void {
  const refs = [...answers].flatMap(([uri, list]) => {
    const koeRkey = rkeyOfUri(uri);
    if (uri !== koeUri(ownerDid, koeRkey)) return [];
    return list.map((a) => ({ ownerDid, rkey: a.rkey, koeRkey, createdAt: Math.floor(Date.parse(a.createdAt) / 1000) }));
  });
  const work = store.syncAnswers(ownerDid, refs, goneBefore(refs.length)).catch((err) => console.error("[sync] syncing the answers failed", err));
  ctx?.waitUntil(work);
}

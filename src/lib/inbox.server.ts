import type { CloudflareStore } from "./store.server.js";
import type { Answer, QuestionBox, ReceivedQuestion } from "./types.js";
import { listQuestions, listBoxes, getProfiles, getAnswersByOwner } from "./atproto/index.js";
import { koePath, koeUri, rkeyOfUri } from "./urls.js";

const DELIVERY_SLACK_MS = 5000;
const SCAN_LAG_SEC = 300;
const SCAN_CAP = 3000;

async function loadInbox(store: CloudflareStore, ownerDid: string) {
  const [{ handled: handledSet, senders, latestSentAt }, blocks] = await Promise.all([
    store.listDeliveryState(ownerDid),
    store.listBlocks(ownerDid),
  ]);
  const questions = await listQuestions(ownerDid, latestSentAt * 1000 + DELIVERY_SLACK_MS);
  const blockSet = new Set(blocks);
  return questions
    .map((q): ReceivedQuestion => ({
      ...q,
      handled: handledSet.has(q.rkey),
      senderDid: senders.get(q.rkey),
    }))
    .filter((q) => !q.senderDid || !blockSet.has(q.senderDid));
}

function answerBodies(list: Answer[] = []) {
  return list.map((a) => a.body);
}

async function syncRecords(store: CloudflareStore, ownerDid: string, boxes: QuestionBox[], answers: Map<string, Answer[]>) {
  const refs = [...answers].flatMap(([uri, list]) => {
    const koeRkey = rkeyOfUri(uri);
    if (uri !== koeUri(ownerDid, koeRkey)) return [];
    return list.map((a) => ({ ownerDid, rkey: a.rkey, koeRkey, createdAt: Math.floor(Date.parse(a.createdAt) / 1000) }));
  });
  const goneBefore = refs.length < SCAN_CAP ? Math.floor(Date.now() / 1000) - SCAN_LAG_SEC : 0;
  await store.syncOwnerRecords(
    ownerDid,
    refs,
    boxes.map((b) => ({ ownerDid, rkey: b.rkey, slug: b.slug, title: b.title })),
    goneBefore,
  );
}

export async function buildInbox(
  store: CloudflareStore,
  ctx: { waitUntil(work: Promise<unknown>): void } | undefined,
  owner: { did: string; handle: string },
  boxRkey?: string,
) {
  const [loaded, boxes, answers] = await Promise.all([
    loadInbox(store, owner.did),
    listBoxes(owner.did),
    getAnswersByOwner(owner.did),
  ]);
  const syncing = syncRecords(store, owner.did, boxes, answers).catch((err) => console.error("[inbox] syncing the answers and boxes failed", err));
  ctx?.waitUntil(syncing);
  const questions = boxRkey ? loaded.filter((q) => rkeyOfUri(q.boxUri) === boxRkey) : loaded;
  const boxMap = new Map(boxes.map((b) => [b.rkey, b]));
  const profiles = await getProfiles([
    ...new Set(questions.map((q) => q.senderDid).filter((d): d is string => !!d)),
  ]);
  const allQuestions = questions.map((q) => {
    const box = boxMap.get(rkeyOfUri(q.boxUri));
    const href = box ? koePath(owner.handle, box.slug, q.rkey) : `/receive`;
    const profile = q.senderDid ? profiles.get(q.senderDid) : undefined;
    return {
      ...q,
      href,
      boxTitle: box?.title,
      answers: answerBodies(answers.get(q.uri)),
      senderHandle: profile?.handle,
      senderDisplayName: profile?.displayName,
      senderAvatar: profile?.avatar,
    };
  });
  return { allQuestions };
}

import { listAnswers, readAnswerRecord } from "./atproto/index.js";
import { edgeDelete, edgeGet, edgePut } from "./edgeCache.server.js";
import { SHOWN_ANSWERS, keyOf } from "./sentAnswers.js";
import type { CloudflareStore } from "./store.server.js";
import type { Answer, AnswerRef, KoeAnswers } from "./types.js";
import { koeUri } from "./urls.js";

const READ_WAIT_MS = 4000;
const MAX_SINGLE_READS = 8;
const BODY_CACHE_SECONDS = 60 * 60;
const MAX_CACHE_DELETES = 20;

type AnswerRead = { ref: AnswerRef; answer: Answer | null; failed: boolean };

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function cacheKey(ref: { ownerDid: string; rkey: string }): string {
  return `answer:${ref.ownerDid}:${ref.rkey}`;
}

async function readAnswer(ref: AnswerRef) {
  const cached = await edgeGet(cacheKey(ref));
  if (cached) return JSON.parse(cached) as { koeUri: string; answer: Answer };
  const read = await readAnswerRecord(ref.ownerDid, ref.rkey);
  if (read && read !== "missing") await edgePut(cacheKey(ref), JSON.stringify(read), BODY_CACHE_SECONDS);
  return read;
}

function readAnswers(store: CloudflareStore, refs: AnswerRef[]): Promise<AnswerRead[]> {
  return Promise.all(
    refs.map(async (ref): Promise<AnswerRead> => {
      try {
        const read = await within(readAnswer(ref), READ_WAIT_MS);
        if (read === "missing") {
          await store
            .deleteAnswer(ref.ownerDid, ref.rkey)
            .catch((err) => console.error("[answers] dropping a deleted answer failed", err));
          return { ref, answer: null, failed: false };
        }
        return { ref, answer: read?.koeUri === koeUri(ref.ownerDid, ref.koeRkey) ? read.answer : null, failed: false };
      } catch (err) {
        console.warn("[answers] reading an answer failed", err);
        return { ref, answer: null, failed: true };
      }
    }),
  );
}

export async function answersOfKoe(store: CloudflareStore, ownerDid: string, koeRkey: string): Promise<Answer[]> {
  const refs = await store.listAnswerRefs(ownerDid, koeRkey);
  if (refs.length > MAX_SINGLE_READS) return listAnswers(ownerDid, koeUri(ownerDid, koeRkey));
  const reads = await readAnswers(store, refs);
  if (reads.some((r) => r.failed)) return listAnswers(ownerDid, koeUri(ownerDid, koeRkey));
  return reads.flatMap((r) => r.answer ?? []);
}

export async function answersOfSentKoes(
  store: CloudflareStore,
  senderDid: string,
  koes: { ownerDid: string; koeRkey: string }[],
): Promise<KoeAnswers[]> {
  const reads = await readAnswers(store, await store.listSentAnswerRefs(senderDid, koes, SHOWN_ANSWERS));
  return koes.map(({ ownerDid, koeRkey }) => {
    const own = reads.filter((r) => keyOf(r.ref) === keyOf({ ownerDid, koeRkey }));
    return { ownerDid, koeRkey, answers: own.flatMap((r) => r.answer?.body ?? []), failed: own.some((r) => r.failed) };
  });
}

export async function forgetAnswerBodies(store: CloudflareStore, ownerDid: string, koeRkeys: string[]): Promise<void> {
  const rkeys = await store.listAnswerRkeys(ownerDid, koeRkeys);
  await Promise.all(rkeys.slice(0, MAX_CACHE_DELETES).map((rkey) => edgeDelete(cacheKey({ ownerDid, rkey }))));
}

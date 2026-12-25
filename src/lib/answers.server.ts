import { listAnswers, readAnswerRecord } from "./atproto/index.js";
import type { CloudflareStore } from "./store.server.js";
import type { Answer, AnswerRef } from "./types.js";
import { koeUri } from "./urls.js";

const READ_WAIT_MS = 4000;
const MAX_SINGLE_READS = 8;

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

export type AnswerRead = { ref: AnswerRef; answer: Answer | null; failed: boolean };

export function readAnswers(store: CloudflareStore, refs: AnswerRef[]): Promise<AnswerRead[]> {
  return Promise.all(
    refs.map(async (ref): Promise<AnswerRead> => {
      try {
        const read = await within(readAnswerRecord(ref.ownerDid, ref.rkey), READ_WAIT_MS);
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

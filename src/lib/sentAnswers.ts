import type { SentItem } from "./types.js";

export const SHOWN_ANSWERS = 2;
export const ANSWERS_PER_CALL = 8;
const REQUEST_BUDGET = 40;

type Item = Pick<SentItem, "ownerDid" | "koeRkey" | "answerCount">;

export function keyOf(koe: { ownerDid: string; koeRkey: string }): string {
  return `${koe.ownerDid}:${koe.koeRkey}`;
}

export function batchAnswers<T extends Item>(items: T[]): T[][] {
  const batches: T[][] = [];
  let batch: T[] = [];
  let owners = new Set<string>();
  let answers = 0;
  for (const item of items) {
    if (item.answerCount === 0) continue;
    const need = Math.min(item.answerCount, SHOWN_ANSWERS);
    const requests = 3 * (new Set(owners).add(item.ownerDid).size + answers + need);
    if (batch.length && (answers + need > ANSWERS_PER_CALL || requests > REQUEST_BUDGET)) {
      batches.push(batch);
      batch = [];
      owners = new Set();
      answers = 0;
    }
    batch.push(item);
    owners.add(item.ownerDid);
    answers += need;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

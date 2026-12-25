import type { InboxItem, QuestionBox, SentItem } from "$lib/types.js";

const createdAt = new Date(0).toISOString();

export function placeholderQuestions(n: number): InboxItem[] {
  return Array.from({ length: n }, (_, i) => ({
    uri: "",
    cid: "",
    rkey: `loading-${i}`,
    boxUri: "",
    body: "読み込み中の声",
    createdAt,
    handled: false,
    senderHandle: "loading.bsky.social",
    senderDisplayName: "読み込み中",
    href: "",
    boxTitle: "読み込み中の窓",
    answers: [],
  }));
}

export function placeholderSent(n: number): SentItem[] {
  return Array.from({ length: n }, (_, i) => ({
    ownerDid: "",
    koeRkey: `loading-${i}`,
    body: "読み込み中の声",
    sentAt: createdAt,
    href: "",
    boxTitle: "読み込み中の窓",
    ownerHandle: "loading.bsky.social",
    ownerDisplayName: "読み込み中",
    answerCount: 0,
    hasNewAnswer: false,
    answersIncluded: false,
  }));
}

export function placeholderBoxes(n: number): QuestionBox[] {
  return Array.from({ length: n }, (_, i) => ({
    uri: "",
    cid: "",
    rkey: `loading-${i}`,
    slug: "",
    title: "読み込み中の窓",
    description: "読み込み中",
    isOpen: true,
    createdAt,
    ownerDid: "",
  }));
}

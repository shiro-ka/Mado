export interface QuestionBox {
  uri: string;
  cid: string;
  rkey: string;
  slug: string;
  title: string;
  description?: string;
  isOpen: boolean;
  createdAt: string;
  ownerDid: string;
  ownerHandle?: string;
}

export interface Question {
  uri: string;
  cid: string;
  rkey: string;
  boxUri: string;
  body: string;
  createdAt: string;
}

export type ReceivedQuestion = Question & {
  handled: boolean;
  senderDid?: string;
  senderHandle?: string;
  senderDisplayName?: string;
  senderAvatar?: string;
};

export interface Answer {
  uri: string;
  cid: string;
  rkey: string;
  body: string;
  createdAt: string;
}

export interface BlueMadoBox {
  $type: "blue.mado.box";
  slug: string;
  title: string;
  description?: string;
  isOpen: boolean;
  createdAt: string;
}

export interface BlueMadoKoe {
  $type: "blue.mado.koe";
  body: string;
  box: string;
  createdAt: string;
}

export interface BlueMadoAnswer {
  $type: "blue.mado.answer";
  koe: string;
  body: string;
  createdAt: string;
}

export interface SentRef {
  ownerDid: string;
  koeRkey: string;
  boxRkey: string | null;
  sentAt: string;
  body: string;
  readAt: string | null;
  boxSlug: string | null;
  boxTitle: string | null;
  answerCount: number;
  lastAnswerAt: string | null;
}

export interface AnswerRef {
  ownerDid: string;
  rkey: string;
  koeRkey: string;
  createdAt: number;
}

export interface BoxRef {
  ownerDid: string;
  rkey: string;
  slug: string;
  title: string;
}

export type SentItem = {
  ownerDid: string;
  koeRkey: string;
  body: string;
  sentAt: string;
  href?: string;
  boxTitle?: string;
  ownerHandle?: string;
  ownerDisplayName?: string;
  ownerAvatar?: string;
  answerCount: number;
  hasNewAnswer: boolean;
  answersIncluded: boolean;
};

export type KoeAnswers = { ownerDid: string; koeRkey: string; answers: string[]; failed: boolean };

export type FilterTab = "new" | "heard" | "all";

export type InboxItem = ReceivedQuestion & {
  href: string;
  boxTitle?: string;
  answers: string[];
};

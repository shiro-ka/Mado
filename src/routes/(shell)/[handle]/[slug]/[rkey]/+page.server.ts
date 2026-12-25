import { error, redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { getKoeRecord, getBoxRecord, isBoxDeleted, findBoxBySlug, getProfile } from "$lib/atproto/index.js";
import { answersOfKoe } from "$lib/answers.server.js";
import { requireOwner } from "$lib/owner.server.js";
import { koePath, koeUri as koeUriOf, rkeyOfUri } from "$lib/urls.js";
import type { Question, QuestionBox } from "$lib/types.js";

export const load: PageServerLoad = async ({ params, locals, url }) => {
  const session = await locals.getSession();
  const { handle: cleanHandle, did: ownerDid } = await requireOwner(params.handle, session);
  const store = locals.store;
  const koeUri = koeUriOf(ownerDid, params.rkey);
  const isOwner = session?.did === ownerDid;

  const [record, answers, ownerProfile, card, slugBox] = await Promise.all([
    getKoeRecord(ownerDid, params.rkey),
    answersOfKoe(store, ownerDid, params.rkey),
    getProfile(ownerDid),
    store.getCardStyle(ownerDid),
    findBoxBySlug(ownerDid, params.slug),
  ]);
  const boxOf = (rkey: string) => (slugBox?.rkey === rkey ? Promise.resolve(slugBox) : getBoxRecord(ownerDid, rkey));

  let question: Question | null = record;
  let box: QuestionBox | null = null;
  let boxRkey: string | null = null;
  if (record) {
    boxRkey = rkeyOfUri(record.boxUri);
    box = await boxOf(boxRkey);
  } else if (session && !isOwner) {
    const copy = await store.getSentCopy(ownerDid, params.rkey, session.did);
    if (copy?.boxRkey) {
      boxRkey = copy.boxRkey;
      box = await boxOf(boxRkey);
      if (box) question = { uri: koeUri, cid: "", rkey: params.rkey, boxUri: box.uri, body: copy.body, createdAt: copy.sentAt };
    }
  }

  if (boxRkey && !box && (await isBoxDeleted(ownerDid, boxRkey))) {
    await store.deleteBox(ownerDid, boxRkey).catch((err) => console.error("[/[handle]/[slug]/[rkey]] dropping a deleted box failed", err));
  }
  if (!question || !box) throw error(404, "声が見つかりません");
  if (box.slug !== params.slug) throw redirect(307, koePath(cleanHandle, box.slug, params.rkey));

  const common = {
    cleanHandle,
    ownerName: ownerProfile?.displayName || cleanHandle,
    ownerAvatar: ownerProfile?.avatar,
    box,
    question,
    answers,
    koeUri,
    cardVersion: card?.updatedAt ?? null,
    origin: url.origin,
  };

  if (isOwner) {
    const { handled, senderDid } = await store.getDelivery(ownerDid, params.rkey);
    const [senderProfile, senderBlocked] = senderDid
      ? await Promise.all([getProfile(senderDid), store.isBlocked(ownerDid, senderDid)])
      : [null, false];
    return { ...common, isOwner: true as const, handled, senderDid, senderProfile, senderBlocked };
  }

  return { ...common, isOwner: false as const, ownerDid };
};

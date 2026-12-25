import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { answersOfSentKoes } from "$lib/answers.server.js";
import { getProfiles } from "$lib/atproto/index.js";
import { batchAnswers, keyOf } from "$lib/sentAnswers.js";
import type { KoeAnswers, SentItem, SentRef } from "$lib/types.js";
import { koePath } from "$lib/urls.js";

function hasNewAnswer(r: SentRef): boolean {
  return !!r.lastAnswerAt && (r.readAt === null || Date.parse(r.lastAnswerAt) > Date.parse(r.readAt));
}

export const load: PageServerLoad = async ({ locals, url, untrack }) => {
  const session = await locals.getSession();
  if (!session) throw redirect(303, "/?next=/sent");

  const store = locals.store;
  const showsAll = untrack(() => url.searchParams.get("tab")) === "all";
  const listing = store.listSent(session.did).then((refs) => ({
    refs,
    first: batchAnswers(showsAll ? refs : refs.filter(hasNewAnswer))[0] ?? [],
  }));

  const firstAnswers = listing.then(
    async ({ first }): Promise<KoeAnswers[]> => {
      try {
        return first.length ? await answersOfSentKoes(store, session.did, first) : [];
      } catch (err) {
        console.error("[/sent] reading the first answers failed", err);
        return first.map(({ ownerDid, koeRkey }) => ({ ownerDid, koeRkey, answers: [], failed: true }));
      }
    },
    () => [],
  );

  return {
    firstAnswers,
    sent: listing.then(async ({ refs, first }) => {
      const included = new Set(first.map(keyOf));
      const profiles = await getProfiles([...new Set(refs.map((r) => r.ownerDid))]);

      return refs.map((r): SentItem => {
        const profile = profiles.get(r.ownerDid);
        return {
          ownerDid: r.ownerDid,
          koeRkey: r.koeRkey,
          body: r.body,
          sentAt: r.sentAt,
          href: r.boxSlug && profile?.handle ? koePath(profile.handle, r.boxSlug, r.koeRkey) : undefined,
          boxTitle: r.boxTitle ?? undefined,
          ownerHandle: profile?.handle,
          ownerDisplayName: profile?.displayName,
          ownerAvatar: profile?.avatar,
          answerCount: r.answerCount,
          hasNewAnswer: hasNewAnswer(r),
          answersIncluded: included.has(keyOf(r)),
        };
      });
    }),
  };
};

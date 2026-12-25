import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { getProfiles } from "$lib/atproto/index.js";
import type { SentItem } from "$lib/types.js";
import { koePath } from "$lib/urls.js";

export const load: PageServerLoad = async ({ locals }) => {
  const session = await locals.getSession();
  if (!session) throw redirect(303, "/?next=/sent");

  const store = locals.store;

  return {
    sent: (async () => {
      const refs = await store.listSent(session.did);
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
          hasNewAnswer: !!r.lastAnswerAt && (r.readAt === null || Date.parse(r.lastAnswerAt) > Date.parse(r.readAt)),
        };
      });
    })(),
  };
};

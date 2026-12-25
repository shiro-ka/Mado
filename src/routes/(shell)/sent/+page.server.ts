import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { getAnswersByOwner, getProfiles, listBoxes } from "$lib/atproto/index.js";
import { requestColo } from "$lib/requestScope.server.js";
import type { SentItem } from "$lib/types.js";
import { koePath, koeUri } from "$lib/urls.js";

const OWNER_WAIT_MS = 4000;

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function recordOwnerCount(env: App.Platform["env"] | undefined, owners: number) {
  try {
    env?.EVENTS?.writeDataPoint({ blobs: ["sent-owners", requestColo() ?? "?"], doubles: [1, owners], indexes: ["sent-owners"] });
  } catch (err) {
    console.warn("[/sent] recording the owner count failed", err);
  }
}

export const load: PageServerLoad = async ({ locals, platform }) => {
  const session = await locals.getSession();
  if (!session) throw redirect(303, "/?next=/sent");

  const store = locals.store;

  return {
    sent: (async () => {
      const refs = await store.listSent(session.did, 200);

      const owners = [...new Set(refs.map((r) => r.ownerDid))];
      recordOwnerCount(platform?.env, owners.length);
      const [perOwner, profiles] = await Promise.all([
        Promise.all(
          owners.map(async (did) => {
            try {
              const [boxes, answers] = await within(Promise.all([listBoxes(did), getAnswersByOwner(did)]), OWNER_WAIT_MS);
              return [did, { boxes: new Map(boxes.map((b) => [b.rkey, b])), answers }] as const;
            } catch (err) {
              console.warn("[/sent] reading an owner's records failed", err);
              return [did, undefined] as const;
            }
          }),
        ),
        getProfiles(owners),
      ]);
      const byOwner = new Map(perOwner);

      return refs.map((r): SentItem => {
        const owner = byOwner.get(r.ownerDid);
        const profile = profiles.get(r.ownerDid);
        const box = r.boxRkey ? owner?.boxes.get(r.boxRkey) : undefined;
        const answers = owner?.answers.get(koeUri(r.ownerDid, r.koeRkey)) ?? [];
        const latest = answers.at(-1)?.createdAt;
        return {
          ownerDid: r.ownerDid,
          koeRkey: r.koeRkey,
          body: r.body,
          sentAt: r.sentAt,
          href: box && profile?.handle ? koePath(profile.handle, box.slug, r.koeRkey) : undefined,
          boxTitle: box?.title,
          ownerHandle: profile?.handle,
          ownerDisplayName: profile?.displayName,
          ownerAvatar: profile?.avatar,
          answers: answers.map((a) => a.body),
          failed: !owner,
          hasNewAnswer: !!latest && (r.readAt === null || Date.parse(latest) > Date.parse(r.readAt)),
        };
      });
    })(),
  };
};

import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { getProfiles } from "$lib/atproto/index.js";

export const load: PageServerLoad = async ({ locals }) => {
  const session = await locals.getSession();
  if (!session) throw redirect(303, "/?next=/settings/blocks");

  const store = locals.store;
  const dids = await store.listBlocks(session.did);
  const profiles = await getProfiles(dids);
  return {
    blocked: dids.map((did) => ({ did, ...profiles.get(did) })),
  };
};

import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { parseCardStyle, colorsOf } from "$lib/cardStyle.js";
import { getProfile } from "$lib/atproto/index.js";

export const load: PageServerLoad = async ({ locals }) => {
  const session = await locals.getSession();
  if (!session) throw redirect(303, "/?next=/card");
  const [card, prof] = await Promise.all([
    locals.store.getCardStyle(session.did),
    getProfile(session.did).catch(() => null),
  ]);
  const handle = prof?.handle ?? session.handle;
  return {
    colors: colorsOf(parseCardStyle(card?.style)),
    sample: { name: prof?.displayName || handle, handle, avatar: prof?.avatar ?? null },
  };
};

import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { buildInbox } from "$lib/inbox.server.js";

export const load: PageServerLoad = async ({ locals, platform }) => {
  const session = await locals.getSession();
  if (!session) throw redirect(303, "/?next=/receive");

  const store = locals.store;
  const prefs = await store.getNotificationPrefs(session.did);

  return {
    dmTouched: prefs.touched,
    inbox: buildInbox(store, platform?.ctx, session),
  };
};

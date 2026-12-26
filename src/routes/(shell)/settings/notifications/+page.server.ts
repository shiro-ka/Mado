import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { restoreOAuthSession } from "$lib/oauth.server.js";
import { isFollowing } from "$lib/atproto/index.js";
import { getOfficialAccount } from "$lib/notify.server.js";

export const load: PageServerLoad = async ({ platform, locals }) => {
  const session = await locals.getSession();
  if (!session) throw redirect(303, "/?next=/settings/notifications");

  const env = platform!.env;
  const store = locals.store;

  const [prefs, official] = await Promise.all([
    store.getNotificationPrefs(session.did),
    getOfficialAccount(env).catch(() => ({ handle: env.MADO_OFFICIAL_HANDLE!, did: null })),
  ]);

  let following: boolean | null = false;
  if (official && !official.did) {
    following = null;
  } else if (official?.did) {
    const sessionFetch = await restoreOAuthSession(env, store, session.did, session.deviceKey).catch(() => null);
    following = sessionFetch ? await isFollowing(sessionFetch, official.did) : null;
  }

  return {
    dmEnabled: prefs.dmEnabled,
    official,
    following,
  };
};

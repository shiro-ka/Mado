import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, url }) => {
  const session = await locals.getSession();
  if (session) throw redirect(303, url.searchParams.has("login_error") ? "/receive?login_error=1" : "/receive");
  return {};
};

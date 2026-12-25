import type { RequestHandler } from "./$types";
import { renderOg, userCardHtml, loadOgOwner, OG_CACHE_LONG, OG_NO_STORE } from "$lib/og.server.js";
import { truncate } from "$lib/text.js";

export const GET: RequestHandler = async ({ params, platform, locals }) => {
  const owner = await loadOgOwner(params.handle, locals.store);
  const name = truncate(owner.name, 12);
  const allText = name + "の窓" + "@" + owner.handle + "Mado";
  return renderOg(userCardHtml(owner.theme, { name, handle: owner.handle, avatarUri: owner.avatarUri }), allText, platform?.ctx, owner.failed ? OG_NO_STORE : OG_CACHE_LONG);
};

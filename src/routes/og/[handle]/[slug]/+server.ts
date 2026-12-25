import type { RequestHandler } from "./$types";
import { findBoxBySlug } from "$lib/atproto/index.js";
import { renderOg, boxCardHtml, loadOgOwner, OG_CACHE_LONG, OG_NO_STORE } from "$lib/og.server.js";
import { truncate } from "$lib/text.js";

export const GET: RequestHandler = async ({ params, platform, locals }) => {
  const owner = await loadOgOwner(params.handle, locals.store);
  let failed = owner.failed;
  const box = owner.did
    ? await findBoxBySlug(owner.did, params.slug).catch(() => {
        failed = true;
        return null;
      })
    : null;
  const title = truncate(box?.title ?? "窓", 44);
  const allText = title + owner.name + "の窓" + "@" + owner.handle + "Mado";
  return renderOg(
    boxCardHtml(owner.theme, { title, name: owner.name, handle: owner.handle, avatarUri: owner.avatarUri }),
    allText,
    platform?.ctx,
    failed ? OG_NO_STORE : OG_CACHE_LONG,
  );
};

import type { RequestHandler } from "./$types";
import { getKoeRecord, findBoxBySlug } from "$lib/atproto/index.js";
import { renderOg, koeCardHtml, loadOgOwner, OG_CACHE_SHORT, OG_NO_STORE } from "$lib/og.server.js";
import { truncate } from "$lib/text.js";

const FALLBACK_TEXT = "半匿名の声が届きました";

export const GET: RequestHandler = async ({ params, platform, locals }) => {
  const owner = await loadOgOwner(params.handle, locals.store);
  let failed = owner.failed;
  const failSoft = () => {
    failed = true;
    return undefined;
  };
  const [koe, box] = owner.did
    ? await Promise.all([
        getKoeRecord(owner.did, params.rkey).catch(failSoft),
        findBoxBySlug(owner.did, params.slug).catch(failSoft),
      ])
    : [failed ? undefined : null, null];
  if (koe === null) return new Response("Not Found", { status: 404, headers: { "Cache-Control": OG_CACHE_SHORT } });
  const body = truncate(koe?.body || FALLBACK_TEXT, 100);
  const boxTitle = truncate(box?.title ?? "", 32);
  const allText = body + boxTitle + owner.name + "への声" + "@" + owner.handle + "Mado";
  return renderOg(
    koeCardHtml(owner.theme, { body, boxTitle, name: owner.name, handle: owner.handle, avatarUri: owner.avatarUri }),
    allText,
    platform?.ctx,
    failed ? OG_NO_STORE : OG_CACHE_SHORT,
  );
};

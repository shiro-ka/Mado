import { error, redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { resolveMainBoxRkey } from "$lib/mainBox.js";
import { getProfile, listBoxes } from "$lib/atproto/index.js";
import { requireOwner } from "$lib/owner.server.js";
import { boxPath } from "$lib/urls.js";

export const load: PageServerLoad = async ({ params, locals, url }) => {
  const session = await locals.getSession();
  const { handle: cleanHandle, did } = await requireOwner(params.handle, session);
  if (session?.did !== did) throw redirect(303, boxPath(cleanHandle, params.slug));

  const [profile, overrideRkey, boxes] = await Promise.all([
    getProfile(did).catch(() => null),
    locals.store.getMainBoxRkey(did),
    listBoxes(did),
  ]);
  const box = boxes.find((b) => b.slug === params.slug);
  if (!box) throw error(404, "窓が見つかりません");
  const isMain = box.rkey === resolveMainBoxRkey(boxes, overrideRkey);

  return {
    cleanHandle,
    publicHandle: profile?.handle ?? cleanHandle,
    box,
    isMain,
    origin: url.origin,
  };
};

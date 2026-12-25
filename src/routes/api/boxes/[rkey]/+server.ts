import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { z } from "zod";
import { jsonError, readJson, withSession } from "$lib/api.server.js";
import { forgetAnswerBodies } from "$lib/answers.server.js";
import { restoreOAuthSession } from "$lib/oauth.server.js";
import { getBoxRecord, updateBoxRecord, deleteBoxWithContents, isSlugTaken } from "$lib/atproto/index.js";
import { slugSchema, boxTitleSchema, boxDescriptionSchema } from "$lib/validation.js";

const updateSchema = z.object({
  title: boxTitleSchema.optional(),
  description: boxDescriptionSchema.optional(),
  isOpen: z.boolean().optional(),
  slug: slugSchema.optional(),
});

export const PATCH: RequestHandler = (event) =>
  withSession(event, async ({ env, store, session }) => {
    const data = await readJson(event.request, updateSchema);
    if (!data) return jsonError(400, "入力内容を確認してください");

    const [sessionFetch, box] = await Promise.all([
      restoreOAuthSession(env, store, session.did, session.deviceKey),
      getBoxRecord(session.did, event.params.rkey),
    ]);
    if (!sessionFetch) return jsonError(401, "再ログインが必要です");
    if (!box) return jsonError(404, "窓が見つかりません");

    if (data.slug && data.slug !== box.slug && (await isSlugTaken(session.did, data.slug, event.params.rkey))) {
      return jsonError(409, "そのURLは既に使われています。別のURLにしてください。");
    }

    const success = await updateBoxRecord({
      sessionFetch,
      did: session.did,
      rkey: event.params.rkey,
      title: data.title ?? box.title,
      description: data.description === undefined ? box.description : data.description || undefined,
      isOpen: data.isOpen ?? box.isOpen,
      slug: data.slug ?? box.slug,
      createdAt: box.createdAt,
    });
    if (!success) return jsonError(500, "更新に失敗しました");
    await store
      .upsertBox({ ownerDid: session.did, rkey: event.params.rkey, slug: data.slug ?? box.slug, title: data.title ?? box.title })
      .catch((err) => console.error("[/api/boxes/[rkey]] recording the box failed", err));

    return json({});
  });

export const DELETE: RequestHandler = (event) =>
  withSession(event, async ({ env, store, session }) => {
    const sessionFetch = await restoreOAuthSession(env, store, session.did, session.deviceKey);
    if (!sessionFetch) return jsonError(401, "再ログインが必要です");

    const deleted = await deleteBoxWithContents({ sessionFetch, did: session.did, boxRkey: event.params.rkey });
    if (!deleted) return jsonError(500, "削除に失敗しました");
    await forgetAnswerBodies(store, session.did, deleted).catch((err) => console.error("[/api/boxes/[rkey]] forgetting the answer bodies failed", err));
    await store.deleteDeliveries(session.did, deleted, event.params.rkey);
    return json({});
  });

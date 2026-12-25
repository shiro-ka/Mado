import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { z } from "zod";
import { nanoid } from "nanoid";
import { jsonError, readJson, withSession } from "$lib/api.server.js";
import { restoreOAuthSession } from "$lib/oauth.server.js";
import { createBoxRecord, isSlugTaken } from "$lib/atproto/index.js";
import { slugSchema, boxTitleSchema, boxDescriptionSchema } from "$lib/validation.js";

const createBoxSchema = z.object({
  title: boxTitleSchema,
  description: boxDescriptionSchema.optional(),
  isOpen: z.boolean().default(true),
  slug: slugSchema.optional(),
});

export const POST: RequestHandler = (event) =>
  withSession(event, async ({ env, store, session }) => {
    const data = await readJson(event.request, createBoxSchema);
    if (!data) return jsonError(400, "入力内容を確認してください");

    const sessionFetch = await restoreOAuthSession(env, store, session.did, session.deviceKey);
    if (!sessionFetch) return jsonError(401, "再ログインが必要です");

    if (data.slug && (await isSlugTaken(session.did, data.slug))) {
      return jsonError(409, "そのURLは既に使われています。別のURLにしてください。");
    }
    const slug = data.slug ?? nanoid(8);

    const result = await createBoxRecord({
      sessionFetch,
      did: session.did,
      slug,
      title: data.title,
      description: data.description || undefined,
      isOpen: data.isOpen,
    });
    if (!result) return jsonError(500, "窓を開けられませんでした");
    await store
      .upsertBox({ ownerDid: session.did, rkey: result.rkey, slug, title: data.title })
      .catch((err) => console.error("[/api/boxes/create] recording the box failed", err));

    return json({ rkey: result.rkey, uri: result.uri, slug });
  });

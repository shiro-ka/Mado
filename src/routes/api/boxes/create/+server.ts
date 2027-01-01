import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { z } from "zod";
import { nanoid } from "nanoid";
import { jsonError, readJson, withSession } from "$lib/api.server.js";
import { restoreOAuthSession } from "$lib/oauth.server.js";
import { createBoxRecord, isSlugTaken } from "$lib/atproto/index.js";
import { sha256Hex } from "$lib/koe.server.js";
import { slugSchema, boxTitleSchema, boxDescriptionSchema } from "$lib/validation.js";

const SAME_BOX_SECONDS = 60;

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

    if (data.slug && (await isSlugTaken(session.did, data.slug))) {
      return jsonError(409, "そのURLは既に使われています。別のURLにしてください。");
    }
    const key = `dedupe:box:${session.did}:${await sha256Hex(JSON.stringify(data))}`;
    const release = () =>
      store.releaseLimits([key]).catch((err) => console.error("[boxes] releasing the box limit failed", err));
    if ((await store.hitLimit(key, SAME_BOX_SECONDS)) > 1) {
      await release();
      return jsonError(429, "同じ窓を開けたばかりです。しばらく待ってからもう一度お試しください。");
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
    if (!result) {
      await release();
      return jsonError(500, "窓を開けられませんでした");
    }

    return json({ rkey: result.rkey, uri: result.uri, slug });
  });

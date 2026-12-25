import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { z } from "zod";
import { jsonError, readJson, withSession } from "$lib/api.server.js";
import { didSchema, rkeySchema, postBodySchema } from "$lib/validation.js";
import { handleSendKoe } from "$lib/koe.server.js";

const sendSchema = z.object({
  body: postBodySchema,
  boxOwnerDid: didSchema,
  boxRkey: rkeySchema,
});

export const POST: RequestHandler = (event) =>
  withSession(event, async ({ env, store, session }) => {
    const data = await readJson(event.request, sendSchema);
    if (!data) return jsonError(400, "入力内容を確認してください");

    const sent = await handleSendKoe(env, store, event.platform!.ctx, session.did, {
      body: data.body,
      ownerDid: data.boxOwnerDid,
      boxRkey: data.boxRkey,
    });
    return sent.ok ? json(sent.value) : jsonError(sent.status, sent.message);
  });

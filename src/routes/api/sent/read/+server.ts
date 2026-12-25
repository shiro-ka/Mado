import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { z } from "zod";
import { jsonError, readJson, withSession } from "$lib/api.server.js";
import { didSchema, rkeySchema } from "$lib/validation.js";

const readSchema = z.object({
  ownerDid: didSchema,
  koeRkey: rkeySchema,
  seenUntil: z.string().refine((v) => !Number.isNaN(Date.parse(v))),
});

export const POST: RequestHandler = (event) =>
  withSession(event, async ({ store, session }) => {
    const data = await readJson(event.request, readSchema);
    if (!data) return jsonError(400, "入力内容を確認してください");
    const seenUntil = Math.min(Math.ceil(Date.parse(data.seenUntil) / 1000), Math.floor(Date.now() / 1000));
    await store.markSentRead(session.did, data.ownerDid, data.koeRkey, seenUntil);
    return json({ ok: true });
  });

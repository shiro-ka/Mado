import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { z } from "zod";
import { answersOfSentKoes } from "$lib/answers.server.js";
import { jsonError, readJson, withSession } from "$lib/api.server.js";
import { ANSWERS_PER_CALL } from "$lib/sentAnswers.js";
import { didSchema, rkeySchema } from "$lib/validation.js";

const answersSchema = z.object({
  koes: z.array(z.object({ ownerDid: didSchema, koeRkey: rkeySchema })).min(1).max(ANSWERS_PER_CALL),
});

export const POST: RequestHandler = (event) =>
  withSession(event, async ({ store, session }) => {
    const data = await readJson(event.request, answersSchema);
    if (!data) return jsonError(400, "入力内容を確認してください");
    return json({ koes: await answersOfSentKoes(store, session.did, data.koes) });
  });

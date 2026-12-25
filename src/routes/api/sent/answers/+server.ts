import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { z } from "zod";
import { jsonError, readJson, withSession } from "$lib/api.server.js";
import { readAnswers } from "$lib/answers.server.js";
import { ANSWERS_PER_CALL, SHOWN_ANSWERS } from "$lib/sentAnswers.js";
import { didSchema, rkeySchema } from "$lib/validation.js";

const answersSchema = z.object({
  koes: z.array(z.object({ ownerDid: didSchema, koeRkey: rkeySchema })).min(1).max(ANSWERS_PER_CALL),
});

export const POST: RequestHandler = (event) =>
  withSession(event, async ({ store, session }) => {
    const data = await readJson(event.request, answersSchema);
    if (!data) return jsonError(400, "入力内容を確認してください");

    const refs = await store.listSentAnswerRefs(session.did, data.koes, SHOWN_ANSWERS);
    const reads = await readAnswers(store, refs);

    return json({
      koes: data.koes.map(({ ownerDid, koeRkey }) => {
        const own = reads.filter((r) => r.ref.ownerDid === ownerDid && r.ref.koeRkey === koeRkey);
        return {
          ownerDid,
          koeRkey,
          answers: own.flatMap(({ answer }) => (answer ? { rkey: answer.rkey, body: answer.body, createdAt: answer.createdAt } : [])),
          failed: own.some((r) => r.failed),
        };
      }),
    });
  });

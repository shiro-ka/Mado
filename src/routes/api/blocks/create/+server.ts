import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { z } from "zod";
import { jsonError, readJson, withSession } from "$lib/api.server.js";
import { didSchema } from "$lib/validation.js";

const blockSchema = z.object({ senderDid: didSchema });

export const POST: RequestHandler = (event) =>
  withSession(event, async ({ store, session }) => {
    const data = await readJson(event.request, blockSchema);
    if (!data) return jsonError(400, "入力内容を確認してください");
    if (data.senderDid === session.did) return jsonError(400, "自分自身をブロックすることはできません");
    await store.addBlock(session.did, data.senderDid);
    return json({});
  });

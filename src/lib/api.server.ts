import { isHttpError, json, type RequestEvent } from "@sveltejs/kit";
import type { z } from "zod";
import { finishAfterDisconnect } from "./requestScope.server.js";
import type { AppSession, CloudflareStore } from "./store.server.js";
import { VIEWER_CHANGED, VIEWER_HEADER } from "./viewerHeader.js";

export function appOrigin(env: App.Platform["env"]): string {
  if (!env.APP_URL) throw new Error("APP_URL is not set");
  return env.APP_URL;
}

export function jsonError(status: number, message: string): Response {
  return json({ message }, { status });
}

export async function readJson<T extends z.ZodTypeAny>(request: Request, schema: T): Promise<z.infer<T> | null> {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

export type Authed<E extends RequestEvent> = {
  event: E;
  env: App.Platform["env"];
  store: CloudflareStore;
  session: AppSession;
};

export async function withSession<E extends RequestEvent>(
  event: E,
  handler: (ctx: Authed<E>) => Promise<Response>,
): Promise<Response> {
  const session = await event.locals.getSession();
  if (!session) return jsonError(401, "ログインが必要です");
  if (event.request.headers.get(VIEWER_HEADER) !== session.did) {
    return json(
      { message: "別のタブでアカウントが切り替わったので、実行しませんでした。画面をいまのアカウントに更新したので、確かめてからもう一度お試しください", code: VIEWER_CHANGED },
      { status: 409 },
    );
  }
  try {
    return await finishAfterDisconnect(handler({ event, env: event.platform!.env, store: event.locals.store, session }));
  } catch (err) {
    if (isHttpError(err)) return jsonError(err.status, err.body.message);
    console.error(`[${event.request.method} ${event.url.pathname}]`, err);
    return jsonError(500, "サーバーでエラーが起きました");
  }
}

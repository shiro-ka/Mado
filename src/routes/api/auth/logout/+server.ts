import type { RequestEvent, RequestHandler } from "./$types";
import { destroySession, signOut } from "$lib/auth.server.js";
import { appOrigin } from "$lib/api.server.js";
import { finishAfterDisconnect } from "$lib/requestScope.server.js";

export const POST: RequestHandler = (event) => finishAfterDisconnect(logout(event));

async function logout({ request, cookies, platform, locals }: RequestEvent): Promise<Response> {
  const env = platform!.env;
  const appUrl = appOrigin(env);
  const store = locals.store;

  const origin = request.headers.get("origin");
  if (origin && origin !== appUrl) {
    return new Response(null, { status: 403 });
  }

  let switched = false;
  try {
    switched = await signOut(cookies, env, store);
  } catch (err) {
    console.error("[/api/auth/logout]", err);
    try {
      switched = await destroySession(cookies, env, store);
    } catch {
    }
  }

  return new Response(null, { status: 303, headers: { Location: switched ? `${appUrl}/receive` : `${appUrl}/` } });
}

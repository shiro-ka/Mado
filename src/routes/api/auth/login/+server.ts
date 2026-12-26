import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { z } from "zod";
import { OAuthResolverError } from "@atproto/oauth-client-node";
import { createOAuthClient, OAUTH_SCOPE, LEGACY_OAUTH_SCOPE } from "$lib/oauth.server.js";
import { startLogin } from "$lib/loginNonce.server.js";
import { jsonError, readJson } from "$lib/api.server.js";
import { BSKY_SOCIAL } from "$lib/urls.js";

const LOGIN_WINDOW_SECONDS = 10 * 60;
const LOGIN_MAX_PER_WINDOW = 30;

async function clientKey(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`mado-login:${ip}`));
  return [...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const loginSchema = z.object({
  handle: z.string().min(1).max(255).optional(),
  next: z.string().max(512).optional(),
  addAccount: z.boolean().optional(),
});

export const POST: RequestHandler = async ({ request, cookies, platform, locals }) => {
  try {
    const env = platform!.env;
    const data = await readJson(request, loginSchema);
    if (!data) return jsonError(400, "ハンドルを正しく入力してください");

    const ip = request.headers.get("cf-connecting-ip");
    if (ip && (await locals.store.hitLimit(`login:${await clientKey(ip)}`, LOGIN_WINDOW_SECONDS)) > LOGIN_MAX_PER_WINDOW) {
      return jsonError(429, "ログインの試行が多すぎます。しばらく待ってからもう一度お試しください");
    }

    const { handle, next, addAccount } = data;
    const client = await createOAuthClient(env, locals.store);
    const state = startLogin(cookies, env, next);
    const authorize = (scope: string) =>
      client.authorize(handle ?? BSKY_SOCIAL, {
        scope,
        state,
        prompt: addAccount ? "select_account" : undefined,
      });
    const url = await authorize(OAUTH_SCOPE).catch((err) => {
      if (!(err instanceof Error && err.message.includes("invalid_scope"))) throw err;
      console.warn("[/api/auth/login] granular scope rejected, falling back", err.message);
      return authorize(LEGACY_OAUTH_SCOPE);
    });

    return json({ redirectUrl: url.toString() });
  } catch (err) {
    console.error("[/api/auth/login]", err);
    if (err instanceof OAuthResolverError) {
      return (err.cause as Error | undefined)?.name === "IdentityResolverError"
        ? jsonError(404, "ハンドルが見つかりませんでした。正しいハンドルか確認してください。")
        : jsonError(503, "ログイン先につながりませんでした。時間をおいてもう一度お試しください");
    }
    return jsonError(500, "サーバーでエラーが起きました");
  }
};

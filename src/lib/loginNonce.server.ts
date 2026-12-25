import type { Cookies } from "@sveltejs/kit";
import { customAlphabet } from "nanoid";
import { appOrigin } from "./api.server.js";
import { safeNext } from "./loginNext.js";

const NONCE_TTL_SECONDS = 10 * 60;
const newNonce = customAlphabet("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", 24);
const NONCE = /^[A-Za-z0-9]{24}$/;

const cookieName = (nonce: string) => `mado_login_${nonce}`;

export function startLogin(cookies: Cookies, env: App.Platform["env"], next: string | undefined): string {
  const nonce = newNonce();
  cookies.set(cookieName(nonce), "1", {
    httpOnly: true,
    secure: appOrigin(env).startsWith("https://"),
    sameSite: "lax",
    maxAge: NONCE_TTL_SECONDS,
    path: "/api/auth/callback",
  });
  return JSON.stringify({ nonce, next: safeNext(next) });
}

export function finishLogin(cookies: Cookies, state: string | null | undefined): { ok: boolean; next?: string } {
  let parsed: { nonce?: unknown; next?: unknown };
  try {
    parsed = JSON.parse(state ?? "");
  } catch {
    return { ok: false };
  }
  const nonce = typeof parsed.nonce === "string" && NONCE.test(parsed.nonce) ? parsed.nonce : null;
  if (!nonce || cookies.get(cookieName(nonce)) !== "1") return { ok: false };
  cookies.delete(cookieName(nonce), { path: "/api/auth/callback" });
  return { ok: true, next: safeNext(parsed.next) };
}

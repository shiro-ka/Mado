import type { RequestHandler } from "./$types";
import { createOAuthClient } from "$lib/oauth.server.js";
import { createSession } from "$lib/auth.server.js";
import { getProfile } from "$lib/atproto/index.js";
import { customAlphabet } from "nanoid";
import { finishLogin } from "$lib/loginNonce.server.js";
import { appOrigin } from "$lib/api.server.js";
import { BSKY_SOCIAL } from "$lib/urls.js";

export const GET: RequestHandler = async ({ url, cookies, platform, locals }) => {
  const env = platform!.env;
  const appUrl = appOrigin(env);

  const error = url.searchParams.get("error");
  const errorDescription = url.searchParams.get("error_description");

  if (error) {
    console.error("[/api/auth/callback]", error, errorDescription);
    return new Response(null, {
      status: 302,
      headers: { Location: `${appUrl}/?login_error=1` },
    });
  }

  try {
    const store = locals.store;
    const deviceKey = customAlphabet(
      "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
      32
    )();
    const client = await createOAuthClient(env, store, deviceKey);
    const { session, state } = await client.callback(url.searchParams);
    const login = finishLogin(cookies, state);
    if (!login.ok) {
      await session.signOut().catch((err) => console.warn("[/api/auth/callback] revoking the unmatched login failed:", err));
      return new Response(null, {
        status: 302,
        headers: { Location: `${appUrl}/?login_error=1` },
      });
    }
    const did = session.did;

    const profile = await getProfile(did).catch(() => null);
    let handle = profile?.handle;
    if (!handle) {
      try {
        const res = await fetch(
          `${BSKY_SOCIAL}/xrpc/com.atproto.repo.describeRepo?repo=${encodeURIComponent(did)}`
        );
        if (res.ok) {
          const data = (await res.json()) as { handle?: string };
          handle = data.handle;
        }
      } catch {
      }
    }

    const appSession = {
      did,
      handle: handle ?? did,
      displayName: profile?.displayName,
      avatar: profile?.avatar,
      deviceKey,
    };

    await store.addUser(did);
    await store.addDeviceSession(deviceKey, did);
    await createSession(cookies, env, store, appSession);

    return new Response(null, {
      status: 302,
      headers: { Location: `${appUrl}${login.next ?? "/receive"}` },
    });
  } catch (err) {
    console.error("[/api/auth/callback]", err);
    return new Response(null, {
      status: 302,
      headers: { Location: `${appUrl}/?login_error=1` },
    });
  }
};

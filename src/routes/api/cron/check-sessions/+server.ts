import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { CloudflareStore } from "$lib/store.server.js";
import { checkOAuthSession, describeError, isSubrequestLimitError } from "$lib/oauth.server.js";
import { jsonError } from "$lib/api.server.js";

const KV_SETTLE_SECONDS = 5 * 60;
const DEVICES_PER_RUN = 4;
const MAX_REVOKED_PER_RUN = 2;

function todaysBatch<T>(devices: T[]): T[] {
  if (devices.length <= DEVICES_PER_RUN) return devices;
  const day = Math.floor(Date.now() / 86_400_000);
  const start = (day * DEVICES_PER_RUN) % devices.length;
  return Array.from({ length: DEVICES_PER_RUN }, (_, i) => devices[(start + i) % devices.length]);
}

async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ah, bh] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const av = new Uint8Array(ah);
  const bv = new Uint8Array(bh);
  let diff = 0;
  for (let i = 0; i < av.length; i++) diff |= av[i] ^ bv[i];
  return diff === 0;
}

export const GET: RequestHandler = async ({ request, platform }) => {
  const env = platform!.env;
  const secret = env.CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret) {
    console.error("[cron/check-sessions] CRON_SECRET is not configured — endpoint locked");
    return jsonError(401, "認証できません");
  }
  if (!(await timingSafeEqual(auth, `Bearer ${secret}`))) {
    return jsonError(401, "認証できません");
  }

  const store = new CloudflareStore(env);
  await store.pruneLimits();
  const createdBefore = Math.floor(Date.now() / 1000) - KV_SETTLE_SECONDS;
  const keyless = await store.forgetKeylessDevices(createdBefore).catch((err) => {
    console.warn(`[cron/check-sessions] forgetting keyless devices failed: ${describeError(err)}`);
    return 0;
  });
  const allDevices = await store.listDeviceSessions(createdBefore);
  const devices = todaysBatch(allDevices);

  let valid = 0;
  let revoked = 0;
  let revokeHeld = 0;
  let errored = 0;
  let subrequestLimited = 0;
  for (const { deviceKey, did } of devices) {
    try {
      const check = await checkOAuthSession(env, store, did, deviceKey);
      if (check.status === "valid") {
        valid++;
      } else if (check.status === "revoked") {
        if (revoked >= MAX_REVOKED_PER_RUN) {
          revokeHeld++;
          continue;
        }
        await store.forgetDevice(deviceKey, did);
        revoked++;
        console.warn(`[cron/check-sessions] revoked: ${check.reason}`);
      } else {
        errored++;
        if (isSubrequestLimitError(check.error)) subrequestLimited++;
        console.warn(`[cron/check-sessions] transient error: ${describeError(check.error)}`);
      }
    } catch (err) {
      errored++;
      if (isSubrequestLimitError(err)) subrequestLimited++;
      console.warn(`[cron/check-sessions] check failed: ${describeError(err)}`);
    }
  }

  console.log(
    `[cron/check-sessions] keyless=${keyless} total=${allDevices.length} checked=${devices.length} valid=${valid} revoked=${revoked} revokeHeld=${revokeHeld} errored=${errored} subrequestLimited=${subrequestLimited}`
  );
  const status = devices.length > 0 && errored === devices.length ? 503 : 200;
  return json({ keyless, total: allDevices.length, checked: devices.length, valid, revoked, revokeHeld, errored, subrequestLimited }, { status });
};

import type { CloudflareStore, AppSession } from "./store.server.js";
import type { SessionFetch } from "./oauth.server.js";
import { restoreAnyOAuthSession } from "./oauth.server.js";
import {
  writeQuestion,
  writeAnswer,
  getBoxRecord,
  getKoeRecord,
  getProfile,
  invalidateRecords,
  createBskyPost,
  NSID,
} from "./atproto/index.js";
import { notifyNewKoe } from "./notify.server.js";
import { appOrigin } from "./api.server.js";
import { koePath, koeUri as koeUriOf, rkeyOfUri } from "./urls.js";
import { newTid } from "./tid.js";

export type Outcome<T> = { ok: true; value: T } | { ok: false; status: number; message: string };

const refuse = (status: number, message: string) => ({ ok: false, status, message }) as const;

const RATE_BOX_TTL = 60;
const RATE_GLOBAL_TTL = 300;
const SPAM_SCORE_THRESHOLD = 6;

type Env = App.Platform["env"];

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function spamScore(profile: NonNullable<Awaited<ReturnType<typeof getProfile>>>): number {
  const day = 24 * 60 * 60 * 1000;
  const createdAt = profile.createdAt ? new Date(profile.createdAt).getTime() : null;
  const ageDays = createdAt !== null ? (Date.now() - createdAt) / day : Infinity;
  const followers = profile.followersCount ?? 0;
  const follows = profile.followsCount ?? 0;
  const posts = profile.postsCount ?? 0;

  let score = 0;
  if (ageDays < 7) score += 2;
  else if (ageDays < 30) score += 1;
  if (followers === 0) score += 2;
  else if (followers < 3) score += 1;
  if (posts === 0) score += 2;
  else if (posts < 5) score += 1;
  if (!profile.avatar) score += 1;
  if (!profile.displayName) score += 1;
  if (follows > 50 && follows > followers * 10) score += 1;
  return score;
}

export async function handleSendKoe(
  env: Env,
  store: CloudflareStore,
  ctx: App.Platform["ctx"],
  senderDid: string,
  input: { body: string; ownerDid: string; boxRkey: string },
): Promise<Outcome<{ uri: string }>> {
  const { body, ownerDid, boxRkey } = input;

  const [box, blocked] = await Promise.all([getBoxRecord(ownerDid, boxRkey), store.isBlocked(ownerDid, senderDid)]);
  if (!box) return refuse(404, "窓が見つかりません");
  if (!box.isOpen) return refuse(403, "この窓は現在受け付けていません");
  if (blocked) return refuse(403, "この窓への送信が制限されています");

  const profilePromise = getProfile(senderDid).then(
    (profile) => ({ profile }),
    () => null,
  );
  const ownerSessionPromise = restoreAnyOAuthSession(env, store, ownerDid);
  ctx.waitUntil(ownerSessionPromise);

  const bodyHash = await sha256Hex(`${ownerDid}:${boxRkey}:${body}`);
  const dedupeKey = `dedupe:send:${senderDid}:${bodyHash}`;
  const boxKey = `rate:box:${senderDid}:${boxRkey}`;
  const globalKey = `rate:global:${senderDid}`;
  const taken: string[] = [];
  const take = async (key: string, ttl: number) => {
    const count = await store.hitLimit(key, ttl);
    taken.push(key);
    return count;
  };
  const release = () =>
    store.releaseLimits(taken).catch((err) => console.error("[koe] releasing the send limits failed", err));

  if ((await take(dedupeKey, RATE_BOX_TTL)) !== 1) {
    await release();
    return refuse(429, "同じ声を送信したばかりです。しばらく待ってからもう一度お試しください。");
  }
  if ((await take(boxKey, RATE_BOX_TTL)) > 1) {
    await release();
    return refuse(429, "送信が多すぎます。しばらく待ってからもう一度お試しください");
  }

  const checked = await profilePromise;
  if (!checked) {
    await release();
    return refuse(503, "アカウントの状態を確かめられませんでした。時間をおいてもう一度お試しください");
  }
  if (!checked.profile || spamScore(checked.profile) >= SPAM_SCORE_THRESHOLD) {
    return refuse(403, "アカウントの状態により送信できません");
  }

  if ((await take(globalKey, RATE_GLOBAL_TTL)) > 5) {
    await release();
    return refuse(429, "送信が多すぎます。しばらく待ってからもう一度お試しください");
  }

  const ownerFetch = await ownerSessionPromise;
  if (typeof ownerFetch !== "function") {
    await release();
    return refuse(
      503,
      ownerFetch === "signed-out"
        ? "この窓はいま、声を受け取れません。オーナーがMadoにログインし直すまでお待ちください。"
        : "声を届けられませんでした。時間をおいてもう一度お試しください",
    );
  }
  const delivering = deliverKoe(store, ownerFetch, { ownerDid, boxUri: box.uri, boxRkey, senderDid, body }).catch((err) => {
    console.error("[koe] delivering the new koe failed", err);
    return null;
  });
  ctx.waitUntil(delivering);
  const delivered = await delivering;
  if (!delivered) {
    await release();
    return refuse(500, "声の送信に失敗しました");
  }

  ctx.waitUntil(notifyNewKoe(env, store, { ownerDid, boxTitle: box.title, body }));
  return { ok: true, value: delivered };
}

async function koeExists(ownerDid: string, koeRkey: string): Promise<boolean | null> {
  try {
    return (await getKoeRecord(ownerDid, koeRkey)) !== null;
  } catch {
    return null;
  }
}

async function deliverKoe(
  store: CloudflareStore,
  ownerFetch: SessionFetch,
  koe: { ownerDid: string; boxUri: string; boxRkey: string; senderDid: string; body: string },
): Promise<{ uri: string } | null> {
  const pending = await store.findPendingDelivery(koe);
  const koeRkey = pending ?? newTid();
  if (!pending) await store.recordPendingDelivery({ ...koe, koeRkey });

  const written =
    (pending && (await koeExists(koe.ownerDid, koeRkey))) ||
    (await writeQuestion({ sessionFetch: ownerFetch, ownerDid: koe.ownerDid, boxUri: koe.boxUri, body: koe.body, rkey: koeRkey })) !== null ||
    (await koeExists(koe.ownerDid, koeRkey));
  if (!written) {
    if (written === false) await store.dropPendingDelivery(koe.ownerDid, koeRkey);
    return null;
  }

  await store.confirmDelivery(koe.ownerDid, koeRkey);
  await invalidateRecords(koe.ownerDid, NSID.KOE);
  return { uri: koeUriOf(koe.ownerDid, koeRkey) };
}

export async function answerKoe(
  env: Env,
  store: CloudflareStore,
  owner: AppSession,
  ownerFetch: SessionFetch,
  input: { koeUri: string; body: string; crosspost: boolean },
): Promise<Outcome<{ uri: string; crossposted: boolean; crosspostUri: string | null }>> {
  const rkey = rkeyOfUri(input.koeUri);
  if (input.koeUri !== koeUriOf(owner.did, rkey)) return refuse(403, "この声に返信する権限がありません");

  const dedupeKey = `dedupe:answer:${await sha256Hex(`${input.koeUri}:${input.body}`)}`;
  const repeats = await store.hitLimit(dedupeKey, RATE_BOX_TTL).catch((err) => {
    console.error("[koe] counting the answer failed", err);
    return 1;
  });
  const release = () =>
    store.releaseLimits([dedupeKey]).catch((err) => console.error("[koe] releasing the answer limit failed", err));
  if (repeats > 1) {
    await release();
    return refuse(429, "同じ返信を投稿したばかりです。しばらく待ってからもう一度お試しください。");
  }

  const boxPromise = input.crosspost
    ? getKoeRecord(owner.did, rkey)
        .then((koe) => (koe ? getBoxRecord(owner.did, rkeyOfUri(koe.boxUri)) : null))
        .catch((err) => {
          console.error("[koe] reading the box for the crosspost failed", err);
          return null;
        })
    : null;
  const result = await writeAnswer({ sessionFetch: ownerFetch, ownerDid: owner.did, koeUri: input.koeUri, body: input.body });
  if (!result) {
    await release();
    return refuse(500, "返信の投稿に失敗しました");
  }
  await store.markHandled(owner.did, rkey).catch((err) => console.error("[koe] marking the answered koe as handled failed", err));

  if (!boxPromise) return { ok: true, value: { uri: result.uri, crossposted: false, crosspostUri: null } };

  const [box, profile] = await Promise.all([boxPromise, getProfile(owner.did).catch(() => null)]);
  if (!box) return { ok: true, value: { uri: result.uri, crossposted: false, crosspostUri: null } };
  const post = await createBskyPost({
    sessionFetch: ownerFetch,
    ownerDid: owner.did,
    text: input.body,
    pageUrl: appOrigin(env) + koePath(profile?.handle ?? owner.handle, box.slug, rkey),
    ownerName: owner.displayName || owner.handle,
  });
  return { ok: true, value: { uri: result.uri, crossposted: post !== null, crosspostUri: post?.uri ?? null } };
}

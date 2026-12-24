import { AtpAgent, type AtpSessionData } from "@atproto/api";
import type { CloudflareStore } from "./store.js";
import { resolveHandle } from "./atproto/index.js";
import { truncate } from "./text.js";
import { appOrigin } from "./api.server.js";


const CHAT_PROXY_DID = "did:web:api.bsky.chat";
const CHAT_SERVICE_TYPE = "bsky_chat";
const OFFICIAL_SESSION_KEY = "official:chat-session";
const DEFAULT_OFFICIAL_PDS = "https://bsky.social";

type Env = App.Platform["env"];

export async function getOfficialAccount(
  env: Env
): Promise<{ handle: string; did: string } | null> {
  const handle = env.MADO_OFFICIAL_HANDLE;
  if (!handle) return null;
  const did = await resolveHandle(handle);
  if (!did) return null;
  return { handle, did };
}

async function officialAgent(env: Env): Promise<AtpAgent | null> {
  const identifier = env.MADO_OFFICIAL_IDENTIFIER;
  const password = env.MADO_OFFICIAL_APP_PASSWORD;
  if (!identifier || !password) return null;

  let storedTokens: string | null = null;
  const tokensOf = (session: AtpSessionData) => `${session.accessJwt}\n${session.refreshJwt}`;
  const agent = new AtpAgent({
    service: env.MADO_OFFICIAL_PDS ?? DEFAULT_OFFICIAL_PDS,
    persistSession: (_evt, session) => {
      if (!session || tokensOf(session) === storedTokens) return;
      storedTokens = tokensOf(session);
      void env.MADO_SESSION.put(OFFICIAL_SESSION_KEY, JSON.stringify(session)).catch(() => {});
    },
  });

  const cachedRaw = await env.MADO_SESSION.get(OFFICIAL_SESSION_KEY);
  if (cachedRaw) {
    try {
      const cached = JSON.parse(cachedRaw) as AtpSessionData;
      storedTokens = tokensOf(cached);
      await agent.resumeSession(cached);
      return agent;
    } catch {
    }
  }

  try {
    await agent.login({ identifier, password });
    return agent;
  } catch (err) {
    console.warn("[notify] official login failed", err);
    return null;
  }
}

async function sendOfficialDm(
  env: Env,
  recipientDid: string,
  text: string
): Promise<boolean> {
  const agent = await officialAgent(env);
  if (!agent) return false;

  try {
    const proxied = agent.withProxy(CHAT_SERVICE_TYPE, CHAT_PROXY_DID);
    const convo = await proxied.chat.bsky.convo.getConvoForMembers({
      members: [recipientDid],
    });
    await proxied.chat.bsky.convo.sendMessage({
      convoId: convo.data.convo.id,
      message: { text },
    });
    return true;
  } catch (err) {
    console.warn("[notify] sendOfficialDm failed", err);
    return false;
  }
}

export async function notifyNewKoe(
  env: Env,
  store: CloudflareStore,
  params: { ownerDid: string; boxTitle?: string; body: string }
): Promise<void> {
  try {
    if (!(await store.getNotificationPrefs(params.ownerDid)).dmEnabled) return;

    const appUrl = appOrigin(env);
    const preview = truncate(params.body, 60);
    const where = params.boxTitle ? `「${params.boxTitle}」` : "あなたのMado";
    const text = `🪟 ${where}に新しい声が届きました。\n\n${preview}\n\n受信トレイで確認 → ${appUrl}/receive`;

    await sendOfficialDm(env, params.ownerDid, text);
  } catch (err) {
    console.warn("[notify] notifyNewKoe error", err);
  }
}

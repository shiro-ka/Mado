import { page } from "$app/state";
import { invalidateAll } from "$app/navigation";
import { VIEWER_CHANGED, VIEWER_HEADER } from "./viewerHeader.js";

class ServerMessage extends Error {}

export function failureText(err: unknown, fallback: string): string {
  return err instanceof ServerMessage ? err.message : fallback;
}

async function call<T = Record<string, unknown>>(url: string, method: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const viewer = (page.data.session as { did?: string } | null | undefined)?.did;
  if (viewer) headers[VIEWER_HEADER] = viewer;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("通信できませんでした");
  }
  const data = (await res.json().catch(() => ({}))) as T & { message?: string; code?: string };
  if (res.status === 409 && data.code === VIEWER_CHANGED) await invalidateAll();
  if (!res.ok) throw data.message ? new ServerMessage(data.message) : new Error("うまくいきませんでした");
  return data;
}

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function markHandled(rkey: string) {
  return call(`/api/questions/${rkey}/handled`, "POST");
}

export function markUnhandled(rkey: string) {
  return call(`/api/questions/${rkey}/handled`, "DELETE");
}

export function deleteKoe(rkey: string) {
  return call(`/api/questions/${rkey}`, "DELETE");
}

export function blockSender(senderDid: string) {
  return call("/api/blocks/create", "POST", { senderDid });
}

export function unblockSender(senderDid: string) {
  return call("/api/blocks/remove", "DELETE", { senderDid });
}

export function markSentRead(ownerDid: string, koeRkey: string, seenUntil: string) {
  return call("/api/sent/read", "POST", { ownerDid, koeRkey, seenUntil });
}

export function readSentAnswers(koes: { ownerDid: string; koeRkey: string }[]) {
  return call<{ koes: { ownerDid: string; koeRkey: string; answers: { rkey: string; body: string; createdAt: string }[]; failed: boolean }[] }>(
    "/api/sent/answers",
    "POST",
    { koes },
  );
}

export function sendKoe(boxOwnerDid: string, boxRkey: string, body: string) {
  return call("/api/questions/send", "POST", { body, boxOwnerDid, boxRkey });
}

export function postAnswer(koeUri: string, body: string, crosspost: boolean) {
  return call<{ uri: string; crossposted: boolean; crosspostUri: string | null }>("/api/answers/create", "POST", {
    koeUri,
    body,
    crosspost,
  });
}

export type BoxInput = { title: string; description?: string; slug?: string };

export function createBox(fields: BoxInput) {
  return call<{ rkey: string; uri: string; slug: string }>("/api/boxes/create", "POST", fields);
}

export function updateBox(rkey: string, fields: BoxInput & { isOpen: boolean }) {
  return call(`/api/boxes/${rkey}`, "PATCH", fields);
}

export function deleteBox(rkey: string) {
  return call(`/api/boxes/${rkey}`, "DELETE");
}

export function setMainBox(rkey: string, main: boolean) {
  return call(`/api/boxes/${rkey}/main`, main ? "POST" : "DELETE");
}

export function saveCardStyle(colors: Record<string, string>) {
  return call<{ updatedAt: number }>("/api/card-style", "POST", colors);
}

export function followOfficial() {
  return call<{ following: boolean }>("/api/notifications/follow", "POST");
}

export function saveNotificationPrefs(dmEnabled: boolean) {
  return call<{ dmEnabled: boolean }>("/api/notifications/prefs", "POST", { dmEnabled });
}

export function startLogin(params: { next?: string; addAccount?: boolean; handle?: string }) {
  return call<{ redirectUrl?: string }>("/api/auth/login", "POST", params);
}

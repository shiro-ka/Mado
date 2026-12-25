import { installRedirectShim } from "$lib/redirectShim.server.js";
import type { Handle } from "@sveltejs/kit";
import { CloudflareStore, type SessionEntry } from "$lib/store.server.js";
import { getSessionEntry } from "$lib/auth.server.js";
import { timingEnabled, wrapEnv, wrapGlobalFetch, traced } from "$lib/timing.server.js";
import { withRequestScope } from "$lib/requestScope.server.js";

installRedirectShim();
wrapGlobalFetch();

export const handle: Handle = async ({ event, resolve }) => {
  const timing = timingEnabled(event.platform?.env);
  if (timing && event.platform) Object.assign(event.platform, { env: wrapEnv(event.platform.env) });
  if (!event.platform) throw new Error("platform is not available");
  const store = new CloudflareStore(event.platform.env);
  let entry: Promise<SessionEntry | undefined> | undefined;
  const { env } = event.platform;
  event.locals.store = store;
  event.locals.getSessionEntry = () =>
    (entry ??= getSessionEntry(event.cookies, env, store));
  event.locals.getSession = () => event.locals.getSessionEntry().then((e) => e?.session);
  const colo = (event.platform?.cf as { colo?: string } | undefined)?.colo;
  const ctx = event.platform.ctx;
  const run = () => withRequestScope(colo, async () => resolve(event), (work) => ctx?.waitUntil(work));
  if (!timing) return run();
  return traced(`${event.request.method} ${event.url.pathname}`, run);
};

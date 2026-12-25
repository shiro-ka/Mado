import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { getProfile, getProfiles, resolveHandle } from "$lib/atproto/index.js";

const BROKEN = "did:plc:brokenbrokenbrokenbroken";
const FINE = "did:plc:finefinefinefinefinefine";
const profile = (did: string) => ({ did, handle: did === BROKEN ? "handle.invalid" : "fine.test" });

beforeAll(() =>
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const body = url.pathname.endsWith("getProfiles")
      ? { profiles: url.searchParams.getAll("actors").map(profile) }
      : profile(url.searchParams.get("actor") ?? "");
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  }),
);
afterAll(() => vi.unstubAllGlobals());

it("ハンドルが壊れている人は、開けるリンクになるように DID で扱う", async () => {
  expect((await getProfile(BROKEN))?.handle).toBe(BROKEN);
  expect((await getProfile(FINE))?.handle).toBe("fine.test");
  const profiles = await getProfiles([BROKEN, FINE]);
  expect(profiles.get(BROKEN)?.handle).toBe(BROKEN);
  expect(profiles.get(FINE)?.handle).toBe("fine.test");
  expect(await resolveHandle(BROKEN)).toBe(BROKEN);
});

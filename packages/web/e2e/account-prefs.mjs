/**
 * e2e preferences helper. The Settings pages' preferences (theme, light or dark, language,
 * background…) belong to the account: a browser's localStorage only caches them for the first
 * frame, and at sign-in the account's copy replaces the cache. So a spec that wants a theme, a
 * language or a background sets it on the account — after logging the request context in, before
 * the page loads. Seeding localStorage instead is overwritten by the account's value, which is
 * whatever an earlier test of the same user left there.
 */
import { expect } from "@playwright/test";

const BASE = process.env.BASE_URL;

/** Writes preferences to the logged-in account (`ui_prefs`; `null` clears one back to its default). */
export async function setAccountPrefs(ctx, prefs) {
  const res = await ctx.put(`${BASE}/api/me/prefs`, { data: prefs });
  expect(res.ok(), await res.text()).toBeTruthy();
}

/** Sets the account's background image (a PNG / JPEG / WebP data URL), or removes it with null. */
export async function setAccountBackgroundImage(ctx, image) {
  const res = await ctx.put(`${BASE}/api/me/background-image`, { data: { image } });
  expect(res.ok(), await res.text()).toBeTruthy();
}

/**
 * Forgets what the account has in its new-chat drafts. A draft keeps its text and the model it was
 * opened with, and is saved a moment after it changes, so a test that opens a new chat as a shared
 * account would start with what the test before it left, or not, as the timing had it.
 */
export async function clearAccountDrafts(ctx) {
  const stored = await ctx.get(`${BASE}/api/me/drafts`);
  expect(stored.ok(), await stored.text()).toBeTruthy();
  const names = Object.keys((await stored.json()).drafts);
  if (names.length === 0) return;
  const res = await ctx.patch(`${BASE}/api/me/drafts`, {
    data: { drafts: Object.fromEntries(names.map((name) => [name, null])) },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
}

/**
 * The keyboard's way past the sidebar, the first thing Tab reaches: a chip at the top start corner.
 *
 * - Given a browser, then it stands in the corner.
 * - Given the desktop window on macOS, then it starts after the traffic lights, which the system
 *   draws over the page, so that none of its words lie under them.
 */
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { standInBridge } from "./window-bridge.mjs";

const BASE = process.env.BASE_URL;
/** Where the row after the traffic lights begins (window-chrome.css). */
const AFTER_THE_LIGHTS = 93;

for (const desktop of [false, true]) {
  test(`the skip link is readable in ${desktop ? "a macOS window" : "a browser"}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await provisionAndLogin(page.request, `skip_${randomUUID().slice(0, 8)}`, "password123");
    await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true });
    if (desktop) await page.addInitScript(standInBridge);
    await page.goto(`${BASE}/chat/new`);
    const link = page.locator('[data-slot="app-shell-skip-link"]');
    // The message box takes the focus as the page settles, and the chip shows only while it has it.
    let box;
    await expect(async () => {
      await link.focus();
      await page.waitForTimeout(200);
      box = await link.boundingBox();
      expect(box.width).toBeGreaterThan(40);
    }).toPass();
    if (desktop) expect(box.x).toBeGreaterThanOrEqual(AFTER_THE_LIGHTS);
    else expect(box.x).toBeLessThan(12);
  });
}

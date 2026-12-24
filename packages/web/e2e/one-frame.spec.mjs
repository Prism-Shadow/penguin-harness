/**
 * A page is one page while its data comes.
 *
 * - Given every page of the shell, opened by its address with every answer a moment late, then the heading
 *   that stands first is the one that stays, and so is the page's scroller: neither is made anew as the data
 *   comes. A heading made anew closes its open menu and loses the focus.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { shellPages, standInBridge } from "./shell-pages.mjs";

const LANES = 4;
const LATE_MS = 250;

/** Keeps every heading and page scroller that was seen, in the order they came. */
function watchFrames() {
  const seen = { heading: [], scroller: [] };
  const PARTS = {
    // The page's own title: a document that a page shows has its own.
    heading: '[data-slot="page-header-title"]',
    scroller: '[data-slot="page-frame"], [data-pane-scroller]',
  };
  const look = () => {
    for (const [part, selector] of Object.entries(PARTS))
      for (const el of document.querySelectorAll(selector)) {
        if (el.closest('[role="dialog"], [data-window]')) continue;
        if (seen[part].some((one) => one.el === el)) continue;
        if (el.checkVisibility({ visibilityProperty: true }))
          seen[part].push({ el, text: el.textContent.trim().slice(0, 60) });
      }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  window.framesSeen = () =>
    Object.entries(seen).flatMap(([part, all]) =>
      all.length > 1
        ? [`${part} made ${all.length} times: ${all.map(({ text }) => `"${text}"`).join(", ")}`]
        : [],
    );
}

test("no page makes its heading or its scroller anew as its data comes", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  // A conversation and an app's window bring their own content under their own name.
  const pages = (await shellPages(page, "one_frame", "password123")).filter(
    ({ name }) => !/^(new chat|conversation|right dock|bottom dock|app window)$/.test(name),
  );
  const storageState = await page.context().storageState();
  const faults = [];
  // The mode is the account's, so the lanes share it.
  for (const mode of new Set(pages.map((entry) => entry.mode))) {
    await setAccountPrefs(page.request, { workMode: mode });
    const waiting = pages.filter((entry) => entry.mode === mode);
    const lane = async () => {
      for (let entry = waiting.shift(); entry !== undefined; entry = waiting.shift()) {
        const context = await page.context().browser().newContext({
          storageState,
          viewport: page.viewportSize(),
        });
        const tab = await context.newPage();
        await tab.addInitScript({ content: `(${standInBridge})("win32"); (${watchFrames})()` });
        const socket = await watchSocket(tab);
        let last = Date.now();
        socket.answerLate(
          ({ method }) => method === "GET",
          () => {
            last = Date.now();
            return new Promise((resolve) => setTimeout(resolve, LATE_MS));
          },
        );
        await tab.goto(entry.path);
        await expect(
          tab.locator(entry.ready).filter({ visible: true }).first(),
          entry.name,
        ).toBeVisible({ timeout: 60_000 });
        // Settled: no answer has been on its way for a second.
        await expect.poll(() => Date.now() - last, { timeout: 30_000 }).toBeGreaterThan(1_250);
        const found = await tab.evaluate(() => window.framesSeen());
        faults.push(...found.map((fault) => `${entry.name}: ${fault}`));
        await context.close();
      }
    };
    await Promise.all(Array.from({ length: LANES }, lane));
  }
  expect(faults).toEqual([]);
});

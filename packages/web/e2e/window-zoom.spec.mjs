/**
 * The desktop window's top row at the steps of the View menu's zoom, on macOS: the traffic lights
 * are the system's and keep their size and place, so the page's pixels grow and shrink around them.
 * The shell's bridge is stood in for, and a zoom is what it is to a page: another factor from the
 * shell and a viewport of as many fewer or more pixels.
 *
 * - Given any step from 25 % to 500 %, the row's first button starts after the lights, by the same
 *   distance in the window's points, with the sidebar open, folded and on a phone-width window.
 * - Given the sidebar at the narrowest it can be dragged to, back and forward stay on it: the
 *   content pane starts after them at every step at which the sidebar stands beside it.
 * - Given the sidebar folded, its rail is as wide as the lights need.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { standInBridge } from "./window-bridge.mjs";

const BASE = process.env.BASE_URL;
/** The window, in its own points. */
const WINDOW = { width: 1440, height: 900 };
/** The lights' right edge in it: 16 in (packages/desktop/src/title-bar.ts), 60 wide on macOS 27. */
const LIGHTS_END = 76;
/** Electron's zoom steps: half a level each, 1.2 to the level's power, between Chromium's bounds. */
const STEPS = [
  -7.5, -6, -4.5, -3.5, -2.5, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3, 4.5, 6, 8.5,
].map((level) => Math.min(5, Math.max(0.25, 1.2 ** level)));

function zoomingBridge() {
  let zoom = 1;
  const listeners = new Set();
  Object.assign(window.penguinWindow, {
    zoomFactor: () => zoom,
    onZoomChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  window.zoomTo = (next) => {
    zoom = next;
    for (const listener of listeners) listener(next);
  };
}

/** A step of the View menu; resolves once the page has drawn it. */
async function zoomTo(page, zoom) {
  await page.setViewportSize({
    width: Math.round(WINDOW.width / zoom),
    height: Math.round(WINDOW.height / zoom),
  });
  await page.evaluate((next) => window.zoomTo(next), zoom);
}

/** The row's edges in the window's points. */
const row = (page, zoom) =>
  page.evaluate((z) => {
    const box = (el) => el?.getBoundingClientRect();
    const nav = document.querySelector('[data-slot="window-nav"]');
    const buttons = [...nav.querySelectorAll("button")].map(box).filter((b) => b.width > 0);
    const side = box(document.querySelector('[data-slot="sidebar-container"]'));
    return {
      first: buttons[0].left * z,
      last: buttons.at(-1).right * z,
      side: side !== undefined && side.width > 0 ? side.right * z : null,
      pane: box(document.querySelector('[data-slot="sidebar-inset"]')).left * z,
    };
  }, zoom);

test("the row keeps clear of the traffic lights at every zoom", async ({ page }) => {
  await page.addInitScript(standInBridge);
  await page.addInitScript(zoomingBridge);
  await page.addInitScript(() => localStorage.setItem("penguin.sidebarWidth", "200"));
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await page.setViewportSize(WINDOW);
  await page.goto(`${BASE}/agents`);
  const fold = page.locator('[data-slot="window-nav"] button').first();
  await expect(fold).toBeVisible();

  const start = (await row(page, 1)).first;
  expect(start).toBeGreaterThan(LIGHTS_END);
  for (const folded of [false, true]) {
    await zoomTo(page, 1);
    if (folded) {
      await fold.click();
      await expect(page.locator('[data-slot="sidebar"][data-state="collapsed"]')).toHaveCount(1);
    }
    for (const zoom of STEPS) {
      await zoomTo(page, zoom);
      const at = `${folded ? "folded" : "open"} at ${Math.round(zoom * 100)} %`;
      await expect
        .poll(async () => Math.abs((await row(page, zoom)).first - start), { message: at })
        .toBeLessThan(0.5);
      // The sidebar comes to its width on a spring.
      if ((await row(page, zoom)).side === null) continue;
      await expect
        .poll(
          async () => {
            const { last, side, pane } = await row(page, zoom);
            return folded ? side - LIGHTS_END : pane - last;
          },
          { message: `the sidebar's edge, ${at}` },
        )
        .toBeGreaterThanOrEqual(0);
    }
  }
});

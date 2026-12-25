/**
 * The desktop window's top row at the steps of the View menu's zoom, on macOS: the traffic lights
 * are the system's and keep their size, so the page's pixels grow and shrink around them. The
 * shell's bridge is stood in for, and a zoom is what it is to a page: a viewport of as many fewer
 * or more pixels, whose `resize` brings the shell's new factor.
 *
 * - Given any step from 25 % to 500 %, the row's first button starts after the lights, by the same
 *   distance in the window's points and, zoomed in, by the page's, and the lights are placed
 *   on that button's line, with the sidebar open and folded, and on the phone's bar where the zoom
 *   makes the page that narrow.
 * - Given the sidebar at the narrowest it can be dragged to, the card starts after back and
 *   forward and search; in both states it starts under the lights.
 * - Given a zoom step, everything on the row and the card's edges are at their new places in the
 *   first frame that shows it: nothing glides there under the lights.
 * - Given the sidebar's sheet on a phone-width page, its first row starts under the lights.
 * - Given a page that fills the window, opened directly, the lights follow the zoom as well.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { standInBridge } from "./window-bridge.mjs";

const BASE = process.env.BASE_URL;
/** The window, in its own points. */
const WINDOW = { width: 1440, height: 900 };
/** The lights' right edge in it: 16 in (packages/desktop/src/title-bar.ts), 60 wide on macOS 27. */
const LIGHTS_END = 76;
/** The air after them: as many of the window's points, or more of the page's pixels zoomed in
 * (web-app/window-chrome.tsx). */
const AIR = 17;
/** Half their height. */
const LIGHTS_HALF = 7;
/** Electron's zoom steps: half a level each, 1.2 to the level's power, between Chromium's bounds. */
const STEPS = [
  -7.5, -6, -4.5, -3.5, -2.5, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3, 4.5, 6, 8.5,
].map((level) => Math.min(5, Math.max(0.25, 1.2 ** level)));

/** The zoom as the preload says it (packages/desktop/src/window-zoom.ts), from the viewport. */
function zoomingBridge(windowWidth) {
  const factor = () => windowWidth / window.innerWidth;
  const listeners = new Set();
  window.placedRow = 0;
  Object.assign(window.penguinWindow, {
    zoomFactor: factor,
    onZoomChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    placeWindowButtons: (center) => {
      window.placedRow = center;
    },
  });
  window.addEventListener("resize", () => {
    for (const listener of listeners) listener(factor());
  });
}

/** What stands on the row and at the card's edges, in the page's pixels, with the page's width. */
function readRow() {
  const box = (el) => {
    const b = el?.getBoundingClientRect();
    return b !== undefined && b.width > 0 && getComputedStyle(el).visibility === "visible"
      ? b
      : null;
  };
  const buttons = [
    ...document.querySelectorAll(
      '[data-slot="window-nav"] button, [data-slot="app-shell-header"] button',
    ),
  ]
    .map(box)
    .filter((b) => b !== null);
  const card = box(document.querySelector(".shell-card"));
  const column = box(document.querySelector('[data-slot="sidebar-container"]'));
  return {
    css: window.innerWidth,
    placed: window.placedRow,
    first: buttons[0]?.left ?? null,
    line: buttons[0] === undefined ? null : buttons[0].top + buttons[0].height / 2,
    last: buttons.at(-1)?.right ?? null,
    card: card === null ? null : { left: card.left, right: card.right },
    column: column?.top ?? null,
  };
}

const viewport = (zoom) => ({
  width: Math.round(WINDOW.width / zoom),
  height: Math.round(WINDOW.height / zoom),
});

/** A zoom step: every frame from the first that shows it until nothing could move any more. */
async function zoomTo(page, zoom) {
  const size = viewport(zoom);
  await page.evaluate(
    ([read, width]) => {
      const row = new Function(`return (${read})()`);
      window.frames_ = [];
      window.framesDone = false;
      let shown = null;
      const look = () => {
        if (window.innerWidth === width) {
          shown ??= performance.now();
          window.frames_.push(row());
        }
        // The clock starts with the step's first frame: a busy machine draws it late.
        if (shown === null || window.frames_.length < 3 || performance.now() - shown < 800)
          requestAnimationFrame(look);
        else window.framesDone = true;
      };
      requestAnimationFrame(look);
    },
    [readRow.toString(), size.width],
  );
  await page.setViewportSize(size);
  await page.waitForFunction(() => window.framesDone);
  return page.evaluate(() => window.frames_);
}

async function open(page, path) {
  await page.addInitScript(standInBridge);
  await page.addInitScript(zoomingBridge, WINDOW.width);
  await page.addInitScript(() => localStorage.setItem("penguin.sidebarWidth", "200"));
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await page.setViewportSize(WINDOW);
  await page.goto(`${BASE}${path}`);
}

for (const folded of [false, true]) {
  test(`the row and the traffic lights keep together at every zoom, the sidebar ${folded ? "folded" : "open"}`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await open(page, "/agents");
    const fold = page.locator('[data-slot="window-nav"] button').first();
    await expect(fold).toBeVisible();
    if (folded) {
      await fold.click();
      await expect(page.locator('.ui-shell[data-sidebar="collapsed"]')).toHaveCount(1);
      await page.waitForTimeout(900);
    }
    for (const zoom of STEPS) {
      const at = `${folded ? "folded" : "open"} at ${Math.round(zoom * 100)} %`;
      const frames = await zoomTo(page, zoom);
      const { first, line, last, card, column, placed } = frames.at(-1);
      const start = LIGHTS_END + AIR * Math.max(1, zoom);
      expect(Math.abs(first * zoom - start), `the first button, ${at}`).toBeLessThan(0.5);
      expect(Math.abs(placed - line) * zoom, `the lights' line, ${at}`).toBeLessThan(0.6);
      for (const [i, frame] of frames.entries()) {
        const { placed: _, ...now } = frame;
        expect(now, `frame ${i}, ${at}`).toEqual({
          css: frame.css,
          first,
          line,
          last,
          card,
          column,
        });
      }
      if (card === null) continue;
      expect(placed * zoom, `the lights' top, ${at}`).toBeGreaterThanOrEqual(LIGHTS_HALF);
      // The page's surface goes up to the window's top; the sidebar's column starts under the lights.
      expect(column * zoom, `the column's top, ${at}`).toBeGreaterThan(placed * zoom + LIGHTS_HALF);
      if (!folded) expect(card.left, `the card's edge, ${at}`).toBeGreaterThanOrEqual(last);
    }
  });
}

test("the sidebar's sheet starts under the traffic lights", async ({ page }) => {
  await open(page, "/agents");
  for (const zoom of [2, 3, 1]) {
    // A window of 640 points at 100 %, or the wide one zoomed in: a phone's page either way.
    await page.setViewportSize(zoom === 1 ? { width: 640, height: 900 } : viewport(zoom));
    await page.locator('[data-slot="app-shell-header"] button').first().click();
    const sheet = page.locator('[data-slot="sidebar"][data-mobile="true"]');
    await expect(sheet).toBeVisible();
    const top = await sheet.evaluate((el) =>
      Math.min(
        ...[...el.querySelectorAll("button, a, input")]
          .map((row) => row.getBoundingClientRect())
          .filter((box) => box.width > 1 && box.height > 1)
          .map((box) => box.top),
      ),
    );
    const factor = zoom === 1 ? WINDOW.width / 640 : zoom;
    const placed = await page.evaluate(() => window.placedRow);
    expect(top * factor, `at ${zoom}`).toBeGreaterThan(placed * factor + LIGHTS_HALF);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  }
});

test("a page that fills the window takes the lights along", async ({ page }) => {
  await open(page, "/login");
  await page.context().clearCookies();
  await page.reload();
  await expect(page.locator('[data-slot="window-nav"]')).toHaveCount(0);
  const at100 = await page.evaluate(() => window.placedRow);
  expect(at100).toBeGreaterThan(LIGHTS_HALF);
  // As narrow as a phone, the row has a hairline under it, and its middle is that much higher.
  await page.setViewportSize(viewport(2));
  await expect.poll(() => page.evaluate(() => window.placedRow)).toBeLessThan(at100);
  await page.setViewportSize(viewport(0.5));
  await expect.poll(() => page.evaluate(() => window.placedRow)).toBe(at100);
});

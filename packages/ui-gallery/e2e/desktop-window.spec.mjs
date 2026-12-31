/**
 * The desktop window's content pane, looked at where only a browser can: the framed app
 * (`app.html`) as the desktop shell's main window (`window=win32`, a stand-in for the shell's
 * window bridge), with scrollbars drawn (headless Chromium hides them unless told otherwise).
 *
 * - Given the plugins page, whose scroller fills the pane, in each theme, at its top and at its
 *   end, the scrollbar's thumb is painted whole: squaring the pane's corners adds no pixel to it.
 * - Given a dock beside a conversation, whose panel ends in the pane's lower corner, the same.
 * - Given such a panel in dark that scrolls sideways too, the sideways thumb is as thick as the
 *   upright one, and the square where the two bars meet has the panel's own colour.
 */
import { test, expect } from "@playwright/test";

const THEMES = ["modern", "github", "geek", "doodle"];
/** The content pane, beside the sidebar. */
const PANE = '.pk-app-shell-body > [data-slot="sidebar-inset"]';
/** A colour nothing on the page has, for the thumb alone. */
const THUMB = "rgb(255, 0, 255)";

test.use({
  viewport: { width: 1280, height: 800 },
  launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] },
});

/** Opens a route in the desktop window. */
async function openWindow(page, theme, route, mode = "light") {
  const params = new URLSearchParams({
    route,
    theme,
    mode,
    accent: "neutral",
    size: "m",
    latin: "theme",
    cjk: "theme",
    lang: "en",
    window: "win32",
  });
  await page.goto(`/app.html?${params}`);
  // The dev server compiles the whole app on the first visit, and may reload it once while it
  // optimizes the app's dependencies; the frame's state is all in its URL, so a reload is harmless.
  await expect(page.locator('[data-slot="window-nav"]')).toBeVisible({ timeout: 45_000 });
}

/** How many pixels of each row the thumb paints, from its first row to its last. */
async function thumbRows(page) {
  const png = await page.screenshot({ animations: "disabled", scale: "css" });
  return page.evaluate(
    async (data) => {
      const image = await createImageBitmap(await (await fetch(data)).blob());
      const { width, height } = image;
      const canvas = new OffscreenCanvas(width, height).getContext("2d");
      canvas.drawImage(image, 0, 0);
      const pixels = canvas.getImageData(0, 0, width, height).data;
      const rows = [];
      for (let y = 0; y < height; y++) {
        let painted = 0;
        for (let x = 0; x < width; x++) {
          const at = 4 * (y * width + x);
          if (pixels[at] > 200 && pixels[at + 1] < 80 && pixels[at + 2] > 200) painted++;
        }
        if (painted > 0) rows.push(painted);
      }
      return rows;
    },
    "data:image/png;base64," + png.toString("base64"),
  );
}

/** The same once two pictures running show it alike: a list may still find out how long it is. */
async function restingRows(page) {
  let rows;
  await expect
    .poll(async () => {
      const before = rows;
      rows = await thumbRows(page);
      return JSON.stringify(rows) === JSON.stringify(before);
    })
    .toBe(true);
  return rows;
}

/** Checks the thumb of `scroller` at both ends of what it scrolls. */
async function expectWholeThumb(page, scroller) {
  await expect
    .poll(() => scroller.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBeGreaterThan(4);
  await page.evaluate(
    (colour) => document.documentElement.style.setProperty("--ui-scrollbar-thumb", colour),
    THUMB,
  );
  const pane = page.locator(PANE);
  for (const end of [false, true]) {
    await scroller.evaluate((el, down) => el.scrollTo(0, down ? el.scrollHeight : 0), end);
    const rows = await restingRows(page);
    await pane.evaluate((el) => el.style.setProperty("border-radius", "0", "important"));
    const uncut = await restingRows(page);
    await pane.evaluate((el) => el.style.removeProperty("border-radius"));
    expect(uncut.length, "the thumb is drawn").toBeGreaterThan(20);
    expect(rows, `at the ${end ? "end" : "top"}`).toEqual(uncut);
  }
}

for (const theme of THEMES) {
  test(`${theme}: the desktop window's pane cuts no corner off a page's scrollbar`, async ({
    page,
  }) => {
    await openWindow(page, theme, "/plugins");
    await expectWholeThumb(page, page.locator(`${PANE} .pk-page-frame`));
  });
}

/** Opens a conversation's Trace in the dock, in a low window; returns the panel's scroller. */
async function openPanel(page, mode) {
  await page.setViewportSize({ width: 1280, height: 420 });
  await openWindow(page, "modern", "/chat/s-hooks-index", mode);
  await page.getByTestId("dock-launcher-ball").click();
  await page.getByTestId("dock-launcher-open-trace").click();
  const dock = page.locator('[data-testid="dock"][data-open="true"]');
  await dock.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  return page.locator('[data-dock-panel*="/trace/"] [data-scroll-box]');
}

test("the pane cuts no corner off the scrollbar of a dock's panel", async ({ page }) => {
  await expectWholeThumb(page, await openPanel(page, "light"));
});

test("a dock's panel that scrolls both ways has two like bars and a clear corner", async ({
  page,
}) => {
  const scroller = await openPanel(page, "dark");
  await expect
    .poll(() => scroller.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBeGreaterThan(4);
  await scroller.evaluate((el, colour) => {
    const wide = document.createElement("div");
    wide.style.cssText = `width: ${2 * el.clientWidth}px; height: 1px`;
    el.append(wide);
    document.documentElement.style.setProperty("--ui-scrollbar-thumb", colour);
  }, THUMB);
  const box = await scroller.boundingBox();
  const png = await page.screenshot({ animations: "disabled", scale: "css" });
  const seen = await page.evaluate(
    async ({ data, right, bottom, left, top }) => {
      const image = await createImageBitmap(await (await fetch(data)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height).getContext("2d");
      canvas.drawImage(image, 0, 0);
      const pixel = (x, y) => [...canvas.getImageData(x, y, 1, 1).data.slice(0, 3)];
      const isThumb = (x, y) => {
        const [r, g, b] = pixel(x, y);
        return r > 200 && g < 80 && b > 200;
      };
      /** The most of the thumb on one line across a bar. */
      const thickness = (from, to, at) => {
        let most = 0;
        for (let along = from; along < to; along++) {
          let painted = 0;
          for (let across = 1; across <= 11; across++) if (isThumb(...at(along, across))) painted++;
          most = Math.max(most, painted);
        }
        return most;
      };
      return {
        upright: thickness(top, bottom - 12, (y, across) => [right - across, y]),
        sideways: thickness(left, right - 12, (x, across) => [x, bottom - across]),
        corner: pixel(right - 9, bottom - 9),
        beside: pixel(right - 14, bottom - 14),
      };
    },
    {
      data: "data:image/png;base64," + png.toString("base64"),
      left: Math.ceil(box.x),
      top: Math.ceil(box.y),
      right: Math.round(box.x + box.width),
      bottom: Math.round(box.y + box.height),
    },
  );
  expect(seen.upright, "the upright thumb is drawn").toBeGreaterThan(3);
  expect(seen.sideways, "as thick as the upright one").toBe(seen.upright);
  expect(seen.corner, "the square where they meet").toEqual(seen.beside);
});

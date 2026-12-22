/**
 * The desktop window's content pane, looked at where only a browser can: the framed app
 * (`app.html`) as the desktop shell's main window (`window=win32`, a stand-in for the shell's
 * window bridge), with scrollbars drawn (headless Chromium hides them unless told otherwise).
 *
 * - Given the plugins page, whose scroller fills the pane, in each theme, at its top and at its
 *   end, the scrollbar's thumb is painted whole: squaring the pane's corners adds no pixel to it.
 * - Given a dock beside a conversation, whose panel ends in the pane's lower corner, the same.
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
async function openWindow(page, theme, route) {
  const params = new URLSearchParams({
    route,
    theme,
    mode: "light",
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
    const rows = await thumbRows(page);
    await pane.evaluate((el) => el.style.setProperty("border-radius", "0", "important"));
    const uncut = await thumbRows(page);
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

test("the pane cuts no corner off the scrollbar of a dock's panel", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await openWindow(page, "modern", "/chat/s-hooks-index");
  await page.getByTestId("dock-launcher-ball").click();
  await page.getByTestId("dock-launcher-open-trace").click();
  await expectWholeThumb(page, page.locator('[data-dock-panel*="/trace/"] [data-scroll-box]'));
});

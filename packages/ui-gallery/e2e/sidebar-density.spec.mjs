/**
 * The app sidebar's list, measured in the real app:
 *
 * - Conversations and the nav's rows stand on one compact pitch: 7 spacing units from one row's
 *   top to the next (a 6.5-unit row and a 0.5-unit gap), 28px at the stock unit and about 31px
 *   under the default pack, as dense as the owner's reference sidebar. A row that drifts back to
 *   the kit's default 32px row (40px under modern) fails here.
 * - The current row's fill stands apart from a hovered row's in every built-in pack, light and
 *   dark, measured on the colours the browser paints (each fill composited over the sidebar's own).
 *   In light the row is only a little darker than the light grey it lies on: 1.10:1 in luminance
 *   from a hovered one, in dark 1.13:1 and more. Two alike have 1:1.
 */
import { expect, test } from "@playwright/test";

/** One spacing unit of the page in px (the pack sets `--spacing`). */
const unitPx = (page) =>
  page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.height = "calc(var(--spacing) * 100)";
    document.body.append(probe);
    const px = probe.getBoundingClientRect().height / 100;
    probe.remove();
    return px;
  });

/** The tops of the given elements, in document order. */
const tops = (locator) =>
  locator.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));

async function openApp(page, query = "") {
  await page.goto(`/app.html?route=/chat/s-hooks-index&lang=en${query}`);
  await page.locator("html[data-gallery-ready]").waitFor();
  await page.locator('[data-testid="session-row"]').first().waitFor();
}

test("conversations and nav rows stand on one compact pitch", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openApp(page);
  const unit = await unitPx(page);
  const pitch = 7 * unit;
  // The first folder's rows, one after another.
  const all = await tops(page.locator('[data-testid="session-row"]'));
  expect(all.length).toBeGreaterThan(3);
  for (let i = 1; i < 4; i++) expect(all[i] - all[i - 1]).toBeCloseTo(pitch, 0);
  const nav = await tops(
    page.locator('nav[aria-label="Main navigation"] [data-sidebar="menu-button"]'),
  );
  expect(nav.length).toBeGreaterThanOrEqual(3);
  for (let i = 1; i < nav.length; i++) expect(nav[i] - nav[i - 1]).toBeCloseTo(pitch, 0);
});

for (const theme of ["modern", "github", "geek", "doodle"]) {
  for (const mode of ["light", "dark"]) {
    test(`the current row stands apart from a hovered one (${theme}, ${mode})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await openApp(page, `&theme=${theme}&mode=${mode}`);
      const hovered = page.locator('[data-testid="session-row"]:not([data-active])').first();
      await hovered.hover();
      // The hover fill fades in on the state timing.
      await page.waitForTimeout(400);
      const ratio = await page.evaluate(() => {
        const cv = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
        const rgba = (c) => {
          cv.clearRect(0, 0, 1, 1);
          cv.fillStyle = "#000";
          cv.fillStyle = c;
          cv.fillRect(0, 0, 1, 1);
          const [r, g, b, a] = cv.getImageData(0, 0, 1, 1).data;
          return [r, g, b, a / 255];
        };
        const over = (top, bottom) =>
          top.slice(0, 3).map((v, i) => v * top[3] + bottom[i] * (1 - top[3]));
        const painted = (el) => {
          const stack = [];
          for (let e = el; e; e = e.parentElement) {
            const c = rgba(getComputedStyle(e).backgroundColor);
            if (c[3] > 0) stack.push(c);
            if (c[3] >= 1) break;
          }
          let out = [255, 255, 255];
          for (let i = stack.length - 1; i >= 0; i--) out = over(stack[i], out);
          return out;
        };
        const lum = ([r, g, b]) => {
          const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        const current = painted(document.querySelector('[data-testid="session-row"][data-active]'));
        const hover = painted(
          document.querySelector('[data-testid="session-row"]:not([data-active]):hover'),
        );
        const [hi, lo] = [lum(current), lum(hover)].sort((a, b) => b - a);
        return (hi + 0.05) / (lo + 0.05);
      });
      expect(ratio).toBeGreaterThanOrEqual(1.08);
    });
  }
}

/**
 * What drags the desktop window, and what does not.
 *
 * - Given the desktop window on Windows, Linux or macOS, on every page of the shell, with the
 *   sidebar open and folded, then no control in sight has its middle in a drag region: Electron
 *   hands a press there to the window's frame, and the control never hears of it.
 * - And the row's empty part does drag the window.
 */
import { test, expect } from "@playwright/test";
import { eachShellPage, foldSidebar, shellPages, standInBridge } from "./shell-pages.mjs";

test.use({ viewport: { width: 1280, height: 800 } });

/** The controls whose middle Electron would give to the window, folding the regions as it does. */
function dragged() {
  // A trail's last word is a link that can't be pressed: it names the page it stands on.
  const CONTROLS =
    'button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="link"]:not([aria-disabled="true"]), [role="switch"], [role="separator"][tabindex], [tabindex="0"]';
  const seen = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  // In document order, a later region over an earlier one, whatever paints on top.
  const regions = [];
  for (const el of document.querySelectorAll("*")) {
    const region = getComputedStyle(el).getPropertyValue("-webkit-app-region");
    if (region === "none" || region === "" || !seen(el)) continue;
    regions.push({ region, box: el.getBoundingClientRect() });
  }
  const regionAt = (x, y) =>
    regions.findLast(({ box }) => x >= box.left && x < box.right && y >= box.top && y < box.bottom)
      ?.region ?? "none";
  const controls = [...document.querySelectorAll(CONTROLS)].filter(seen).flatMap((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2];
    if (width < 4 || height < 4 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return [];
    return [{ name: el.getAttribute("aria-label") ?? el.textContent.trim(), at: regionAt(x, y) }];
  });
  return {
    count: controls.length,
    dragged: controls.filter(({ at }) => at === "drag").map(({ name }) => name),
    drags: regions.some(({ region }) => region === "drag"),
  };
}

for (const platform of ["win32", "linux", "darwin"])
  test(`no control lies in a drag region: ${platform}`, async ({ page }) => {
    test.setTimeout(600_000);
    const pages = await shellPages(page, `drag_${platform}`, "password123");
    await eachShellPage(page, pages, `(${standInBridge})("${platform}")`, async (tab, entry) => {
      for (const folded of [false, true]) {
        await foldSidebar(tab, folded);
        const found = await tab.evaluate(dragged);
        const where = `${entry.name}, ${folded ? "folded" : "open"}`;
        // The bar alone has more than this, the sidebar hidden.
        expect.soft(found.count, where).toBeGreaterThan(3);
        expect.soft(found.drags, `${where}: the row drags the window`).toBe(true);
        expect.soft(found.dragged, where).toEqual([]);
        if (platform !== "darwin")
          await expect(tab.locator('[data-slot="title-bar-controls"] button')).toHaveCount(3);
      }
    });
  });

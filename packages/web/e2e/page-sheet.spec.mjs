/**
 * What the kit's sheet gives an app's page (packages/kit/src/workbench/page.css) beside what the
 * app has for itself, where the two come from different sheets.
 *
 * - In every theme a bold word is drawn in a page as in the app. Frost's face ends at Medium, and
 *   the browser would print a heavier word twice, which smears Han strokes.
 * - A page that scrolls has the app's thin scroll bar, not the browser's wide one.
 * - What is fixed to the window is printed on every sheet, over the text. So a toast, a hint or an
 *   open menu isn't on paper, and an open dialog is there alone, whole and without its veil.
 */
import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { BUILTIN_PACKS } from "../../ui/src/themes/index.ts";

const DIST = new URL("../dist/", import.meta.url);
const read = (file) => readFileSync(new URL(file, DIST), "utf8");
const PAGE = read("workbench-runtime/penguin-kit.css");
const APP = [
  ...read("index.html").matchAll(/<link rel="stylesheet" crossorigin href="\/(assets\/[^"]+)">/g),
]
  .map(([, file]) => read(file))
  .join("\n");

/** How the sheet draws the bold of a page's title, a plain bold word and the root. */
async function bold(page, sheet, { id, base }, dark) {
  const root = [
    `class="style-penguin${dark ? " dark" : ""}"`,
    `data-theme="${id}"`,
    base === "modern" ? 'data-theme-base="modern"' : "",
  ].join(" ");
  await page.setContent(
    `<!doctype html><html ${root}><body><h1 data-slot="page-header-title" class="pk-page-header-title">订单</h1><p><strong>到期</strong></p></body></html>`,
  );
  await page.addStyleTag({ content: sheet });
  return page.evaluate(() =>
    ["html", "h1", "strong"].map((name) => {
      const style = getComputedStyle(document.querySelector(name));
      return `${name}: ${style.fontSynthesisWeight}, ${style.fontWeight}`;
    }),
  );
}

for (const theme of BUILTIN_PACKS)
  test(`${theme.id}: a bold word in a page is drawn as in the app`, async ({ page }) => {
    for (const dark of [false, true]) {
      const inPage = await bold(page, PAGE, theme, dark);
      expect(inPage).toEqual(await bold(page, APP, theme, dark));
      if (theme.base === "modern") expect(inPage[0]).toBe("html: none, 400");
    }
  });

const BARS = ["--ui-scrollbar-w", "--ui-scrollbar-thumb", "--ui-scrollbar-track"];
const bar = (page) =>
  page.evaluate(() => {
    const { scrollbarWidth, scrollbarColor } = getComputedStyle(document.body);
    return `${scrollbarWidth}, ${scrollbarColor}`;
  });

test("a page's scroll bar is the app's, and the browser's outside the app", async ({ page }) => {
  await bold(page, APP, BUILTIN_PACKS[0], false);
  const inApp = await bar(page);
  // What the app stamps on a page's root (packages/web/src/lib/workbench-theme.ts).
  const stamped = await page.evaluate(
    (names) =>
      names.map((name) => [
        name,
        getComputedStyle(document.documentElement).getPropertyValue(name),
      ]),
    BARS,
  );
  await bold(page, PAGE, BUILTIN_PACKS[0], false);
  expect(await bar(page)).toBe("auto, auto");
  await page.evaluate((vars) => {
    for (const [name, value] of vars) document.documentElement.style.setProperty(name, value);
  }, stamped);
  expect(inApp).toContain("thin");
  expect(await bar(page)).toBe(inApp);
});

const FLOATING = `
  <main data-is="page">Orders
    <div data-slot="scroll-area-scrollbar" data-is="bar">bar</div>
    <div data-slot="card" data-is="chart-card"><div data-slot="chart">chart</div></div>
  </main>
  <div><div data-slot="toast-viewport" class="fixed right-4 bottom-4" data-is="toast">Saved</div></div>
  <div><div data-slot="tooltip-content" data-is="hint">Hint</div></div>
  <div><div data-slot="dropdown-menu-content" data-open data-is="menu">Menu</div></div>`;
const DIALOG = `
  <div data-is="dialog-layer">
    <div data-slot="dialog-overlay" class="pk-dialog-overlay fixed inset-0" data-is="veil"></div>
    <div data-slot="dialog-content" data-open data-is="dialog"
      class="pk-dialog-content fixed top-1/2 left-1/2 z-50 flex w-full flex-col -translate-x-1/2 -translate-y-1/2">New order</div>
  </div>`;

async function draw(page, body) {
  await page.setViewportSize({ width: 900, height: 700 });
  await page.setContent(
    `<!doctype html><html class="style-penguin" data-theme="modern" data-theme-base="modern"><body>${body}</body></html>`,
  );
  await page.addStyleTag({ content: PAGE });
}

const shown = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[data-is]")]
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => element.dataset.is),
  );

test("what floats over a page is not on paper", async ({ page }) => {
  await draw(page, FLOATING);
  expect(await shown(page)).toEqual(["page", "bar", "chart-card", "toast", "hint", "menu"]);
  await page.emulateMedia({ media: "print" });
  expect(await shown(page)).toEqual(["page", "chart-card"]);
  await expect(page.locator("[data-is=chart-card]")).toHaveCSS("break-inside", "avoid");
});

test("an open dialog is on paper alone, whole", async ({ page }) => {
  await draw(page, FLOATING + DIALOG);
  expect(await shown(page)).toContain("page");
  await page.emulateMedia({ media: "print" });
  expect(await shown(page)).toEqual(["dialog-layer", "dialog"]);
  const dialog = page.locator("[data-is=dialog]");
  await expect(dialog).toHaveCSS("position", "static");
  expect(await dialog.boundingBox()).toMatchObject({ x: 0, y: 0, width: 900 });
});

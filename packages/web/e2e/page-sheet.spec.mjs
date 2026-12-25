/**
 * What the kit's sheet gives an app's page (packages/kit/src/workbench/page.css) beside what the
 * app has for itself, where the two come from different sheets.
 *
 * - In every theme a bold word is drawn in a page as in the app. Frost's face ends at Medium, and
 *   the browser would print a heavier word twice, which smears Han strokes.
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

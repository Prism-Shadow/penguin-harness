/**
 * Rules that cost every element on every change (styles.css and the sheets it imports).
 *
 * - A highlight or a view transition pseudo-element is named together with the element that has
 *   it. Written bare it means `*`: the browser computes the four find highlights again with every
 *   element it styles, whether or not a search is open, and tries every snapshot rule on it.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SHEETS = [
  "../src/styles.css",
  "../src/window-chrome.css",
  "../src/window-row.css",
  "../../kit/src/themes/theme.css",
  "../../ui/src/components/content/find/find.css",
  "../../kit/src/styles/base.css",
  "../../kit/src/styles/style-penguin.css",
  "../../kit/src/styles/theme-pack.css",
  "../../kit/src/styles/tokens.css",
];

describe("pseudo-elements that belong to one element", () => {
  it.each(SHEETS)("%s names the element", (sheet) => {
    const css = readFileSync(fileURLToPath(new URL(sheet, import.meta.url)), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      "",
    );
    const bare = css.match(/(?<=^|[\s,{}])::(?:highlight|view-transition)[^,{]*/g) ?? [];
    expect(bare).toEqual([]);
  });
});

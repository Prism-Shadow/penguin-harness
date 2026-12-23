/**
 * The colours of the storage bar's parts (src/web/storage-format.ts).
 *
 * - Given the parts, each has a hue of its own from the kit's palette for kinds, and the rest is
 *   the neutral ink.
 * - Given empty parts, which take no room, green meets none of the hues it is hard to tell from
 *   (DESIGN.md Color) before three parts in a row are empty.
 */
import { expect, it } from "vitest";
import { STORAGE_CATEGORIES, categoryColor } from "../../src/web/storage-format";

const kindOf = (color: string) => Number(/^var\(--kind-(\d)\)$/.exec(color)?.[1]);

it("gives each part a hue of its own, and the rest the neutral ink", () => {
  const kinds = STORAGE_CATEGORIES.filter((c) => c !== "other").map((c) =>
    kindOf(categoryColor(c)),
  );
  expect([...kinds].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(categoryColor("other")).toBe("var(--muted-foreground)");
});

it("puts green after the three hues that stand apart from it", () => {
  const kinds = STORAGE_CATEGORIES.map((c) => kindOf(categoryColor(c)));
  const green = kinds.indexOf(7);
  expect(new Set(kinds.slice(green - 3, green))).toEqual(new Set([1, 4, 6]));
  expect(STORAGE_CATEGORIES.slice(green + 1)).toEqual(["other"]);
});

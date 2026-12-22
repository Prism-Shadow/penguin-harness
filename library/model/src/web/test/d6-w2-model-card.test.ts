/**
 * Round d6 model card pin (W2): a masked key is atomic. Its item never shrinks into a second
 * ellipsis ('sk-3f…9…'); the line wraps to a hidden second row, so the key drops whole when the
 * speed readings need its room. A text status ("not configured") stays the end-cut last item.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const page = readFileSync(
  fileURLToPath(new URL("../models/models-page.tsx", import.meta.url)),
  "utf8",
);

describe("model card key", () => {
  it("knows when the key is a mask", () => {
    expect(page).toContain("const keyMasked = rowKey(row, group).masked !== undefined;");
  });
  it("wraps a masked key to a hidden row instead of cutting it", () => {
    expect(page).toContain(
      'className={keyMasked ? "h-lh min-w-0 flex-1 flex-wrap" : "min-w-0 flex-1"}',
    );
    expect(page).toContain(
      '<MetaLineItem data-fact="key" className={keyMasked ? "last:shrink-0" : undefined}>',
    );
  });
  it("keeps the speed readings in their own slot after the line", () => {
    expect(page).toMatch(/<\/MetaLine>\s*\{speedReadings\}/);
  });
});

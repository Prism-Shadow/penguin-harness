/**
 * Round d5 (W2-07): a review row's title wraps beside its marks (Archived badge, running
 * spinner) on the first line instead of pushing them to a line of their own; the title is
 * still never cut.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const list = readFileSync(
  fileURLToPath(new URL("../../src/web/storage-review-list.tsx", import.meta.url)),
  "utf8",
);

describe("storage review row title", () => {
  it("keeps the marks on the title's first line", () => {
    expect(list).toContain('"w-full min-w-0 flex-nowrap items-baseline"');
    expect(list).toContain('"w-full min-w-0 flex-nowrap items-baseline text-muted-foreground"');
    expect(list).not.toMatch(/min-w-0 flex-wrap/);
  });
  it("still wraps the title rather than cutting it", () => {
    expect(list).toContain('<span className="min-w-0 wrap-anywhere">{item.title}</span>');
  });
});

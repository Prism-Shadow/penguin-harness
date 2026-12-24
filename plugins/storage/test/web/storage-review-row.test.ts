/**
 * Round d5 (W2-07): a review row's title wraps beside its marks (Archived badge, running
 * spinner) on the first line instead of pushing them to a line of their own; the title is
 * still never cut, except in the narrowest card, where the marks stand under it and it takes two
 * lines at most.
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
    expect(list).not.toMatch(/min-w-0 flex-wrap items-baseline/);
  });
  it("puts the marks under the title where a card is too narrow for both", () => {
    expect(list).toContain('<span className="contents @max-xs:hidden">{item.trail}</span>');
    expect(list).toContain("@max-xs:inline-flex");
  });
  it("still wraps the title rather than cutting it", () => {
    expect(list).toContain(
      '<span className="min-w-0 wrap-anywhere @max-xs:line-clamp-2">{item.title}</span>',
    );
  });
});

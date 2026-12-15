/**
 * Round d5 (W2-02): the Tools table's tight cell gutters exist only where it is a table (from
 * 44rem); below 44rem nothing competes with the stacked row's `*:p-0`, so the name and delete
 * sit flush with the fields under them. d4 W3-02's 44rem stacking step is kept.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const page = readFileSync(
  fileURLToPath(new URL("../agents/agent-settings-page.tsx", import.meta.url)),
  "utf8",
);

describe("Tools table gutters", () => {
  it("scopes the tight gutters to the wide table", () => {
    expect(page).toContain(
      '"@min-[44rem]/tools:*:px-1 @min-[44rem]/tools:*:first:ps-2 @min-[44rem]/tools:*:last:pe-2"',
    );
    expect(page).not.toContain('"*:px-1 *:first:ps-2 *:last:pe-2"');
  });
  it("keeps the stacked rows at 44rem with no cell padding", () => {
    expect(page).toContain("@max-[44rem]/tools:*:p-0");
    expect(page).not.toContain("40rem]/tools");
  });
});

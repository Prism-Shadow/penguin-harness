/**
 * Round d5 (W2-03): Settings › Users keeps a fixed Delete slot on every desktop row, empty on
 * rows that cannot be deleted, so Reset password sits at one x (as Project members' w-18 slot).
 * d4 W3-01's actions cell (no pull-out, sm:pe-0) is kept.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const page = readFileSync(
  fileURLToPath(new URL("../admin-users-page.tsx", import.meta.url)),
  "utf8",
);

describe("Users actions slots", () => {
  it("wraps Delete in a fixed end slot", () => {
    expect(page).toMatch(/<span className="flex w-16 justify-end">\s*\{!u\.isAdmin && \(/);
  });
  it("keeps the actions cell without the old pull-out", () => {
    expect(page).not.toContain("-me-[calc(");
  });
});

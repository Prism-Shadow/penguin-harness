/**
 * Round d6 Finance pins (W2), each with the earlier state it must keep:
 *
 * - The budget button's pull equals its end padding (the cell's p-2), so its box ends at the
 *   cell's edge and the table never overflows into its end fade; the pencil stays at the cell's
 *   content edge and the header still ends one pencil and one gap before it. It is not capped at
 *   the cell's content width, which squeezed the pencil past that edge in a narrow auto column.
 * - On a phone the budget column is w-28, enough for 'Unbounded' and the pencil, so the identity
 *   column has room for 'Docs Expert' beside its CEO badge.
 * - d5 W2-05: the phone fold's figure track stays its own width.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const finance = readFileSync(
  fileURLToPath(new URL("../company/finance-page.tsx", import.meta.url)),
  "utf8",
);

describe("finance budget column", () => {
  it("pulls the button out by exactly its end padding", () => {
    expect(finance).toContain(
      'const BUDGET_BUTTON = "-me-2 max-w-none gap-1.5 ps-2.5 pe-2 tabular-nums [&_svg]:size-3.5";',
    );
    expect(finance).toContain('const BUDGET_HEAD = "me-5";');
  });
  it("gives the phone budget column only what its button needs", () => {
    expect(finance).toContain('<TableHead className="text-end @max-xl/main:w-28">');
    expect(finance).toContain('<Table className="@max-xl/main:table-fixed">');
  });
  it("keeps the phone figure track its own width (d5 W2-05)", () => {
    expect(finance).toContain("@max-xl/main:grid-cols-[minmax(0,1fr)_auto_--spacing(3.5)]");
  });
});

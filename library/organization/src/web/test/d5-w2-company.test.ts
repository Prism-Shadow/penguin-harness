/**
 * Round d5 company pins (W2), each with the earlier state it must keep:
 *
 * - Org chart card footer: the kit draws a footer line's items one rule to the start of where
 *   they lay out, so the line's box is that much wider (and does not shrink) and the drawn line
 *   ends at the footer's end; the status word stays the one item that gives way (d4 K2-01).
 * - Finance › By employee reads the same live states as the chart and the overview
 *   (liveEmployeeStates), not the chart's raw snapshot.
 * - Finance spend bars have no floor, so an indented phone row's bar stays in its track, and
 *   the phone fold's figure track is its own width, so the bar ends one gap before it; the
 *   desktop column keeps its 8ch figure track.
 * - Overview alerts: the warning tone marks the icon; the word keeps the muted ink.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("org chart card footer line", () => {
  const card = source("../company/chart-card.tsx");
  it("lays out the width the kit's footer shift draws to the start", () => {
    expect(card).toContain(
      '<MetaLine className="w-[calc(100%+--spacing(4)+1px)] shrink-0 flex-nowrap text-xs">',
    );
  });
  it("keeps the status word as the item that gives way and the figures whole", () => {
    expect(card).toContain("min-w-0 shrink [&_[data-slot=status-label]]:truncate");
    expect(card).toContain('"shrink-0 tabular-nums last:shrink-0"');
    // d4 W3: the footer settles on the bottom padding.
    expect(card).toContain('className="absolute inset-0 gap-x-3 gap-y-1 px-3 py-2.5"');
  });
});

describe("finance employee states", () => {
  const finance = source("../company/finance-page.tsx");
  it("joins the live session statuses as the chart does", () => {
    expect(finance).toContain("liveEmployeeStates(");
    expect(finance).toContain("company.orgSessions.get(orgKey(projectId, orgId))");
    expect(finance).toContain("setChartEmployees(res.employees)");
    expect(finance).not.toContain("e.state]");
  });
  it("lets a spend bar shrink to its track", () => {
    expect(finance).toContain('className="w-full min-w-0" />');
    expect(finance).not.toContain("min-w-16");
    expect(finance).toContain("grid-cols-[minmax(0,1fr)_minmax(8ch,auto)_--spacing(3.5)]");
    expect(finance).toContain("@max-xl/main:grid-cols-[minmax(0,1fr)_auto_--spacing(3.5)]");
  });
});

describe("overview alert reason", () => {
  const overview = source("../company/overview-page.tsx");
  it("marks the word with a warning Status, not a warning text colour", () => {
    expect(overview).toContain('<Status status="warning" className="flex text-xs">');
    expect(overview).not.toContain('<MetaLineItem className="text-warning">');
  });
});

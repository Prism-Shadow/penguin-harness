import { describe, expect, it } from "vitest";
import { marketGroups, offersLast, stableGroups, type MarketGroupFacts } from "../market-groups";

const row = (key: string, facts: Partial<MarketGroupFacts> = {}) => ({
  key,
  installed: false,
  updatable: false,
  selected: false,
  troubled: false,
  elsewhere: false,
  ...facts,
});
const groups = (rows: ReturnType<typeof row>[], featured = true) =>
  Object.fromEntries(marketGroups(rows, { featured }));

describe("the market's groups", () => {
  it("tells what waits, what is offered and what is here apart", () => {
    expect(
      groups([
        row("old", { installed: true, updatable: true }),
        row("pick", { selected: true }),
        row("other"),
        row("here", { installed: true, selected: true }),
      ]),
    ).toEqual({ old: "updates", pick: "featured", other: "offers", here: "installed" });
  });

  it("features three at most, never one that cannot run, and none while the reader searches", () => {
    const rows = [
      row("broken", { selected: true, troubled: true }),
      ...["a", "b", "c", "d"].map((key) => row(key, { selected: true })),
    ];
    expect(groups(rows)).toEqual({
      broken: "offers",
      a: "featured",
      b: "featured",
      c: "featured",
      d: "offers",
    });
    expect(new Set(Object.values(groups(rows, false)))).toEqual(new Set(["offers"]));
  });

  it("keeps one group of offers when the picks are all there is", () => {
    expect(groups([row("a", { selected: true }), row("b", { selected: true })])).toEqual({
      a: "offers",
      b: "offers",
    });
  });

  it("keeps a plugin where it was shown once it is installed, and puts a late offer at the end", () => {
    const shown = marketGroups([row("a", { selected: true }), row("b"), row("c")], {
      featured: true,
    });
    const next = marketGroups(
      [
        row("a", { selected: true, installed: true }),
        row("b", { installed: true }),
        row("c"),
        row("late", { selected: true }),
      ],
      { featured: true },
    );
    expect(Object.fromEntries(stableGroups(shown, next))).toEqual({
      a: "featured",
      b: "offers",
      c: "offers",
      late: "later",
    });
    expect(stableGroups(null, next).get("a")).toBe("installed");
  });

  it("keeps what another system needs out of the offers and the picks, unless it is installed", () => {
    expect(
      groups([
        row("away", { elsewhere: true, selected: true }),
        row("kept", { elsewhere: true, installed: true }),
        row("pick", { selected: true }),
        row("other"),
      ]),
    ).toEqual({ away: "elsewhere", kept: "installed", pick: "featured", other: "offers" });
  });

  it("puts what cannot run here at the end of the offers, and moves nothing else", () => {
    expect(offersLast(["windows", "b", "linux", "a"], (key) => key.length > 1)).toEqual([
      "b",
      "a",
      "windows",
      "linux",
    ]);
  });
});

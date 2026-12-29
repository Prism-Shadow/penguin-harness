import { describe, expect, it } from "vitest";
import { marketGroups, stableGroups, type MarketGroupFacts } from "../market-groups";

const row = (key: string, facts: Partial<MarketGroupFacts> = {}) => ({
  key,
  installed: false,
  updatable: false,
  selected: false,
  troubled: false,
  elsewhere: false,
  ...facts,
});
const groups = (rows: ReturnType<typeof row>[]) =>
  Object.fromEntries(marketGroups(rows, { featured: true }));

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
});

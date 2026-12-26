/**
 * How the palette's list goes from one view to the next (lib/palette/palette-drawn.ts):
 *
 * - the frame that works out a view writes none of it: the last view's rows stand;
 * - each later frame writes no more than its share, less of rows with a drawing of their own;
 * - rows past the new end leave in a frame of their own, rows under the new ones go out of sight
 *   at once, their elements kept;
 * - rows of another place never stay;
 * - what is scrolled to is drawn whole, in the elements that stand.
 */
import { describe, expect, it } from "vitest";
import {
  ASIDE,
  firstDrawn,
  followed,
  further,
  isUnfinished,
  placedAt,
  scrolledTo,
  type Drawn,
} from "../src/lib/palette/palette-drawn";
import { heightOf, layOut, type PaletteEntry } from "../src/lib/palette/palette-view";

const ROOM = 26;
const row = (id: string, icon: unknown): PaletteEntry => ({
  kind: "row",
  section: "s",
  item: { id, title: id, icon: icon as never, run: () => undefined },
});
/** `n` rows of one group, with the group's mark or each with a drawing of its own. */
const rows = (group: string, n: number, own = false): PaletteEntry[] =>
  Array.from({ length: n }, (_, i) => row(`${group}${i}`, own ? `${group}${i}` : group));
const view = (key: string, entries: PaletteEntry[]) => layOut(key, key, entries);

const names = (drawn: Drawn) =>
  [...placedAt(drawn).values()].map((p) => (p.entry.kind === "row" ? p.entry.item.id : "-"));
/** Every frame of a view, to its last. */
function frames(drawn: Drawn): Drawn[] {
  const out = [drawn];
  while (isUnfinished(out.at(-1)!) && out.length < 100) out.push(further(out.at(-1)!));
  return out;
}
const settled = (drawn: Drawn) => frames(drawn).at(-1)!;
const start = (entries: PaletteEntry[]) => settled(firstDrawn(view("a", entries), "here", ROOM));

describe("a view that takes another's place", () => {
  it("writes nothing in the frame that works it out, then its rows from the top", () => {
    const next = followed(start(rows("a", 5)), view("b", rows("b", 5)), "here", 0, ROOM);
    expect(names(next)).toEqual(["a0", "a1", "a2", "a3", "a4"]);
    expect(names(further(next))).toEqual(["b0", "b1", "a2", "a3", "a4"]);
    expect(names(settled(next))).toEqual(["b0", "b1", "b2", "b3", "b4"]);
  });

  it("writes one row a frame when each has a drawing of its own, three when the mark stays", () => {
    const written = (entries: PaletteEntry[], from = rows("a", 9)) => {
      const all = frames(followed(start(from), view("b", entries), "here", 0, ROOM));
      return Math.max(...all.slice(1).map((d, i) => d.fresh - all[i]!.fresh));
    };
    expect(written(rows("b", 9, true))).toBe(1);
    expect(written(rows("b", 9))).toBe(2);
    expect(written(rows("a", 12).slice(3))).toBe(3);
  });

  it("passes over rows that already say the same", () => {
    const same = view("a", rows("a", 12));
    expect(further(followed(start(rows("a", 9)), same, "here", 0, ROOM)).fresh).toBe(11);
  });

  it("takes away the rows past its end in a frame of their own", () => {
    const all = frames(followed(start(rows("a", 9)), view("b", rows("a", 2)), "here", 0, ROOM));
    expect(all.map((d) => names(d).length)).toEqual([9, 9, 2]);
  });

  it("puts aside at once what it reaches over, and drops what was found in another place", () => {
    const heading: PaletteEntry = { kind: "heading", id: "h", label: "H" };
    const under = view("b", [heading, heading, ...rows("b", 9)]);
    const next = further(followed(start(rows("a", 9)), under, "here", 0, ROOM));
    expect(names(next).slice(3)).toEqual(["a3", "a4", "a5", "a6", "a7", "a8"]);
    const seen = [...placedAt(next).values()].filter((p) => p.top !== ASIDE);
    seen.slice(1).forEach((p, i) => {
      expect(p.top).toBeGreaterThanOrEqual(seen[i]!.top + heightOf(seen[i]!.view, seen[i]!.entry));
    });
    const away = followed(start(rows("a", 9)), view("b", rows("b", 9)), "there", 0, ROOM);
    expect(names(away)).toEqual([]);
  });

  it("starts at the top with what was on screen there", () => {
    const down = scrolledTo(start(rows("a", 50)), 60, ROOM);
    const next = followed(down, view("b", rows("b", 50)), "here", 60, ROOM);
    expect(next.from).toBe(0);
    expect(names(next)).toEqual(names(down));
    const tops = [...placedAt(next).values()].map((p) => p.top);
    // The rows above the edge, which nobody saw, wait out of sight.
    expect(tops.slice(0, 3)).toEqual([ASIDE, ASIDE, ASIDE]);
    expect(tops[3]).toBeLessThan(3);
    // The elements are the ones that stand: the first is still the first.
    expect(next.from - next.base).toBe(down.from - down.base);
  });
});

describe("a list scrolled", () => {
  it("draws what it comes to whole, in the elements that stand", () => {
    const top = start(rows("a", 50));
    const end = scrolledTo(top, 86, ROOM);
    expect(isUnfinished(end)).toBe(false);
    expect(names(end).at(-1)).toBe("a49");
    expect(end.from - end.base).toBe(top.from - top.base);
  });
});

/**
 * How the palette's list goes from one view to the next (lib/palette/palette-drawn.ts): a few rows
 * a frame, so that no frame is long, and none of the last view's left behind.
 */
import { describe, expect, it } from "vitest";
import {
  ASIDE,
  firstDrawn,
  followed,
  further,
  isUnfinished,
  placedAt,
  type Drawn,
} from "../src/lib/palette/palette-drawn";
import { layOut, type PaletteEntry } from "../src/lib/palette/palette-view";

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
  it("writes one row a frame when each has a drawing of its own, three when the mark stays", () => {
    const written = (entries: PaletteEntry[], from = rows("a", 9)) => {
      const all = frames(followed(start(from), view("b", entries), "here", 0, ROOM));
      return Math.max(...all.slice(1).map((d, i) => d.fresh - all[i]!.fresh));
    };
    expect(written(rows("b", 9, true))).toBe(1);
    expect(written(rows("b", 9))).toBe(2);
    expect(written(rows("a", 12).slice(3))).toBe(3);
  });

  it("takes away the rows past its end in a frame of their own", () => {
    const all = frames(followed(start(rows("a", 9)), view("b", rows("a", 2)), "here", 0, ROOM));
    expect(all.map((d) => names(d).length)).toEqual([9, 9, 2]);
  });

  it("never shows a row at its old place and its new one at once", () => {
    const from = [...rows("a", 6), ...rows("b", 1)];
    const all = frames(followed(start(from), view("b", rows("b", 1)), "here", 0, ROOM));
    const seen = all.map(
      (d) =>
        [...placedAt(d).values()].filter(
          (p) => p.top !== ASIDE && p.entry.kind === "row" && p.entry.item.id === "b0",
        ).length,
    );
    expect(seen.length).toBeGreaterThan(1);
    expect(seen).toEqual(seen.map(() => 1));
  });
});

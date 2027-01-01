/** The rows that a tree of the Harness Map shows. */
import { describe, expect, it } from "vitest";
import type { Legend, LegendEntry } from "../../docs/map/src/types";
import { folded } from "../src/lib/map/folded";

const entry = (name: string, size: number, children?: LegendEntry[]): LegendEntry => ({
  id: name,
  name,
  size,
  ...(children && { children }),
});
const tree = (id: Legend["id"], entries: LegendEntry[]): Legend => ({
  id,
  total: entries.reduce((sum, { size }) => sum + size, 0),
  entries,
});

describe("the rows of a tree", () => {
  it("have the smallest entries of each level in a last one, with their sum", () => {
    const inner = [entry("big/a", 895), entry("big/b", 3), entry("big/c", 2)];
    const { entries } = folded(
      tree("files", [entry("big", 900, inner), entry("x", 4), entry("mid", 93), entry("y", 3)]),
    );
    expect(entries.map(({ name, size }) => [name, size])).toEqual([
      ["big", 900],
      ["mid", 93],
      ["", 7],
    ]);
    expect(entries[2]).toMatchObject({ rest: true, children: [{ name: "x" }, { name: "y" }] });
    expect(entries[0]!.children).toMatchObject([{ name: "big/a" }, { rest: true, size: 5 }]);
  });

  it("show an entry that would be alone in such a row", () => {
    const { entries } = folded(tree("cli", [entry("a", 980), entry("b", 20), entry("c", 1)]));
    expect(entries.map(({ name }) => name)).toEqual(["a", "b", "c"]);
  });

  it("show the first of a long level that has only small entries", () => {
    const lines = Array.from({ length: 14 }, (_, at) => entry(`s${at}`, 14 - at));
    const { entries } = folded(tree("skills", [entry("big", 100_000), entry("list", 105, lines)]));
    const list = entries.at(-1)!.children!;
    expect(list.slice(0, 10)).toEqual(lines.slice(0, 10));
    expect(list.slice(10)).toMatchObject([{ rest: true, size: 10, children: lines.slice(10) }]);
  });

  it("show every part that has a title", () => {
    const parts = ["a", "b", "c"].map((name) => ({
      ...entry(name, 1),
      title: { zh: name, en: name },
    }));
    const { entries } = folded(tree("skills", [entry("big", 997), entry("prompt", 3, parts)]));
    expect(entries[1]!.children).toMatchObject([{ name: "a" }, { name: "b" }, { name: "c" }]);
  });

  it("put away only what is empty in the data folder", () => {
    const { entries } = folded(
      tree("data", [entry("a", 5000), entry("b", 1), entry("c", 0), entry("d", 0)]),
    );
    expect(entries.map(({ name }) => name)).toEqual(["a", "b", ""]);
  });
});

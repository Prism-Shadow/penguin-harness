/**
 * The rows a reload keeps (lib/keep-rows.ts): one that says the same as the row held is the held
 * object, wherever it now stands, so nothing that draws it is drawn again; any other is the new one.
 */
import { expect, it } from "vitest";
import { keepRows } from "../src/lib/keep-rows";

type Row = Record<string, unknown> & { id: string };
const FULL: Row = { id: "s", title: "Harbour lights", busy: false, tasks: { runs: 1, asks: [1] } };
const kept = (held: Row, next: Row) => keepRows([held], [next], (row) => row.id)[0] === held;

it("keeps the object of a row that says the same, in the order of the new list", () => {
  const [a, b] = [structuredClone(FULL), { ...structuredClone(FULL), id: "b" }];
  const c = { ...FULL, id: "c" };
  const rows = keepRows([a, b], [structuredClone(b), c, structuredClone(a)], (row) => row.id);
  expect(rows.map((row) => [a, b, c].indexOf(row as typeof a))).toEqual([1, 2, 0]);
});

it.each<[string, Record<string, unknown>]>([
  ["another value", { title: "Harbour" }],
  ["another value further in", { tasks: { runs: 2, asks: [1] } }],
  ["a longer list", { tasks: { runs: 1, asks: [1, 2] } }],
  ["a list for an object", { tasks: [] }],
  ["a field more", { archived: true }],
  ["what JSON cannot say", { tasks: new Map([["runs", 1]]) }],
])("takes the new row for %s, and for its going again", (_, change) => {
  const changed = { ...structuredClone(FULL), ...change };
  expect(kept(FULL, changed)).toBe(false);
  expect(kept(changed, structuredClone(FULL))).toBe(false);
});

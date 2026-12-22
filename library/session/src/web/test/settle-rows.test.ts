/**
 * Where a conversation stands in the sidebar (session-list/settle-rows.ts): rows moved under the
 * pointer as their conversations started, so a click on the fourth row opened another one.
 */
import { describe, expect, it } from "vitest";

import { NOTHING_SETTLED, settleRows, type SettledRows } from "../session-list/settle-rows";

const row = (sessionId: string, minute: number, status: "idle" | "running" = "idle") => ({
  sessionId,
  lastActiveAt: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString(),
  status,
});
const settle = (
  rows: ReturnType<typeof row>[],
  from = NOTHING_SETTLED,
  held = false,
  open = null,
) => settleRows(rows, from, held, open);
/** The rows shown, in their order. */
const order = ({ places, waiting }: SettledRows) => {
  expect([...places.keys()].filter((id) => waiting.has(id))).toEqual([]);
  return [...places].sort(([, a], [, b]) => (a < b ? 1 : -1)).map(([id]) => id);
};

const LIST = [row("a", 30), row("b", 20), row("c", 10)];
const listed = settle(LIST);

describe("settleRows", () => {
  it("orders by last use, and changes nothing while nothing changes", () => {
    expect(order(listed)).toEqual(["a", "b", "c"]);
    expect(settle([...LIST], listed)).toBe(listed);
  });

  it("leaves a conversation in its place while it runs, and lets it rise when it is over", () => {
    const running = settle([row("a", 30), row("b", 20), row("c", 40, "running")], listed);
    expect(order(running)).toEqual(["a", "b", "c"]);
    const over = settle([row("a", 30), row("b", 20), row("c", 45)], running);
    expect(order(over)).toEqual(["c", "a", "b"]);
  });

  it("moves nothing while the reader has a hand on the list, and all of it after", () => {
    const now = [row("a", 30), row("b", 20), row("c", 45)];
    const held = settle(now, listed, true);
    expect(order(held)).toEqual(["a", "b", "c"]);
    expect(held.due).toBe(true);
    expect(settle(now, held, true)).toBe(held);
    const after = settle(now, held);
    expect(order(after)).toEqual(["c", "a", "b"]);
    expect(after.due).toBe(false);
  });

  it("lets a new conversation wait for the hand to go, or it would push every row down", () => {
    const now = [row("new", 50, "running"), ...LIST];
    const held = settle(now, listed, true);
    expect(order(held)).toEqual(["a", "b", "c"]);
    expect([...held.waiting]).toEqual(["new"]);
    expect(order(settle(now, held))).toEqual(["new", "a", "b", "c"]);
  });

  it("shows the one the reader made at once, and the older ones the reader asks for", () => {
    const made = settleRows([row("new", 50, "running"), ...LIST], listed, true, "new");
    expect(order(made)).toEqual(["new", "a", "b", "c"]);
    const more = settle([...LIST, row("d", 5)], listed, true);
    expect(order(more)).toEqual(["a", "b", "c", "d"]);
  });

  it("says which rows are to change place, and keeps saying it until the next change", () => {
    expect([...listed.moving]).toEqual([]);
    const running = settle([row("a", 30), row("b", 20), row("c", 40, "running")], listed);
    expect([...running.moving]).toEqual(["c"]);
    const now = [row("a", 30), row("b", 20), row("c", 45)];
    const over = settle(now, running);
    expect([...over.moving]).toEqual(["c"]);
    expect(settle(now, over)).toBe(over);
    const next = settle([row("a", 30), row("b", 50, "running"), row("c", 45)], over);
    expect([...next.moving]).toEqual(["b"]);
  });

  it("shows a list that comes while the pointer rests on it", () => {
    expect(order(settle(LIST, NOTHING_SETTLED, true))).toEqual(["a", "b", "c"]);
  });

  it("forgets the place of a conversation that left, archived or deleted, at once", () => {
    const gone = settle([row("a", 30), row("c", 10)], listed, true);
    expect(order(gone)).toEqual(["a", "c"]);
    expect(order(settle([row("b", 60), row("a", 30), row("c", 10)], gone))).toEqual([
      "b",
      "a",
      "c",
    ]);
  });
});

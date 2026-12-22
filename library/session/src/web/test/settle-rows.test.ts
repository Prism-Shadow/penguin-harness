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
const settle = (rows: ReturnType<typeof row>[], from = NOTHING_SETTLED, held = false) =>
  settleRows(rows, from, held);
const order = ({ places }: SettledRows) =>
  [...places].sort(([, a], [, b]) => (a < b ? 1 : -1)).map(([id]) => id);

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

  it("puts a running one that no page had loaded at the top, as it does a new one", () => {
    // It had no place on the screen, and this is the only sign that it runs.
    const came = settle([row("old", 40, "running"), ...LIST], listed);
    expect(order(came)).toEqual(["old", "a", "b", "c"]);
  });

  it("moves nothing while the reader has a hand on the list, and all of it after", () => {
    const now = [row("a", 30), row("b", 20), row("c", 45)];
    const held = settle(now, listed, true);
    expect(order(held)).toEqual(["a", "b", "c"]);
    expect(settle(now, held, true)).toBe(held);
    expect(order(settle(now, held))).toEqual(["c", "a", "b"]);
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

  it("forgets the place of one that left: it comes back where its last use puts it", () => {
    const without = settle([row("a", 30), row("c", 10)], listed);
    const back = settle([row("b", 60), row("a", 30), row("c", 10)], without);
    expect(order(back)).toEqual(["b", "a", "c"]);
  });
});

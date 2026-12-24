/** Whose turn it is to read history (web/chat/history-turns.ts): the one in front, then the last left. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryStreamHandlers, HistoryStreamQuery } from "@prismshadow/penguin-web/internal";
import { createHistoryTurns } from "@prismshadow/penguin-library-session/web/chat/history-turns";
import type { HistoryTurns } from "@prismshadow/penguin-library-session/web/chat/history-turns";

const TAIL: HistoryStreamQuery = { kind: "tail", limit: 20 };
const OLDER: HistoryStreamQuery = { kind: "before", cursor: "1:1", limit: 20 };

/** The reads the server has open now, by conversation, in the order they were asked. */
let open: { of: string; query: HistoryStreamQuery; handlers: HistoryStreamHandlers }[] = [];
let ours: { close: () => void }[] = [];
const asked = () => open.map((read) => (read.query === OLDER ? `${read.of} older` : read.of));

function conversation(of: string): HistoryTurns {
  return createHistoryTurns((query, handlers) => {
    const read = { of, query, handlers };
    open.push(read);
    return { close: () => (open = open.filter((other) => other !== read)) };
  });
}
function read(turns: HistoryTurns, query = TAIL): { close: () => void } {
  const conn = turns.open(query, { onError: () => undefined });
  ours.push(conn);
  return conn;
}
/** Opens each and leaves it for the next, as a quick walk down the list does; the last stays. */
function walk(...names: string[]): Record<string, HistoryTurns> {
  const all: Record<string, HistoryTurns> = {};
  names.forEach((name, i) => {
    if (i > 0) all[names[i - 1]!]!.setFront(false);
    all[name] = conversation(name);
    read(all[name]!);
    vi.runAllTimers();
  });
  return all;
}
/** The server has sent the window of the first read it holds. */
function answer(): void {
  open.shift()!.handlers.onDone?.("w");
  vi.runAllTimers();
}

beforeEach(() => {
  vi.useFakeTimers();
  open = [];
  ours = [];
});
afterEach(() => {
  for (const conn of ours) conn.close();
  vi.runAllTimers();
  vi.useRealTimers();
});

describe("whose turn it is to read history", () => {
  it("hands a failure on whole, with the status it came with", () => {
    const failures: unknown[] = [];
    const failure = { code: "conflict", message: "no", status: 409 };
    ours.push(conversation("a").open(TAIL, { onError: (...heard) => failures.push(heard) }));
    open[0]!.handlers.onError(failure);
    expect(failures).toEqual([[failure]]);
  });

  it("reads the one in front alone, then those behind one at a time, the last left first", () => {
    walk("a", "b", "c");
    expect(asked()).toEqual(["c"]);
    answer();
    expect(asked()).toEqual(["b"]);
    answer();
    expect(asked()).toEqual(["a"]);
    answer();
    expect(asked()).toEqual([]);
  });

  it("reads the older window of the one in front before anything behind it", () => {
    const { b } = walk("a", "b");
    open.shift()!.handlers.onDone?.("w");
    read(b!, OLDER);
    vi.runAllTimers();
    expect(asked()).toEqual(["b older"]);
    answer();
    expect(asked()).toEqual(["a"]);
  });

  it("reads what each needs to be shown before the older window of any", () => {
    const { a, b, c } = walk("a", "b", "c");
    c!.setFront(false);
    vi.runAllTimers();
    answer();
    read(c!, OLDER);
    vi.runAllTimers();
    answer();
    expect(asked()).toEqual(["a"]);
    answer();
    expect(asked()).toEqual(["c older"]);
    expect([a!.left, b!.left].every((left) => left !== null)).toBe(true);
  });

  it("reads at once the one that is back on the screen", () => {
    const { a, c } = walk("a", "b", "c");
    c!.setFront(false);
    a!.setFront(true);
    expect(asked()).toContain("a");
    vi.runAllTimers();
    expect(asked()).toEqual(["a"]);
  });

  it("lets a window end that has begun to arrive", () => {
    const { a } = walk("a");
    open[0]!.handlers.onPage?.({} as never);
    a!.setFront(false);
    read(conversation("b"));
    vi.runAllTimers();
    expect(asked()).toEqual(["a", "b"]);
  });

  it("goes on when the one whose turn it is fails or is given up", () => {
    walk("a", "b", "c", "d");
    open.shift()!.handlers.onError({ code: "history_failed", message: "cut off" });
    vi.runAllTimers();
    expect(asked()).toEqual(["c"]);
    ours[2]!.close();
    vi.runAllTimers();
    expect(asked()).toEqual(["b"]);
  });
});

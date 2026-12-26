/**
 * The sidebar is laid out from rows that stay the same while only a mark in one of them changes
 * (lib/still-rows.ts). Laid out from them it is, after every event, what it is from the rows as
 * they are: the same conversations in the same order, cut at the same place.
 *
 * - A request that waits, a task in the background, a run that turns to compacting: the list given
 *   out is the very same one, and nothing moves.
 * - A conversation that starts keeps its place, and rises when its run is over.
 * - One that is loaded but stands below the cut comes into view as it starts.
 * - The same over some thousand events at random, with the pointer on the list and without.
 */
import { describe, expect, it } from "vitest";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  asItWasLast,
  cutAtWatermark,
  isAtWork,
  orderSessionRows,
  sessionBackgroundTasks,
  sessionWork,
  stillRows,
  type LaidOutSession,
} from "@prismshadow/penguin-web/internal";

import { NOTHING_SETTLED, settleRows, type Places } from "../session-list/settle-rows";

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
const chat = (sessionId: string, minute: number, over: Partial<SessionInfo> = {}) =>
  ({
    sessionId,
    lastActiveAt: at(minute),
    status: "idle",
    pendingApprovalCount: 0,
    title: sessionId,
    hasTrace: true,
    ...over,
  }) as SessionInfo;

/** One list as the sidebar lays it out: ids of the rows shown, in their order. */
function layout(cut: number | null) {
  let places: Places = NOTHING_SETTLED;
  return (rows: SessionInfo[], held = false): string[] => {
    places = settleRows(rows, places, held);
    const shown = cutAtWatermark(
      rows,
      cut === null ? null : { lastActiveAt: at(cut), sessionId: "" },
      () => false,
    );
    return orderSessionRows(shown, (s) => s.sessionId, {
      pinned: new Set(),
      sortMode: "recent",
      order: [],
      recencyOf: (s) => places.get(s.sessionId) ?? s.lastActiveAt,
    }).map((s) => s.sessionId);
  };
}

/** Lays out both lists from the same events; `now` gives the rows as they are. */
function both(first: SessionInfo[], cut: number | null = null) {
  const [asIs, asGiven] = [layout(cut), layout(cut)];
  let live = first;
  let still = first;
  const look = (held = false) => {
    const rows = asGiven(still, held);
    expect(rows).toEqual(asIs(live, held));
    return rows;
  };
  look();
  return {
    rows: () => still,
    look,
    change: (sessionId: string, fields: Partial<SessionInfo>, held = false) => {
      live = live.map((s) => (s.sessionId === sessionId ? { ...s, ...fields } : s));
      still = stillRows(still, live);
      return look(held);
    },
    come: (row: SessionInfo) => {
      live = [row, ...live];
      still = stillRows(still, live);
      return look();
    },
  };
}

const LIST = [chat("a", 30), chat("b", 20), chat("c", 10)];

describe("a list laid out from still rows", () => {
  it("is the very same one while only a mark changes, and the order stays", () => {
    const list = both(LIST);
    expect(list.change("c", { status: "running", lastActiveAt: at(40) })).toEqual(["a", "b", "c"]);
    const before = list.rows();
    expect(list.change("c", { pendingApprovalCount: 1 })).toEqual(["a", "b", "c"]);
    list.change("c", { pendingApprovalCount: 0 });
    list.change("b", { backgroundTasks: { processes: 1, subagents: 0 } });
    list.change("b", { backgroundTasks: undefined });
    list.change("c", { status: "compacting" });
    expect(list.rows()).toBe(before);
  });

  it("lets a run that is over rise, though its last mark came with it", () => {
    const list = both(LIST);
    list.change("c", { status: "running", lastActiveAt: at(40) });
    list.change("c", { pendingApprovalCount: 1 });
    expect(
      list.change("c", { status: "idle", lastActiveAt: at(45), pendingApprovalCount: 0 }),
    ).toEqual(["c", "a", "b"]);
  });

  it("lets it rise also where the state came without its time, which came before", () => {
    const list = both(LIST);
    list.change("c", { status: "running" });
    list.change("c", { lastActiveAt: at(45) });
    expect(list.change("c", { status: "idle" })).toEqual(["c", "a", "b"]);
  });

  it("shows a conversation from below the cut as it starts", () => {
    const list = both([...LIST, chat("hidden", 1)], 5);
    expect(list.look()).toEqual(["a", "b", "c"]);
    expect(list.change("hidden", { pendingApprovalCount: 1 })).toEqual(["a", "b", "c"]);
    expect(list.change("hidden", { status: "running", lastActiveAt: at(50) })).toContain("hidden");
  });

  it("is drawn for a new title and a new conversation", () => {
    const list = both(LIST);
    const before = list.rows();
    list.change("a", { title: "A name" });
    expect(list.rows()).not.toBe(before);
    expect(list.rows()[1]).toBe(before[1]);
    expect(list.come(chat("new", 60))).toEqual(["new", "a", "b", "c"]);
  });

  it("stays what it is from the rows as they are, whatever happens", () => {
    // A fixed row of numbers: a failure is the same one the next time.
    let seed = 7;
    const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const ids = Array.from({ length: 12 }, (_, i) => `s${i}`);
    const list = both(
      ids.map((id, i) => chat(id, i * 3)),
      15,
    );
    let minute = 100;
    for (let n = 0; n < 4000; n += 1) {
      const id = ids[pick(ids.length)]!;
      const held = pick(4) === 0;
      const status = (["idle", "running", "compacting"] as const)[pick(3)]!;
      const what = pick(5);
      if (what === 0) list.change(id, { pendingApprovalCount: pick(3) }, held);
      else if (what === 1) list.change(id, { status }, held);
      else if (what === 2) list.change(id, { status, lastActiveAt: at((minute += 1)) }, held);
      else if (what === 3) list.change(id, { lastActiveAt: at((minute += 1)) }, held);
      else list.change(id, { backgroundTasks: { processes: pick(3), subagents: 0 } }, held);
    }
  });

  it("knows a conversation as it was last from every row it was laid out with", () => {
    const atHand = chat("a", 1, { status: "running", pendingApprovalCount: 1 });
    const answered = { ...atHand, pendingApprovalCount: 0 };
    const over = { ...answered, status: "idle" as const };
    let rows = [atHand];
    // The list under the pointer goes on with the row it had when the pointer came.
    for (const now of [answered, over, { ...over, title: "named" }]) {
      rows = stillRows(rows, [now]);
      expect(asItWasLast(atHand)).toBe(now);
    }
    expect(stillRows(rows, [])).toEqual([]);
    expect(asItWasLast(atHand)).toMatchObject({ status: "idle", title: "named" });
    expect(asItWasLast(chat("b", 2)).sessionId).toBe("b");
  });

  it("has no marks to read, which are old in it: the compiler refuses who asks for one", () => {
    const [laidOut] = stillRows([], [chat("a", 1)]) as LaidOutSession[];
    // @ts-expect-error what goes on in a conversation is its own row's to say
    void (() => sessionWork(laidOut!));
    // @ts-expect-error the same for its tasks in the background
    void (() => sessionBackgroundTasks(laidOut!));
    // @ts-expect-error and for its state
    void (() => laidOut!.status);
    expect(isAtWork(laidOut!)).toBe(false);
  });
});

/**
 * Turn leases on their own (lease.ts): when a lease starts, what it covers and pins, and every way
 * it ends — the turn ending, idleness, the tab going — with the user's control holding it open.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { BuiltinBrowserLease } from "@prismshadow/penguin-server/api";
import { TurnLeases } from "../../src/server/lease.js";

interface Change {
  sessionId: string;
  lease: BuiltinBrowserLease | null;
  before: readonly number[];
}

const made: TurnLeases[] = [];
afterEach(() => {
  for (const leases of made.splice(0)) leases.dispose();
});

function leasesWith(
  opts: { allow?: (sessionId: string) => boolean; running?: (sessionId: string) => boolean } = {},
) {
  let now = 1_000;
  const changes: Change[] = [];
  const leases = new TurnLeases({
    now: () => now,
    idleMs: 30_000,
    // The tests tick by hand.
    pollMs: 60_000,
    allowWhileDriving: opts.allow ?? (() => false),
    ...(opts.running ? { running: opts.running } : {}),
    changed: (sessionId, lease, before) => changes.push({ sessionId, lease, before }),
  });
  made.push(leases);
  return {
    leases,
    changes,
    advance(ms: number) {
      now += ms;
    },
  };
}

describe("a turn lease", () => {
  it("starts at the Session's first action, held by the agent, with the user's setting", () => {
    const { leases, changes } = leasesWith({ allow: (sid) => sid === "s-allow" });
    leases.begin("s1", 4);
    leases.begin("s-allow", 5);
    expect(changes).toEqual([
      {
        sessionId: "s1",
        lease: { sessionId: "s1", tabIds: [4], control: "agent", allowWhileDriving: false },
        before: [],
      },
      {
        sessionId: "s-allow",
        lease: { sessionId: "s-allow", tabIds: [5], control: "agent", allowWhileDriving: true },
        before: [],
      },
    ]);
    expect(leases.blocks(4)).toBe(true);
    expect(leases.blocks(5)).toBe(false);
  });

  it("covers every tab the Session touched and pins the last one", () => {
    const { leases, changes } = leasesWith();
    leases.begin("s1", 4);
    leases.finish("s1");
    leases.touch("s1", 7);
    leases.begin("s1", 4);
    expect(leases.get("s1")?.tabIds).toEqual([4, 7]);
    expect(leases.pinned("s1")).toBe(4);
    // A tab already covered changes nothing anyone needs to hear.
    expect(changes.map((c) => c.lease?.tabIds)).toEqual([[4], [4, 7]]);
  });

  it("ends after the idle time without an action, but never during one", () => {
    const { leases, changes, advance } = leasesWith();
    leases.begin("s1", 4);
    advance(60_000);
    leases.tick();
    expect(leases.get("s1")).toBeDefined();
    leases.finish("s1");
    advance(29_999);
    leases.tick();
    expect(leases.get("s1")).toBeDefined();
    advance(1);
    leases.tick();
    expect(leases.get("s1")).toBeUndefined();
    expect(changes.at(-1)).toEqual({ sessionId: "s1", lease: null, before: [4] });
  });

  it("does not run out while the user holds control, and starts its idle time afresh on hand back", () => {
    const { leases, advance } = leasesWith();
    leases.touch("s1", 4);
    leases.setControl("s1", "user");
    expect(leases.blocks(4)).toBe(false);
    advance(10 * 60_000);
    leases.tick();
    expect(leases.get("s1")?.control).toBe("user");
    leases.setControl("s1", "agent");
    advance(29_000);
    leases.tick();
    expect(leases.get("s1")?.control).toBe("agent");
    expect(leases.blocks(4)).toBe(true);
  });

  it("ends when the Session's turn is over, the user's control notwithstanding", () => {
    let running = true;
    const { leases } = leasesWith({ running: () => running });
    leases.touch("s1", 4);
    leases.setControl("s1", "user");
    leases.tick();
    expect(leases.get("s1")).toBeDefined();
    running = false;
    leases.tick();
    expect(leases.get("s1")).toBeUndefined();
  });

  it("leaves a machine's lease to the machine's word and the idle time", () => {
    const { leases, advance } = leasesWith({ running: () => false });
    leases.begin("m1", 9, true);
    leases.finish("m1");
    leases.tick();
    expect(leases.get("m1")).toBeDefined();
    advance(30_000);
    leases.tick();
    expect(leases.get("m1")).toBeUndefined();
  });

  it("lets a closed tab go, and ends with its last tab", () => {
    const { leases, changes } = leasesWith();
    leases.touch("s1", 4);
    leases.touch("s1", 7);
    leases.dropTab(7);
    expect(leases.get("s1")?.tabIds).toEqual([4]);
    expect(leases.pinned("s1")).toBeNull();
    leases.dropTab(4);
    expect(leases.get("s1")).toBeUndefined();
    expect(changes.at(-1)).toEqual({ sessionId: "s1", lease: null, before: [4] });
  });

  it("takes a changed setting on the leases already running", () => {
    let allow = false;
    const { leases, changes } = leasesWith({ allow: () => allow });
    leases.touch("s1", 4);
    allow = true;
    leases.refreshSettings();
    expect(leases.blocks(4)).toBe(false);
    expect(changes.at(-1)?.lease?.allowWhileDriving).toBe(true);
    leases.refreshSettings();
    expect(changes).toHaveLength(2);
  });
});

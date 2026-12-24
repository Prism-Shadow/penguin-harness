/**
 * The list while the reader has a hand on it (session-list/held-list.ts): what is archived,
 * deleted or brought back elsewhere pushed the rows under the pointer up or down.
 */
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { describe, expect, it } from "vitest";

import { broughtHere, heldRows } from "../session-list/held-list";

const chat = (sessionId: string, more: Partial<SessionInfo> = {}) =>
  ({
    sessionId,
    agentId: "a1",
    workspace: "/w",
    source: "user",
    archived: false,
    ...more,
  }) as SessionInfo;
const counted = (active: number) => ({ active, archived: 4 });
const list = (...sessions: SessionInfo[]) => ({
  sessions,
  byAgent: new Map([["a1", sessions]]),
  countsByAgent: new Map([["a1", counted(20)]]),
  workspaceCountsByAgent: new Map([["a1", { "/w": counted(12), "/other": counted(8) }]]),
});
const NOBODY: ReadonlySet<string> = new Set();
const ids = (rows: readonly { sessionId: string }[]) => rows.map((s) => s.sessionId);
const held = list(chat("a"), chat("b"), chat("c"));
const never = () => false;

describe("heldRows", () => {
  it("shows a conversation as it is now, where it was", () => {
    const now = [chat("c", { title: "Renamed", status: "running" }), chat("a"), chat("b")];
    const rows = heldRows(held, now, never, NOBODY);
    expect(ids(rows.sessions)).toEqual(["a", "b", "c"]);
    expect(rows.sessions[2]).toBe(now[0]);
    expect(rows.byAgent.get("a1")![2]).toBe(now[0]);
    expect([...rows.gone]).toEqual([]);
  });

  it("leaves out what came since, and keeps what was archived or deleted, as gone", () => {
    const now = [chat("new"), chat("a", { archived: true }), chat("c")];
    const rows = heldRows(held, now, (id) => id === "b", NOBODY);
    expect(ids(rows.sessions)).toEqual(["a", "b", "c"]);
    expect([...rows.gone].sort()).toEqual(["a", "b"]);
    expect(rows.countsByAgent).toBe(held.countsByAgent);
  });

  it("takes off only what the reader archived or deleted here, and counts it out", () => {
    const now = [chat("new"), chat("a", { archived: true }), chat("c", { archived: true })];
    const rows = heldRows(held, now, (id) => id === "b", new Set(["b", "c"]));
    expect(ids(rows.sessions)).toEqual(["a"]);
    expect(ids(rows.byAgent.get("a1")!)).toEqual(["a"]);
    // Archived elsewhere: it still stands there.
    expect([...rows.gone]).toEqual(["a"]);
    expect(rows.countsByAgent.get("a1")).toEqual(counted(18));
    expect(rows.workspaceCountsByAgent.get("a1")).toEqual({
      "/w": counted(10),
      "/other": counted(8),
    });
  });

  it("keeps one that only fell out of what is loaded as it was: it can still be opened", () => {
    const rows = heldRows(held, [chat("a"), chat("b")], never, NOBODY);
    expect(ids(rows.sessions)).toEqual(["a", "b", "c"]);
    expect([...rows.gone]).toEqual([]);
  });
});

describe("broughtHere", () => {
  const now = list(chat("new"), chat("a"), chat("c"));

  it("is what the reader put back, not what left or came elsewhere", () => {
    expect(broughtHere(held, now, NOBODY, null)).toBe(false);
    expect(broughtHere(held, now, new Set(["new"]), null)).toBe(true);
    expect(broughtHere(held, now, new Set(["a", "b"]), null)).toBe(false);
  });

  it("is the conversation the reader just made, not one that came by itself", () => {
    expect(broughtHere(held, now, NOBODY, "a")).toBe(false);
    expect(broughtHere(held, now, NOBODY, "new")).toBe(true);
    expect(broughtHere(held, now, NOBODY, "not-listed-yet")).toBe(false);
  });
});

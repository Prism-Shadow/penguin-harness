/**
 * The list while the reader has a hand on it (session-list/held-list.ts): what is archived,
 * deleted or brought back elsewhere pushed the rows under the pointer up or down.
 */
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { describe, expect, it } from "vitest";

import { changedHere, heldRows } from "../session-list/held-list";

const chat = (sessionId: string, more: Partial<SessionInfo> = {}) =>
  ({ sessionId, agentId: "a1", source: "user", archived: false, ...more }) as SessionInfo;
const list = (...sessions: SessionInfo[]) => ({
  sessions,
  byAgent: new Map([["a1", sessions]]),
});
const ids = (rows: readonly SessionInfo[]) => rows.map((s) => s.sessionId);
const held = list(chat("a"), chat("b"), chat("c"));
const never = () => false;

describe("heldRows", () => {
  it("shows a conversation as it is now, where it was", () => {
    const now = [chat("c", { title: "Renamed", status: "running" }), chat("a"), chat("b")];
    const rows = heldRows(held, now, never);
    expect(ids(rows.sessions)).toEqual(["a", "b", "c"]);
    expect(rows.sessions[2]).toBe(now[0]);
    expect(rows.byAgent.get("a1")![2]).toBe(now[0]);
    expect([...rows.gone]).toEqual([]);
  });

  it("leaves out what came since, and keeps what was archived or deleted, as gone", () => {
    const now = [chat("new"), chat("a", { archived: true }), chat("c")];
    const rows = heldRows(held, now, (id) => id === "b");
    expect(ids(rows.sessions)).toEqual(["a", "b", "c"]);
    expect([...rows.gone].sort()).toEqual(["a", "b"]);
  });

  it("keeps one that only fell out of what is loaded as it was: it can still be opened", () => {
    const rows = heldRows(held, [chat("a"), chat("b")], never);
    expect(ids(rows.sessions)).toEqual(["a", "b", "c"]);
    expect([...rows.gone]).toEqual([]);
  });
});

describe("changedHere", () => {
  const now = list(chat("new"), chat("a"), chat("c"));

  it("is what the reader took off the list or put back, not what left or came elsewhere", () => {
    expect(changedHere(held, now, new Set(), null)).toBe(false);
    expect(changedHere(held, now, new Set(["b"]), null)).toBe(true);
    expect(changedHere(held, now, new Set(["new"]), null)).toBe(true);
    // Still on its way: the server has not said so yet.
    expect(changedHere(held, now, new Set(["a"]), null)).toBe(false);
  });

  it("is the conversation the reader just made, not one that came by itself", () => {
    expect(changedHere(held, now, new Set(), "a")).toBe(false);
    expect(changedHere(held, now, new Set(), "new")).toBe(true);
    expect(changedHere(held, now, new Set(), "not-listed-yet")).toBe(false);
  });
});

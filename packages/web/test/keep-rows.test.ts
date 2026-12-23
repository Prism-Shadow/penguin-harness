/**
 * The rows a reload keeps (lib/keep-rows.ts): a row that says the same as the one held is the
 * held object, so what draws it from its object has nothing to draw again.
 *
 * - The same in every field: the held object, wherever in the list it now stands.
 * - Different in any one field, nested ones included, or with a field more or less: the new one.
 *   The table below names every field of a conversation's row and fails to type-check without one.
 * - A row not held before is the new one; one no longer listed is gone; the list is a new array.
 * - Only what JSON can say is compared: anything else is the same only as the same object.
 */
import { describe, expect, it } from "vitest";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { keepRows } from "../src/lib/keep-rows";

const FULL: Required<SessionInfo> = {
  sessionId: "s",
  projectId: "p",
  agentId: "a",
  provider: "anthropic",
  pendingModel: { provider: "anthropic", modelId: "next" },
  modelSwitchFailure: { provider: "anthropic", modelId: "next", id: "f1" },
  modelId: "claude-sonnet-4",
  workspace: "/w",
  approvalMode: "allow-all",
  sandbox: { mode: "danger-full-access", network: "open" },
  thinkingLevel: "high",
  title: "Harbour lights",
  source: "user",
  createdAt: "2026-12-23T09:00:00.000Z",
  lastActiveAt: "2026-12-23T09:00:00.000Z",
  status: "idle",
  pendingApprovalCount: 0,
  pendingFollowUpCount: 0,
  hasTrace: true,
  archived: false,
  tracePath: "/t",
  messagingChannel: "telegram",
  orgId: "o",
  client: "web",
  backgroundTasks: { processes: 1, subagents: 0 },
  unsaved: { reason: "disk_full", since: "2026-12-23T09:00:00.000Z" },
};

/** Each field with another value; a nested one differs in one inner field only. */
const OTHER: Required<SessionInfo> = {
  sessionId: "s",
  projectId: "p2",
  agentId: "a2",
  provider: "openai",
  pendingModel: { ...FULL.pendingModel, modelId: "other" },
  modelSwitchFailure: { ...FULL.modelSwitchFailure, id: "f2" },
  modelId: "claude-opus-4",
  workspace: "/w2",
  approvalMode: "always-ask",
  sandbox: { ...FULL.sandbox, network: "none" },
  thinkingLevel: "low",
  title: "Harbour",
  source: "schedule",
  createdAt: "2026-12-23T09:00:01.000Z",
  lastActiveAt: "2026-12-23T09:00:01.000Z",
  status: "running",
  pendingApprovalCount: 1,
  pendingFollowUpCount: 1,
  hasTrace: false,
  archived: true,
  tracePath: "/t2",
  messagingChannel: "feishu",
  orgId: "o2",
  client: "cli",
  backgroundTasks: { processes: 1, subagents: 1 },
  unsaved: { ...FULL.unsaved, since: "2026-12-23T09:00:01.000Z" },
};

const idOf = (row: { sessionId: string }) => row.sessionId;
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe("keepRows", () => {
  it("a row that says the same is the object already held, wherever it now stands", () => {
    const a = copy(FULL);
    const b = { ...copy(FULL), sessionId: "b" };
    const rows = keepRows([a, b], [copy(b), copy(a)], idOf);
    expect(rows[0]).toBe(b);
    expect(rows[1]).toBe(a);
  });

  const fields = (Object.keys(FULL) as (keyof SessionInfo)[]).filter((f) => f !== "sessionId");
  it.each(fields)("another %s is another row, and so is one without it", (field) => {
    const held = copy(FULL);
    const changed = { ...copy(FULL), [field]: OTHER[field] };
    expect(keepRows([held], [changed], idOf)[0]).toBe(changed);
    const { [field]: _gone, ...without } = copy(FULL);
    expect(keepRows([held], [without as SessionInfo], idOf)[0]).toBe(without);
    expect(keepRows([without as SessionInfo], [held], idOf)[0]).toBe(held);
  });

  it("a new row comes in, a row no longer listed goes, and the list is another array", () => {
    const a = copy(FULL);
    const b = { ...copy(FULL), sessionId: "b" };
    const held = [a, b];
    const c = { ...copy(FULL), sessionId: "c" };
    expect(keepRows(held, [c, copy(a)], idOf)).toEqual([c, a]);
    expect(keepRows(held, [copy(a), copy(b)], idOf)).not.toBe(held);
  });

  it("lists inside a row are compared entry by entry, and what JSON cannot say by identity", () => {
    const row = (extra: unknown) => ({ sessionId: "s", extra });
    const kept = (before: unknown, after: unknown) => {
      const held = row(before);
      return keepRows([held], [row(after)], idOf)[0] === held;
    };
    expect(kept([1, { a: 1 }], [1, { a: 1 }])).toBe(true);
    expect(kept([1, 2], [2, 1])).toBe(false);
    expect(kept([1], [1, 2])).toBe(false);
    expect(kept([], {})).toBe(false);
    expect(kept(null, {})).toBe(false);
    expect(kept(new Map([["a", 1]]), new Map([["a", 2]]))).toBe(false);
    expect(kept(new Date(1), new Date(2))).toBe(false);
  });
});

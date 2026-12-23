/**
 * The suite's stand-in for a running core Session: the SessionManager's RuntimeSession seam,
 * behind which the LLM and the Environment live. Every member answers the way an idle Session
 * with nothing to report does, and a test overrides only what its scenario is about — most
 * often `run`, the scripted stream of messages one Task yields.
 *
 * `adoptSession` indexes a Session row and adopts the fake as its runtime, the state a Session
 * is in right after it was opened, so the routes, the bridge and the manager can drive it;
 * `allowWaiting` answers the call it waits on.
 */
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type { RuntimeSession } from "@prismshadow/penguin-library-platform/session-manager";
import type { TestDeps } from "../helpers.js";

export function fakeSession(
  sessionId: string,
  overrides: Partial<Omit<RuntimeSession, "sessionId">> = {},
): RuntimeSession {
  return {
    sessionId,
    toolPermission: () => "rw",
    generateTitle: async () => ({ title: null, usage: null }),
    compactability: () => "ok",
    steer: () => false,
    skipReconnectWait: () => false,
    async *run() {},
    async *compact() {},
    ...overrides,
  };
}

let sequence = 0;

/** A Session id no other test in this process holds, in the shape the server mints. */
export function uniqueSessionId(): string {
  sequence += 1;
  return `session-2026-09-01-10-00-00-${sequence.toString(16).padStart(8, "0")}`;
}

/** An index row for `sessionId`; the scenario overrides what it depends on (its Project, its approval mode). */
export function sessionRow(sessionId: string, fields: Partial<SessionRow> = {}): SessionRow {
  const now = new Date().toISOString();
  return {
    sessionId,
    projectId: "default_project",
    agentId: "default_agent",
    provider: "custom",
    modelId: "m1",
    workspace: "/tmp/w",
    approvalMode: "allow-all",
    title: null,
    createdAt: now,
    lastActiveAt: now,
    ...fields,
  };
}

/** Indexes `session`'s row and adopts the fake as its runtime; returns the row. */
export function adoptSession(
  deps: Pick<TestDeps, "sessionsRepo" | "manager">,
  session: RuntimeSession,
  fields: Partial<SessionRow> = {},
): SessionRow {
  const row = sessionRow(session.sessionId, fields);
  deps.sessionsRepo.insert(row);
  deps.manager.adopt(row, session);
  return row;
}

/**
 * Allows the call that waits on `sessionId`. It names the question: a fake may ask under one
 * `tool_call_id` run after run, where core numbers the repeats.
 */
export function allowWaiting(manager: TestDeps["manager"], sessionId: string): void {
  const { id, toolCall } = manager.pendingApprovals(sessionId)[0]!;
  manager.decideApproval(sessionId, toolCall.payload.tool_call_id, "allow", id);
}

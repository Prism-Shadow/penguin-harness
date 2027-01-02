/**
 * The suite's stand-in for a running core Session: the SessionManager's RuntimeSession seam,
 * behind which the LLM and the Environment live. Every member answers the way an idle Session
 * with nothing to report does, and a test overrides only what its scenario is about — most
 * often `run`, the scripted stream of messages one Task yields.
 *
 * `adoptSession` indexes a Session row and adopts the fake as its runtime, the state a Session
 * is in right after it was opened, so the routes, the bridge and the manager can drive it.
 *
 * The local twin of the server suite's test/fixtures/session.ts (which the server's remaining
 * tests still import): same shapes, with the two TestDeps members it touches restated here so
 * the fixture carries no server imports.
 */
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type { RuntimeSession, SessionManager } from "../../src/session-manager.js";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import { sessionRow } from "../../../session/test/testing.js";

export { sessionRow, uniqueSessionId } from "../../../session/test/testing.js";

/** The two halves of the server helpers' TestDeps the fixtures touch. */
export interface AdoptSessionDeps {
  sessionsRepo: SessionIndex;
  manager: SessionManager;
}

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

/** Indexes `session`'s row and adopts the fake as its runtime; returns the row. */
export function adoptSession(
  deps: AdoptSessionDeps,
  session: RuntimeSession,
  fields: Partial<SessionRow> = {},
): SessionRow {
  const row = sessionRow(session.sessionId, fields);
  deps.sessionsRepo.insert(row);
  deps.manager.adopt(row, session);
  return row;
}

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
import type { ScopeInode, ScopeNodes } from "@prismshadow/penguin-library-scope";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type { RuntimeSession, SessionManager } from "../../src/session-manager.js";
import type { SessionIndex } from "@prismshadow/penguin-library-session";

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

let sequence = 0;

/** A Session id no other test in this process holds, in the shape the server mints. */
export function uniqueSessionId(): string {
  sequence += 1;
  return `session-2026-09-01-10-00-00-${sequence.toString(16).padStart(8, "0")}`;
}

/** A standalone scope lookup for unit tests that construct SessionManager without a full TestApp. */
export function fakeScopeNodes(
  ...projectIds: string[]
): Pick<ScopeNodes, "path" | "walk" | "ensure"> {
  const seeds = projectIds.length > 0 ? projectIds : ["default_project"];
  const byProject = new Map<string, number>(seeds.map((id, i) => [id, i + 1]));
  const byId = new Map<number, string>(seeds.map((id, i) => [i + 1, id]));
  let nextId = seeds.length + 1;
  const inode = (id: number, projectId: string): ScopeInode => ({
    id,
    uid: `proj_${projectId}`,
    kind: "project",
    vers: 0,
    nlink: 1,
    createdAt: "",
    deletedAt: null,
  });
  return {
    path: (scopeId) => {
      const id = byId.get(scopeId);
      return id === undefined ? null : [{ kind: "project", id }];
    },
    walk: (scope) => {
      if (scope.length === 1 && scope[0]?.kind === "project") {
        const id = byProject.get(scope[0].id);
        return id === undefined ? null : inode(id, scope[0].id);
      }
      return null;
    },
    ensure: (scope) => {
      if (scope.length === 1 && scope[0]?.kind === "project") {
        let id = byProject.get(scope[0].id);
        if (id === undefined) {
          id = nextId++;
          byProject.set(scope[0].id, id);
          byId.set(id, scope[0].id);
        }
        return inode(id, scope[0].id);
      }
      throw new Error("fakeScopeNodes only supports single-segment project scopes");
    },
  };
}

/** An index row for `sessionId`; the scenario overrides what it depends on (its Project, its approval mode). */
export function sessionRow(sessionId: string, fields: Partial<SessionRow> = {}): SessionRow {
  const now = new Date().toISOString();
  return {
    sessionId,
    scopeId: 1,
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
  deps: AdoptSessionDeps,
  session: RuntimeSession,
  fields: Partial<SessionRow> = {},
): SessionRow {
  const row = sessionRow(session.sessionId, fields);
  deps.sessionsRepo.insert(row);
  deps.manager.adopt(row, session);
  return row;
}

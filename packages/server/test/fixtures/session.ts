/**
 * The suite's stand-in for a running core Session: the SessionManager's RuntimeSession seam,
 * behind which the LLM and the Environment live. Every member answers the way an idle Session
 * with nothing to report does, and a test overrides only what its scenario is about — most
 * often `run`, the scripted stream of messages one Task yields.
 *
 * `adoptSession` indexes a Session row and adopts the fake as its runtime, the state a Session
 * is in right after it was opened, so the routes, the bridge and the manager can drive it.
 */
import type { ScopeInode, ScopeNodes } from "@prismshadow/penguin-library-scope";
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

/** A standalone scope lookup for unit tests that construct SessionManager / routes without a full TestApp. */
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
  const ensureProject = (id: string): ScopeInode => {
    let scopeId = byProject.get(id);
    if (scopeId === undefined) {
      scopeId = nextId++;
      byProject.set(id, scopeId);
      byId.set(scopeId, id);
    }
    return inode(scopeId, id);
  };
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
        return ensureProject(scope[0].id);
      }
      throw new Error("fakeScopeNodes only supports single-segment project scopes");
    },
  };
}

/** An index row for `sessionId`; unit tests default to scopeId 1, while TestApp tests use `scopedSessionRow` / `insertSession` / `adoptSession`. */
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

export type SessionRowInput = Omit<Partial<SessionRow>, "scopeId"> & {
  scopeId?: number;
  projectId?: string;
};

/** Builds a SessionRow whose scopeId is resolved against `deps.scopeId(...)`. */
export function scopedSessionRow(
  deps: Pick<TestDeps, "scopeId">,
  sessionId: string,
  fields: SessionRowInput = {},
): SessionRow {
  const { projectId, scopeId, ...rest } = fields;
  return sessionRow(sessionId, {
    ...rest,
    scopeId: scopeId ?? deps.scopeId(projectId ?? "default_project"),
  });
}

/** Indexes a Session row with `deps.scopeId(...)` and returns it. */
export function insertSession(
  deps: Pick<TestDeps, "sessionsRepo" | "scopeId">,
  sessionId: string,
  fields: SessionRowInput = {},
): SessionRow {
  const row = scopedSessionRow(deps, sessionId, fields);
  deps.sessionsRepo.insert(row);
  return row;
}

/** Indexes `session`'s row and adopts the fake as its runtime; returns the row. */
export function adoptSession(
  deps: Pick<TestDeps, "sessionsRepo" | "manager" | "scopeId">,
  session: RuntimeSession,
  fields: SessionRowInput = {},
): SessionRow {
  const row = insertSession(deps, session.sessionId, fields);
  deps.manager.adopt(row, session);
  return row;
}

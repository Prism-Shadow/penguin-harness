/**
 * Removing several Agents at once (services/agent-deletion.ts `removeAgents`), the step an
 * organization's delete takes for the employees it deletes. The session manager, the folder move
 * and the index tables are stand-ins at the service's own seams, so the runs can be held and the
 * clock advanced.
 *
 * - Given three Agents whose runs do not wind down, no folder is moved before the runs have had
 *   their wait, and all three are moved once one wait has passed — the wait is shared, not one
 *   per Agent.
 * - Given runs that end early, the folders are moved as soon as they have ended.
 * - Given one folder that cannot be moved, its refusal is reported, the others are removed, and
 *   every Agent is released from the deleting state.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { ScopeInode, ScopeNodes } from "@prismshadow/penguin-library-scope";
import type { AgentDeletionInfo } from "../src/types.js";
import { removeAgents } from "../src/agent-deletion.js";

function fakeScopeNodes(...projectIds: string[]): Pick<ScopeNodes, "path" | "walk" | "ensure"> {
  const byProject = new Map<string, number>(projectIds.map((id, i) => [id, i + 1]));
  const byId = new Map<number, string>(projectIds.map((id, i) => [i + 1, id]));
  let nextId = projectIds.length + 1;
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

const PROJECT = "olivia-default_project";
/** The one wait the module gives aborted runs, at most (its own constant is not exported). */
const ONE_WAIT_MS = 5000;

/** The seams `removeAgents` reaches, recording what happened to each Agent. */
function world(opts: { runEndsAfterMs?: number; busy?: string[] } = {}) {
  const moved: string[] = [];
  const deleting = new Set<string>();
  const ended: Array<() => void> = [];
  const manager = {
    beginAgentDeletion: (_projectId: string, agentId: string): Promise<void>[] => {
      deleting.add(agentId);
      // One active run per Agent, winding down when the test says (never, by default).
      return [
        new Promise<void>((resolve) => {
          if (opts.runEndsAfterMs !== undefined) setTimeout(resolve, opts.runEndsAfterMs);
          else ended.push(resolve);
        }),
      ];
    },
    endAgentDeletion: (_projectId: string, agentId: string) => {
      deleting.delete(agentId);
    },
  };
  const agentService = {
    deleteAgent: async (_projectId: string, agentId: string): Promise<AgentDeletionInfo> => {
      if (opts.busy?.includes(agentId)) {
        throw new HttpError(409, "agent_folder_busy", "The agent's folder could not be moved.");
      }
      moved.push(agentId);
      return { deletionId: `${agentId}-1`, agentId, phase: "counting", total: 0, removed: 0 };
    },
  };
  const rows = { deleteByAgent: () => {}, deleteBySessions: () => {}, listByAgent: () => [] };
  const deps = {
    manager,
    agentService,
    workbenches: { releaseAgent: async () => {} },
    scopeNodes: fakeScopeNodes(PROJECT),
    drafts: rows,
    sessionsRepo: rows,
    removeAgentTraces: () => {},
    deleteAgentSchedules: () => rows.deleteByAgent(),
    deleteAgentErrors: () => rows.deleteByAgent(),
    deleteAgentApi: () => rows.deleteByAgent(),
  };
  return { deps, moved, deleting };
}

describe("removing several Agents at once", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives every Agent's runs one shared wait before the folders are moved", async () => {
    const { deps, moved, deleting } = world();
    const done = removeAgents(deps, PROJECT, ["a1", "a2", "a3"]);

    await vi.advanceTimersByTimeAsync(0);
    expect(moved).toEqual([]);
    expect([...deleting].sort()).toEqual(["a1", "a2", "a3"]);
    // One wait, not one per Agent: three in turn would need three of them.
    await vi.advanceTimersByTimeAsync(ONE_WAIT_MS);
    expect(moved).toEqual(["a1", "a2", "a3"]);

    const removals = await done;
    expect(removals.map((r) => ("deletion" in r ? r.agentId : "failed"))).toEqual([
      "a1",
      "a2",
      "a3",
    ]);
    expect(deleting.size).toBe(0);
  });

  it("moves the folders as soon as the runs have ended", async () => {
    const { deps, moved } = world({ runEndsAfterMs: 100 });
    const done = removeAgents(deps, PROJECT, ["a1", "a2"]);

    await vi.advanceTimersByTimeAsync(100);

    expect(moved).toEqual(["a1", "a2"]);
    await done;
  });

  it("reports a folder that cannot be moved, removes the rest, and releases every Agent", async () => {
    const { deps, moved, deleting } = world({ runEndsAfterMs: 0, busy: ["a2"] });
    const done = removeAgents(deps, PROJECT, ["a1", "a2", "a3"]);
    await vi.advanceTimersByTimeAsync(0);
    const removals = await done;

    expect(moved).toEqual(["a1", "a3"]);
    const failed = removals.find((r) => r.agentId === "a2");
    expect(failed !== undefined && "error" in failed && failed.error).toMatchObject({
      code: "agent_folder_busy",
    });
    expect(deleting.size).toBe(0);
  });
});

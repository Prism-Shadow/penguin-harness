/**
 * Backup & move's demo (`/api/admin/backup/restore/*`): what a restore would do against the demo's
 * store, and the answers of each restore call. The demo's own Project and its Agents count as
 * already here; everything else would be added. A restore call answers as the server would and
 * keeps nothing, so the dialog's plan, progress and result line can be shown without a server.
 * The download itself is not mocked: a backup file needs a data root.
 */
import type {
  RestoreOutcome,
  RestorePlan,
  RestorePlanRequest,
  RestoreTracesOutcome,
} from "@penguinharness/backup/types";
import type { DemoStore } from "./store";

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

export function restorePlan(store: DemoStore, body: Record<string, unknown>): RestorePlan {
  const here = store.f.project.projectId;
  const agentsHere = new Set(store.f.agents.map((a) => a.agentId));
  const plan: RestorePlan = {};
  if (body.projects !== undefined) {
    plan.projects = list<NonNullable<RestorePlanRequest["projects"]>[number]>(body.projects).map(
      (p) => ({ id: p.id, name: p.name, action: p.id === here ? "replace" : "add" }),
    );
  }
  if (body.plugins !== undefined) {
    plan.plugins = list<NonNullable<RestorePlanRequest["plugins"]>[number]>(body.plugins).map(
      (p) =>
        p.source === "registry"
          ? {
              name: p.name,
              version: p.version,
              action: "add",
              installs: (p.projects.length > 0 ? p.projects : [here]).map((projectId) => ({
                projectId,
                specifier: `${p.name}@${p.version}`,
              })),
            }
          : {
              name: p.name,
              version: p.version,
              action: "skip",
              reason: "needs_file",
              installs: [],
            },
    );
  }
  if (body.agents !== undefined) {
    plan.agents = list<NonNullable<RestorePlanRequest["agents"]>[number]>(body.agents).map((a) => ({
      ...a,
      action: a.projectId === here && agentsHere.has(a.agentId) ? "replace" : "add",
    }));
  }
  if (body.traces !== undefined) {
    plan.traces = list<NonNullable<RestorePlanRequest["traces"]>[number]>(body.traces).map((t) => ({
      projectId: t.projectId,
      agentId: t.agentId,
      action: "add",
      present: [],
    }));
  }
  return plan;
}

export function restoredProject(body: Record<string, unknown>): RestoreOutcome {
  const project = body.project as { id?: string; keys?: string[] } | undefined;
  const keys = project?.keys ?? [];
  return {
    result: "replaced",
    todo: keys.length > 0 ? [{ kind: "api_keys", projectId: project?.id ?? "", keys }] : [],
  };
}

export function restoredAgent(body: Record<string, unknown>): RestoreOutcome {
  const agent = body.agent as
    { projectId?: string; agentId?: string; vaultKeys?: string[] } | undefined;
  const ids = { projectId: agent?.projectId ?? "", agentId: agent?.agentId ?? "" };
  const keys = agent?.vaultKeys ?? [];
  return {
    result: body.replace === true ? "replaced" : "added",
    todo: keys.length > 0 ? [{ kind: "vault", ...ids, keys }] : [],
  };
}

export function restoredTraces(body: Record<string, unknown>): RestoreTracesOutcome {
  return { imported: list(body.sessions).length, skipped: [] };
}

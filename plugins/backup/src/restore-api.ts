/**
 * The calls a restore makes, over one request function: the page hands it the Web App's
 * `apiFetch`, the CLI its `ServerClient.request`, so both replay a backup through the same
 * routes. Four are the backup module's (`/api/admin/backup/restore/*`); two are the host's own
 * doors, the same ones the Projects and Plugins pages use: creating a Project, and installing a
 * plugin into one.
 */
import type {
  RestoreAgentRequest,
  RestoreOutcome,
  RestorePlan,
  RestorePlanRequest,
  RestoreProjectRequest,
  RestoreTracesOutcome,
  RestoreTracesRequest,
} from "./types.js";

/** One JSON request to this server: the answer, or a thrown error carrying the server's. */
export type RequestFn = <T>(method: "POST", path: string, body: unknown) => Promise<T>;

export interface RestoreApi {
  plan(body: RestorePlanRequest): Promise<RestorePlan>;
  /** The host's `POST /api/projects`: the Project, its first config and its default Agent. */
  createProject(projectId: string, name: string): Promise<unknown>;
  restoreProject(body: RestoreProjectRequest): Promise<RestoreOutcome>;
  /** The host's `POST /api/projects/:projectId/plugins/installed`: install, list, apply. */
  installPlugin(projectId: string, specifier: string): Promise<unknown>;
  restoreAgent(body: RestoreAgentRequest): Promise<RestoreOutcome>;
  restoreTraces(body: RestoreTracesRequest): Promise<RestoreTracesOutcome>;
}

const BASE = "/api/admin/backup";

/** Where a backup of one part, of several (`projects,traces`) or of `all` downloads from. */
export const backupPath = (choice: string): string => `${BASE}/${choice}`;

export function restoreApi(request: RequestFn): RestoreApi {
  return {
    plan: (body) => request<RestorePlan>("POST", `${BASE}/restore/plan`, body),
    createProject: (projectId, name) => request("POST", "/api/projects", { projectId, name }),
    restoreProject: (body) => request<RestoreOutcome>("POST", `${BASE}/restore/projects`, body),
    installPlugin: (projectId, specifier) =>
      request("POST", `/api/projects/${encodeURIComponent(projectId)}/plugins/installed`, {
        specifier,
      }),
    restoreAgent: (body) => request<RestoreOutcome>("POST", `${BASE}/restore/agent-state`, body),
    restoreTraces: (body) => request<RestoreTracesOutcome>("POST", `${BASE}/restore/traces`, body),
  };
}

import type {
  AppCenterLayout,
  AppCenterLayoutResponse,
  AppCenterResponse,
  AppCenterShortcut,
  WorkbenchAppCenterRequest,
  WorkbenchAppCenterResponse,
  WorkbenchArchiveInstallRequest,
  WorkbenchArchiveInstallResponse,
  WorkbenchEnabledRequest,
  WorkbenchInfo,
  WorkbenchesResponse,
  WorkbenchSidebarRequest,
  WorkbenchSidebarResponse,
  WorkbenchSidebarSetResponse,
  WorkbenchVersion,
} from "@prismshadow/penguin-server/api";
import { apiUrl, apiFetch, iconsOn } from "@prismshadow/penguin-web/internal";

// ---- Workbenches (an Agent's own extension packages, opened as its apps) ----
export const workbenchesBase = (projectId: string, agentId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}/workbenches`;
/**
 * `machineId` on each of these: an Agent's workbenches live where its state directory does, so
 * the workbenches of an Agent that only a machine has are asked of THAT machine's server, and the
 * list's icons are re-rooted onto it (api/machine-icons.ts).
 */
export const getWorkbenches = (projectId: string, agentId: string, machineId: string | null) =>
  apiFetch<WorkbenchesResponse>(workbenchesBase(projectId, agentId), {
    server: machineId,
  }).then((r) => ({ ...r, workbenches: iconsOn(r.workbenches, machineId) }));
/**
 * One workbench in the list's shape, loading that one alone: a page opened on its own (the App
 * Center's window, the full page) waits for its own compile, not for every workbench of the
 * Agent. A server older than `id` ignores it and answers the full list, so callers still pick
 * the workbench out by id.
 */
export const getWorkbench = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  machineId: string | null,
) =>
  apiFetch<WorkbenchesResponse>(
    `${workbenchesBase(projectId, agentId)}?${new URLSearchParams({ id: workbenchId })}`,
    { server: machineId },
  ).then((r) => ({ ...r, workbenches: iconsOn(r.workbenches, machineId) }));
/**
 * The rows of the Agent's sidebar list: a shortcut for each workbench that runs, has a tab and is
 * not hidden from the sidebar, read from the files without compiling anything. A server older
 * than the setting ignores `view` and answers the full list (`workbenches`): everything it lists
 * that runs and has a page is shown there.
 */
export const getSidebarApps = (
  projectId: string,
  agentId: string,
  machineId: string | null,
): Promise<{ apps: AppCenterShortcut[] } | { workbenches: WorkbenchesResponse }> =>
  apiFetch<WorkbenchSidebarResponse | WorkbenchesResponse>(
    `${workbenchesBase(projectId, agentId)}?view=sidebar`,
    { server: machineId },
  ).then((r) =>
    "apps" in r
      ? { apps: iconsOn(r.apps, machineId) }
      : { workbenches: { ...r, workbenches: iconsOn(r.workbenches, machineId) } },
  );
/** The Agent-wide switch (Project owner): off, none of the Agent's workbenches runs. */
export const setWorkbenchesEnabled = (
  projectId: string,
  agentId: string,
  enabled: boolean,
  machineId: string | null,
) =>
  apiFetch<WorkbenchesResponse>(`${workbenchesBase(projectId, agentId)}/enabled`, {
    method: "PUT",
    body: { enabled } satisfies WorkbenchEnabledRequest,
    server: machineId,
  });
/** One workbench's own switch (Project owner): off, it is unloaded and serves nothing. */
export const setWorkbenchEnabled = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  enabled: boolean,
  machineId: string | null,
) =>
  apiFetch<{ workbench: WorkbenchInfo }>(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/enabled`,
    { method: "PUT", body: { enabled } satisfies WorkbenchEnabledRequest, server: machineId },
  );
/** Re-import the folder now (the server also does this whenever a file changes). */
export const reloadWorkbench = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  machineId: string | null,
) =>
  apiFetch<{ workbench: WorkbenchInfo }>(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/reload`,
    { method: "POST", body: {}, server: machineId },
  );
export const getWorkbenchHistory = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  machineId: string | null,
) =>
  apiFetch<{ versions: WorkbenchVersion[] }>(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/history`,
    { server: machineId },
  );
/** Restore a recorded version's files (state.json is kept) and reload. */
export const rollbackWorkbench = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  revision: string,
  machineId: string | null,
) =>
  apiFetch<{ workbench: WorkbenchInfo }>(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/rollback`,
    { method: "POST", body: { revision }, server: machineId },
  );
/** Imports one workbench's source from an uploaded zip (base64) and loads it; 409 `workbench_exists` on a taken id unless overwrite; 201 returns the workbench as its load left it. */
export const installWorkbenchArchive = (
  projectId: string,
  agentId: string,
  body: WorkbenchArchiveInstallRequest,
  machineId: string | null,
) =>
  apiFetch<WorkbenchArchiveInstallResponse>(`${workbenchesBase(projectId, agentId)}/archive`, {
    method: "POST",
    body,
    server: machineId,
  });
/** Zip download URL for one workbench's source (server sets Content-Disposition attachment); the export round-trips through installWorkbenchArchive. */
export const workbenchArchiveUrl = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  machineId: string | null,
): string =>
  apiUrl(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/archive`,
    machineId,
  );
/** Delete the folder and the versions recorded for it; nothing of the workbench is kept. */
export const removeWorkbench = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  machineId: string | null,
) =>
  apiFetch<void>(`${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}`, {
    method: "DELETE",
    server: machineId,
  });
/**
 * The legacy installation setting (any member): `false` writes its `.hidden-from-sidebar`
 * marker, `true` removes it. Nothing reloads and no version is recorded.
 */
export const setWorkbenchSidebar = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  show: boolean,
  machineId: string | null,
) =>
  apiFetch<WorkbenchSidebarSetResponse>(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/sidebar`,
    { method: "PATCH", body: { show } satisfies WorkbenchSidebarRequest, server: machineId },
  );
/** The App Center switch: sets `penguin.appCenter.show` in the workbench's package.json and reloads it. */
export const setWorkbenchAppCenter = (
  projectId: string,
  agentId: string,
  workbenchId: string,
  show: boolean,
  machineId: string | null,
) =>
  apiFetch<WorkbenchAppCenterResponse>(
    `${workbenchesBase(projectId, agentId)}/${encodeURIComponent(workbenchId)}/app-center`,
    { method: "PATCH", body: { show } satisfies WorkbenchAppCenterRequest, server: machineId },
  );
/**
 * The Project's App Center on one server: the shown workbenches of its Agents there, each with
 * its build state, and the viewer's own arrangement (null: the server's order). With `machineId`
 * it is THAT machine's list, read through this server's proxy, its icons re-rooted onto it; the
 * arrangement that counts is always this server's.
 */
export const getAppCenter = (projectId: string, machineId: string | null = null, hidden = false) =>
  apiFetch<AppCenterResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/app-center${hidden ? "/hidden" : ""}`,
    {
      server: machineId,
    },
  ).then((r) => ({ ...r, shortcuts: iconsOn(r.shortcuts, machineId) }));
/** Stores the viewer's arrangement of the Project's App Center; null restores the server's order. */
export const putAppCenterLayout = (projectId: string, layout: AppCenterLayout | null) =>
  apiFetch<AppCenterLayoutResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/app-center/layout`,
    { method: "PUT", body: { layout } },
  );

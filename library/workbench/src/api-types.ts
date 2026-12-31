/**
 * The workbench routes' request and response shapes — the domain's own contract file. The
 * server's API contract module re-exports them (type-only), so consumers of the server's
 * `./api` path keep resolving every name here.
 */
import type {
  AppCenterLayout,
  AppCenterLayoutItem,
  AppCenterShortcut,
  AppCenterUnavailable,
  WorkbenchAppCenter,
  WorkbenchInfo,
  WorkbenchRecord,
  WorkbenchRequest,
  WorkbenchResponse,
  WorkbenchVersion,
} from "./workbench.js";

export type {
  AppCenterLayout,
  AppCenterLayoutItem,
  AppCenterShortcut,
  AppCenterUnavailable,
  WorkbenchAppCenter,
  WorkbenchInfo,
  WorkbenchRecord,
  WorkbenchRequest,
  WorkbenchResponse,
  WorkbenchVersion,
};

/**
 * POST /api/projects/:p/agents/:a/workbenches/archive: import one workbench's source from an
 * uploaded zip. Layout: package.json at the zip root (its `name` is then the id), or under exactly
 * one top-level directory (the directory name is then the id); source only — `state.json`, dot
 * entries and `node_modules/` are refused. An id whose folder has a package.json is 409
 * `workbench_exists` (`details.workbenchId` names it) unless `overwrite`. GET
 * …/workbenches/:id/archive is the matching export, which round-trips through this POST.
 */
export interface WorkbenchArchiveInstallRequest {
  /** Base64-encoded zip archive (decoded size capped at 14MB, like the skill archive). */
  dataBase64: string;
  /** Replace the source of a workbench with that id (its state.json stays) instead of answering 409. */
  overwrite?: boolean;
}

/** 201 of the workbench archive import: the workbench as its load left it (`error` set when the files do not load). */
export interface WorkbenchArchiveInstallResponse {
  workbench: WorkbenchInfo;
}

/**
 * PATCH /api/projects/:p/agents/:a/workbenches/:id/app-center: the App Center switch. Sets
 * `penguin.appCenter.show` in the workbench's package.json (nothing else of it) and reloads it;
 * 409 `workbench_manifest_invalid` when the package.json is not a JSON object to edit.
 */
export interface WorkbenchAppCenterRequest {
  show: boolean;
}

/** The workbench as the reload after the App Center switch left it, `appCenter` read back from the file. */
export interface WorkbenchAppCenterResponse {
  workbench: WorkbenchInfo;
}

/**
 * GET /api/projects/:p/app-center: a shortcut for every workbench of the Project's Agents on this
 * server whose manifest asks to be shown, in Agent list order and by title within an Agent. Read
 * from the manifests, load status and the loads under way; nothing is compiled.
 */
export interface AppCenterResponse {
  unavailable?: AppCenterUnavailable;
  shortcuts: AppCenterShortcut[];
  /** The viewer's arrangement for this Project; null when they have none (the server's order). */
  layout: AppCenterLayout | null;
}

/**
 * PUT /api/projects/:p/app-center/layout: replaces the viewer's arrangement of the Project's App
 * Center; `null` restores the server's order. 400 naming the rule a layout breaks, and nothing is
 * stored: at most 500 items and 1000 app keys in all, each app key `<agentId>/<workbenchId>` (at
 * most 200 characters) once, folder ids `[A-Za-z0-9_-]{1,32}` once each, folder names 1–40
 * characters once trimmed (stored trimmed), up to 500 apps per folder. A lone app is promoted; an empty folder is omitted.
 */
export interface AppCenterLayoutRequest {
  layout: AppCenterLayout | null;
}

/** PUT /api/projects/:p/app-center/layout: the arrangement as it now stands. */
export interface AppCenterLayoutResponse {
  layout: AppCenterLayout | null;
}

/**
 * GET /api/projects/:p/agents/:a/workbenches: every workbench of the Agent, disabled ones
 * included (each says so in `enabled`).
 */
export interface WorkbenchesResponse {
  workbenches: WorkbenchInfo[];
  /**
   * The Agent-wide switch: false while `agent_state/workbenches/.disabled` exists, and then no
   * workbench of the Agent runs, whatever its own switch says. Absent from a server that
   * predates the switches.
   */
  enabled?: boolean;
}

/**
 * GET /api/projects/:p/agents/:a/workbenches?view=sidebar: the rows of the Agent's sidebar list, a
 * shortcut (the App Center tile's shape) for every workbench that runs, has at least one tab and
 * carries no `.hidden-from-sidebar` marker, by title; none while the Agent-wide switch is off.
 */
export interface WorkbenchSidebarResponse {
  apps: AppCenterShortcut[];
}

/**
 * PATCH /api/projects/:p/agents/:a/workbenches/:id/sidebar: the sidebar setting, any member of
 * the Project. `show: false` writes the installation's `.hidden-from-sidebar` marker and `true`
 * removes it; the source, its versions and its App Center declaration are untouched.
 */
export interface WorkbenchSidebarRequest {
  show: boolean;
}

/** The workbench with its `showInSidebar` read back. */
export interface WorkbenchSidebarSetResponse {
  workbench: WorkbenchInfo;
}

/**
 * PUT /api/projects/:p/agents/:a/workbenches/enabled (the Agent-wide switch; answers
 * `WorkbenchesResponse`) and PUT …/workbenches/:id/enabled (one workbench's switch; answers
 * `{ workbench: WorkbenchInfo }`). Owner only. Turning a switch off unloads what it covers at
 * once; turning it on loads it.
 */
export interface WorkbenchEnabledRequest {
  enabled: boolean;
}

/**
 * The server events the workbench service publishes into the Project's members' streams.
 * The server's `ServerEvent` union carries these three members among the rest of the app's;
 * this is the workbench-shaped slice of it, typed locally so the service needs no import
 * from the Project's package.
 */
export type WorkbenchServerEvent =
  /** A load of a workbench's files has started (the watcher saw an edit, or a list or reload asked for it). */
  | { type: "workbench_building"; projectId: string; agentId: string; workbenchId: string }
  /**
   * A workbench of the Agent was (re)loaded — its folder changed, a reload was requested, or
   * a version was restored — or switched on or off, by its own switch or the Agent's.
   */
  | { type: "workbench_updated"; projectId: string; agentId: string; workbench: WorkbenchInfo }
  /** A workbench's folder is gone — removed from the Web App or deleted on disk. */
  | { type: "workbench_removed"; projectId: string; agentId: string; workbenchId: string };

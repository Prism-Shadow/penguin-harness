/**
 * The workbench routes' response shapes. The server's API contract module owns the public
 * DTOs; these are the same structures declared here so the routes need no import from the
 * server, and the server's contract module keeps the compile-time check that the two never
 * drift (see the server's workbenches route shim).
 */
import type {
  AppCenterLayout,
  AppCenterShortcut,
  AppCenterUnavailable,
  WorkbenchInfo,
} from "./workbench.js";

/** 201 of the workbench archive import: the workbench as its load left it (`error` set when the files do not load). */
export interface WorkbenchArchiveInstallResponse {
  workbench: WorkbenchInfo;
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

/** The workbench with its `showInSidebar` read back. */
export interface WorkbenchSidebarSetResponse {
  workbench: WorkbenchInfo;
}

/**
 * The desktop app's restore bridge, as the page sees it: `window.penguinWindow.restore`, which the
 * desktop shell's preload hands the main window (packages/desktop/src/preload.ts; the wire is
 * packages/desktop/src/restore-channel.ts, whose shapes these mirror — the page cannot import the
 * shell).
 *
 * Restoring replaces the whole data root while no server holds it, so no route of the server this
 * page talks to can do it: the shell shows the system's open and folder dialogs, reads the backup's
 * summary, stops its own server, restores, and starts the server again, and the page draws the
 * steps. A browser has no bridge, and neither has a window of an older desktop app: there the page
 * says to restore with the desktop app or `penguin restore` on the server's computer.
 */

export interface RestoreFailure {
  code: string;
  message: string;
}

export interface RestoreWorkspaceView {
  from: string;
  suggested: string | null;
  packed: boolean;
}

export interface RestorePlanView {
  createdAt: string;
  source: { os: string; arch: string; root: string; home: string };
  version: string;
  appVersion: string;
  versionDiffers: boolean;
  counts: { projects: number; agents: number; sessions: number };
  bytes: number;
  secrets: boolean;
  existing: "none" | "fresh" | "in_use";
  aside: string | null;
  root: string;
  workspaces: RestoreWorkspaceView[];
}

export type RestoreChoice =
  | { ok: true; file: string; plan: RestorePlanView }
  | { ok: false; file: string; error: RestoreFailure };

export interface RestoreStartRequest {
  passphrase?: string;
  skipSecrets?: boolean;
  map?: Record<string, string | null>;
}

export type RestoreStep = "unpack" | "secrets" | "paths" | "external" | "report" | "replace";

export type RestoreRunState =
  | { phase: "idle" }
  | { phase: "stopping" }
  | { phase: "restoring"; step: RestoreStep; bytesRead?: number; totalBytes?: number }
  | { phase: "starting" }
  | { phase: "done"; report: Record<string, unknown> }
  | { phase: "failed"; error: RestoreFailure };

export interface RestoreBridge {
  firstRun(): Promise<boolean>;
  chooseBackup(): Promise<RestoreChoice | null>;
  chooseFolder(request: { defaultPath?: string }): Promise<string | null>;
  start(request: RestoreStartRequest): void;
  state(): Promise<RestoreRunState>;
  reset(): void;
  onUpdate(listener: (state: RestoreRunState) => void): () => void;
}

/** The bridge, in the desktop app's main window; null anywhere else. */
export function restoreBridge(): RestoreBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { penguinWindow?: { restore?: Partial<RestoreBridge> } })
    .penguinWindow?.restore;
  return bridge !== undefined && typeof bridge.chooseBackup === "function"
    ? (bridge as RestoreBridge)
    : null;
}

/** The refusals that mean this app is older than the backup: the person updates, then restores. */
export function isTooNew(error: RestoreFailure): boolean {
  return error.code === "format_too_new" || error.code === "database_too_new";
}

/**
 * The restore steps' bridge to the desktop app: a typed client of the shell's generic shell-step
 * bridge, `window.penguinWindow.shellStep` (packages/desktop/src/preload.ts), whose shapes the
 * first half of this file restates — the page cannot import the shell.
 *
 * Restoring replaces the whole data root while no server holds it, so no route of the server this
 * page talks to can do it. The restore is this plugin's CLI command, `penguin backup restore`,
 * which declares itself a shell step; the shell runs it for the page:
 *
 * - choosing a backup is the shell's open dialog, which answers a token for the file (the page
 *   never names a path to read), then a dry run of the command on it, whose result is the plan;
 * - the restore is the command again on the same token, with the passphrase piped in and the
 *   shell's own server stopped around it; its events are where it stands, its result the report.
 *
 * A browser has no bridge, and neither has a window of an older desktop app: there the page says
 * to run `penguin backup restore` on the server's computer.
 */
import type {
  RestorePlanView,
  RestoreReportDto,
  RestoreStepEvent,
  RestoreStepName,
} from "../types";
import { S } from "./strings";

// ------------------------------------------------------------------ the shell's bridge, restated

/** A refusal or a failure: the command's error code (or the shell's), and its sentence. */
export interface ShellStepFailure {
  code: string;
  message: string;
}

/** Where the shell's step stands. */
export type ShellStepState =
  | { phase: "idle" }
  | { phase: "stopping" }
  | { phase: "running"; event?: unknown }
  | { phase: "starting" }
  | { phase: "done"; result: unknown }
  | { phase: "failed"; error: ShellStepFailure };

export interface ShellStepBridge {
  chooseFile(req: {
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<{ token: string; name: string; bytes: number } | null>;
  chooseFolder(req: { defaultPath?: string }): Promise<string | null>;
  run(req: {
    command: string;
    file?: string;
    args?: string[];
    input?: string;
    stopServer?: boolean;
  }): void;
  state(): Promise<ShellStepState>;
  reset(): void;
  onUpdate(listener: (state: ShellStepState) => void): () => void;
}

// ------------------------------------------------------------------ the restore steps' bridge

export type RestoreFailure = ShellStepFailure;

/** The chosen file and its plan, or why this build will not restore it. `file` is its name. */
export type RestoreChoice =
  | { ok: true; file: string; plan: RestorePlanView }
  | { ok: false; file: string; error: RestoreFailure };

export interface RestoreStartRequest {
  passphrase?: string;
  skipSecrets?: boolean;
  map?: Record<string, string | null>;
}

export type RestoreStep = RestoreStepName;

/**
 * Where a restore stands. `stopping` and `starting` are the app's own server going down and coming
 * back; `done` carries the report and lasts until `reset`, so a page the shell loads afresh on the
 * restored data root still shows it.
 */
export type RestoreRunState =
  | { phase: "idle" }
  | { phase: "stopping" }
  | { phase: "restoring"; step: RestoreStep; bytesRead?: number; totalBytes?: number }
  | { phase: "starting" }
  | { phase: "done"; report: RestoreReportDto }
  | { phase: "failed"; error: RestoreFailure };

export interface RestoreBridge {
  chooseBackup(): Promise<RestoreChoice | null>;
  chooseFolder(request: { defaultPath?: string }): Promise<string | null>;
  start(request: RestoreStartRequest): void;
  state(): Promise<RestoreRunState>;
  reset(): void;
  onUpdate(listener: (state: RestoreRunState) => void): () => void;
}

/** The plugin's shell step. */
const COMMAND = "backup restore";

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object";

function stepEventOf(event: unknown): RestoreStepEvent | null {
  return isObject(event) && typeof event.step === "string"
    ? (event as unknown as RestoreStepEvent)
    : null;
}

/** The shell's state as the restore steps read it. A dry run's end is no restore's: idle. */
export function runStateOf(state: ShellStepState): RestoreRunState {
  switch (state.phase) {
    case "stopping":
    case "starting":
    case "idle":
      return { phase: state.phase };
    case "running": {
      const event = stepEventOf(state.event);
      return event === null
        ? { phase: "restoring", step: "unpack" }
        : { phase: "restoring", ...event };
    }
    case "done":
      return isObject(state.result) && isObject(state.result.report)
        ? { phase: "done", report: state.result.report as unknown as RestoreReportDto }
        : { phase: "idle" };
    case "failed":
      return { phase: "failed", error: state.error };
  }
}

/** The command line's arguments for a restore request (the file is the shell's token). */
export function restoreArgs(req: RestoreStartRequest): string[] {
  const args: string[] = [];
  for (const [from, to] of Object.entries(req.map ?? {})) args.push("--map", `${from}=${to ?? ""}`);
  if (req.skipSecrets === true) args.push("--no-secrets");
  // The page asked before it starts the restore: what is there now is kept aside.
  args.push("--yes");
  return args;
}

/** Runs one step on `shell` and waits for its end. */
function runToEnd(
  shell: ShellStepBridge,
  req: Parameters<ShellStepBridge["run"]>[0],
): Promise<Extract<ShellStepState, { phase: "done" | "failed" }>> {
  return new Promise((resolve) => {
    const off = shell.onUpdate((state) => {
      if (state.phase !== "done" && state.phase !== "failed") return;
      off();
      resolve(state);
    });
    shell.run(req);
  });
}

/** The restore steps over the shell's bridge. */
export function restoreBridgeOver(shell: ShellStepBridge): RestoreBridge {
  /** The token of the file whose plan was shown: the only one `start` restores. */
  let token: string | null = null;
  const listeners = new Set<(state: RestoreRunState) => void>();
  const tell = (state: RestoreRunState) => {
    for (const listener of listeners) listener(state);
  };
  return {
    chooseBackup: async () => {
      const picked = await shell.chooseFile({
        filters: [{ name: S.backup.wizard.backupFiles, extensions: ["gz", "tgz"] }],
      });
      if (picked === null) return null;
      token = null;
      const end = await runToEnd(shell, {
        command: COMMAND,
        file: picked.token,
        args: ["--dry-run"],
      });
      shell.reset();
      if (end.phase === "done" && isObject(end.result) && isObject(end.result.plan)) {
        token = picked.token;
        return { ok: true, file: picked.name, plan: end.result.plan as unknown as RestorePlanView };
      }
      const error = end.phase === "failed" ? end.error : { code: "not_a_backup", message: "" };
      return { ok: false, file: picked.name, error };
    },
    chooseFolder: (request) => shell.chooseFolder(request),
    start: (request) => {
      if (token === null) {
        tell({ phase: "failed", error: { code: "no_backup_chosen", message: "" } });
        return;
      }
      shell.run({
        command: COMMAND,
        file: token,
        args: restoreArgs(request),
        ...(request.passphrase !== undefined ? { input: request.passphrase } : {}),
        stopServer: true,
      });
    },
    state: async () => runStateOf(await shell.state()),
    reset: () => {
      token = null;
      shell.reset();
    },
    onUpdate: (listener) => {
      listeners.add(listener);
      const off = shell.onUpdate((state) => listener(runStateOf(state)));
      return () => {
        listeners.delete(listener);
        off();
      };
    },
  };
}

/** The shell's bridge, in the desktop app's main window; null anywhere else. */
export function shellStepBridge(): ShellStepBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { penguinWindow?: { shellStep?: Partial<ShellStepBridge> } })
    .penguinWindow?.shellStep;
  return bridge !== undefined && typeof bridge.run === "function"
    ? (bridge as ShellStepBridge)
    : null;
}

/** The restore steps' bridge, in the desktop app's main window; null anywhere else. */
export function restoreBridge(): RestoreBridge | null {
  const shell = shellStepBridge();
  return shell === null ? null : restoreBridgeOver(shell);
}

/** The refusals that mean this app is older than the backup: the person updates, then restores. */
export function isTooNew(error: RestoreFailure): boolean {
  return error.code === "format_too_new" || error.code === "database_too_new";
}

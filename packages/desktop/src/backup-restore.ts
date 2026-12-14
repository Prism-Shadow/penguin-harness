/**
 * The main process's end of the restore bridge (restore-channel.ts, preload.ts): restoring a data
 * root from a backup in the desktop app (PRFC-0049).
 *
 * Restoring replaces the whole data root while no server holds it, so it is never a route of the
 * server the page talks to. The page (the backup plugin's web half) draws every step — choose a
 * file, the summary, the passphrase, the path mapping, the confirmation, the progress, the
 * report — and this process does what only it can:
 *
 * - `chooseBackup`: the system's open dialog, then the backup's summary and plan, read while the
 *   app's own server still runs (the preview passes over it). The file the dialog returned is the
 *   only one `start` restores: no path ever comes from the page.
 * - `chooseFolder`: the system's folder dialog (a Workspace's new place, the backup's folder).
 * - `start`: stop the app's own server, restore, start the server again and sign the window in,
 *   then load the app root afresh — the restored data root is a new instance. A failure starts
 *   the server again too, and leaves the page as it is: nothing was replaced. A server the app
 *   did not start holds the root, so the app cannot stop it: the person is told to.
 * - `state` and `update`: where a restore stands, asked or pushed, throttled while it moves.
 * - `reset`: forget the chosen file and a finished run, and remove a failed run's staging folder
 *   (a wrong passphrase keeps it, so the next try resumes after the unpack).
 * - `firstRun`: whether this launch found a data root with no conversation in it, decided before
 *   the server started (main.ts); the page offers the restore on such a first run.
 *
 * Only the main window's own page is heard. Pure: Electron, the restore API, the files and the
 * server's lifecycle are handed in (main.ts), so it runs under plain vitest with fakes.
 */
import type {
  RestorePlan,
  RestoreProgress,
  RestoreReport,
} from "@prismshadow/penguin-server/restore";
import { RESTORE_CHANNEL } from "./restore-channel.js";
import type {
  RestoreChoice,
  RestoreFailure,
  RestoreFolderRequest,
  RestorePlanView,
  RestoreRunState,
  RestoreStartRequest,
} from "./restore-channel.js";
import type { TrayLocale } from "./tray-menu.js";

export { RESTORE_CHANNEL };

/** An IPC message's event, as far as the bridge reads it. */
export interface RestoreIpcEvent {
  sender: unknown;
}

/** The part of `ipcMain` the bridge registers on. */
export interface RestoreIpc {
  on(channel: string, listener: (event: RestoreIpcEvent, ...args: unknown[]) => void): unknown;
  handle(
    channel: string,
    listener: (event: RestoreIpcEvent, ...args: unknown[]) => unknown,
  ): unknown;
}

/** The part of the main window used here. */
export interface RestoreWindow {
  readonly webContents: { send(channel: string, ...args: unknown[]): void };
  isDestroyed(): boolean;
  loadURL(url: string): Promise<unknown>;
}

/** The options of Electron's open dialog this sets. */
export interface RestoreDialogOptions {
  title: string;
  buttonLabel: string;
  defaultPath?: string;
  properties: Array<"openFile" | "openDirectory" | "createDirectory">;
  filters?: Array<{ name: string; extensions: string[] }>;
}

/** The system's dialogs: Electron's `dialog.showOpenDialog`, over the main window. */
export interface RestoreDialogs {
  showOpenDialog(
    options: RestoreDialogOptions,
  ): Promise<{ canceled: boolean; filePaths: string[] }>;
}

/** `@prismshadow/penguin-server/restore`, as far as the bridge uses it. */
export interface RestoreApi {
  previewBackupRestore(opts: {
    archive: string;
    root: string;
    stopping?: number;
  }): Promise<RestorePlan>;
  restoreBackup(opts: {
    archive: string;
    root: string;
    passphrase?: string;
    skipSecrets?: boolean;
    map?: Readonly<Record<string, string | null>>;
    onProgress?: (progress: RestoreProgress) => void;
    log?: (line: string) => void;
  }): Promise<RestoreReport>;
  stagingDir(root: string): string;
}

/** The files the bridge reads and removes. */
export interface RestoreFiles {
  size(file: string): Promise<number>;
  exists(file: string): boolean;
  /** Removes a folder and everything in it; a missing one is no error. */
  removeDir(dir: string): Promise<void>;
  home(): string;
}

/** The app's server, as main.ts runs it. */
export interface RestoreServerControl {
  /** The pid of the server this app started, while it runs; null when the root's server is another's. */
  ownServerPid(): number | null;
  /**
   * Holds off everything that would bring a server back on its own — relinking, restarting the
   * server after it exits, an update's swap — while `on`.
   */
  setRestoring(on: boolean): void;
  /** Closes the link and stops the app's own server; resolves once it is gone. */
  stopOwnServer(): Promise<void>;
  /** Chooses a server again (starting the app's own) and signs the window in; its origin. */
  startServer(): Promise<string | null>;
}

export interface BackupRestoreDeps {
  ipc: RestoreIpc;
  currentWindow: () => RestoreWindow | null;
  dialogs: RestoreDialogs;
  api: RestoreApi;
  files: RestoreFiles;
  server: RestoreServerControl;
  /** The data root this app owns; null until boot resolves it. */
  root: () => string | null;
  /** Whether this launch found a data root with no conversation in it. */
  firstRun: () => boolean;
  appVersion: string;
  locale: () => TrayLocale;
  log: (line: string) => void;
  now?: () => number;
}

/** The fastest a moving restore is reported to the page; a new step is reported at once. */
const UPDATE_EVERY_MS = 250;

const LABELS: Record<
  TrayLocale,
  { chooseBackup: string; chooseFolder: string; backups: string; allFiles: string; choose: string }
> = {
  zh: {
    chooseBackup: "选择备份文件",
    chooseFolder: "选择文件夹",
    backups: "备份文件",
    allFiles: "所有文件",
    choose: "选择",
  },
  en: {
    chooseBackup: "Choose a backup",
    chooseFolder: "Choose a folder",
    backups: "Backups",
    allFiles: "All files",
    choose: "Choose",
  },
};

/** A RestoreError from the restore API (core's class, which may come from another bundle). */
function restoreErrorCode(err: unknown): string | null {
  if (!(err instanceof Error) || err.name !== "RestoreError") return null;
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The failure a thrown error is to the page: a RestoreError's code, else `fallback`. */
function failureOf(err: unknown, fallback: string): RestoreFailure {
  return { code: restoreErrorCode(err) ?? fallback, message: messageOf(err) };
}

/** The start request's fields the page may set, each kept only when well-formed. */
function startRequest(value: unknown): RestoreStartRequest {
  if (value === null || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  const req: RestoreStartRequest = {};
  if (typeof raw.passphrase === "string") req.passphrase = raw.passphrase;
  if (raw.skipSecrets === true) req.skipSecrets = true;
  if (raw.map !== null && typeof raw.map === "object" && !Array.isArray(raw.map)) {
    const map: Record<string, string | null> = {};
    for (const [from, to] of Object.entries(raw.map as Record<string, unknown>)) {
      if (typeof to === "string" || to === null) map[from] = to;
    }
    req.map = map;
  }
  return req;
}

function folderRequest(value: unknown): RestoreFolderRequest {
  if (value === null || typeof value !== "object") return {};
  const defaultPath = (value as Record<string, unknown>).defaultPath;
  return typeof defaultPath === "string" && defaultPath !== "" ? { defaultPath } : {};
}

/** The plan as the page shows it. */
function planView(
  plan: RestorePlan,
  extra: { bytes: number; root: string; appVersion: string },
): RestorePlanView {
  const { manifest } = plan;
  return {
    createdAt: manifest.createdAt,
    source: {
      os: manifest.source.os,
      arch: manifest.source.arch,
      root: manifest.source.root,
      home: manifest.source.home,
    },
    version: manifest.app.version,
    appVersion: extra.appVersion,
    versionDiffers: plan.versionDiffers,
    counts: {
      projects: manifest.counts.projects,
      agents: manifest.counts.agents,
      sessions: manifest.counts.sessions,
    },
    bytes: extra.bytes,
    secrets: manifest.contents.secrets === "encrypted",
    existing: plan.existing,
    aside: plan.aside,
    root: extra.root,
    workspaces: plan.workspaces.map((w) => ({
      from: w.from,
      suggested: w.suggested,
      packed: w.packed,
    })),
  };
}

/** Registers the bridge's handlers, once for the app's life. */
export function installBackupRestore(deps: BackupRestoreDeps): void {
  const now = deps.now ?? Date.now;
  const log = (line: string): void => deps.log(`[shell] restore: ${line}`);
  /** The file the open dialog returned and whose plan was shown; the only one `start` restores. */
  let chosen: string | null = null;
  let running = false;
  let state: RestoreRunState = { phase: "idle" };
  let lastSent = 0;

  const ownWindow = (event: RestoreIpcEvent): RestoreWindow | null => {
    const target = deps.currentWindow();
    if (target === null || target.isDestroyed()) return null;
    if (event.sender !== target.webContents) {
      deps.log("[shell] refused a restore message from a page other than the main window's");
      return null;
    }
    return target;
  };

  const setState = (next: RestoreRunState, force = true): void => {
    state = next;
    const at = now();
    if (!force && at - lastSent < UPDATE_EVERY_MS) return;
    lastSent = at;
    const target = deps.currentWindow();
    if (target !== null && !target.isDestroyed()) {
      target.webContents.send(RESTORE_CHANNEL.update, state);
    }
  };

  const onProgress = (progress: RestoreProgress): void => {
    const stepChanged = state.phase !== "restoring" || state.step !== progress.step;
    setState(
      {
        phase: "restoring",
        step: progress.step,
        ...(progress.bytesRead !== undefined ? { bytesRead: progress.bytesRead } : {}),
        ...(progress.totalBytes !== undefined ? { totalBytes: progress.totalBytes } : {}),
      },
      stepChanged,
    );
  };

  const chooseBackup = async (): Promise<RestoreChoice | null> => {
    const root = deps.root();
    if (root === null || running) return null;
    const labels = LABELS[deps.locale()];
    const answer = await deps.dialogs.showOpenDialog({
      title: labels.chooseBackup,
      buttonLabel: labels.choose,
      defaultPath: deps.files.home(),
      properties: ["openFile"],
      filters: [
        { name: labels.backups, extensions: ["gz", "tgz"] },
        { name: labels.allFiles, extensions: ["*"] },
      ],
    });
    const file = answer.filePaths[0];
    if (answer.canceled || file === undefined) return null;
    chosen = null;
    log(`chose ${file}`);
    try {
      const stopping = deps.server.ownServerPid();
      const plan = await deps.api.previewBackupRestore({
        archive: file,
        root,
        ...(stopping !== null ? { stopping } : {}),
      });
      const bytes = await deps.files.size(file);
      chosen = file;
      return { ok: true, file, plan: planView(plan, { bytes, root, appVersion: deps.appVersion }) };
    } catch (err) {
      const error = failureOf(err, "not_a_backup");
      log(`will not restore ${file}: ${error.code}`);
      return { ok: false, file, error };
    }
  };

  const chooseFolder = async (req: RestoreFolderRequest): Promise<string | null> => {
    const labels = LABELS[deps.locale()];
    const defaultPath =
      req.defaultPath !== undefined && deps.files.exists(req.defaultPath)
        ? req.defaultPath
        : deps.files.home();
    const answer = await deps.dialogs.showOpenDialog({
      title: labels.chooseFolder,
      buttonLabel: labels.choose,
      defaultPath,
      properties: ["openDirectory", "createDirectory"],
    });
    const folder = answer.filePaths[0];
    return answer.canceled || folder === undefined ? null : folder;
  };

  const refuse = (failure: RestoreFailure): void => {
    log(`refused: ${failure.code}`);
    setState({ phase: "failed", error: failure });
  };

  const start = async (req: RestoreStartRequest): Promise<void> => {
    if (running) {
      // The run under way keeps its state: a second start must not report it as failed.
      log("refused: a restore is already under way");
      return;
    }
    const root = deps.root();
    const archive = chosen;
    if (root === null || archive === null) {
      refuse({ code: "failed", message: "Choose a backup to restore first." });
      return;
    }
    if (deps.server.ownServerPid() === null) {
      refuse({
        code: "server_holds_root",
        message:
          `A PenguinHarness server this app did not start is running on ${root}. Stop that ` +
          `server first, then restore again. Nothing was changed.`,
      });
      return;
    }
    running = true;
    log(`restoring ${archive} into ${root}`);
    let report: RestoreReport | null = null;
    let failure: RestoreFailure | null = null;
    setState({ phase: "stopping" });
    deps.server.setRestoring(true);
    try {
      await deps.server.stopOwnServer();
      log("the app's server is stopped");
      setState({ phase: "restoring", step: "unpack" });
      report = await deps.api.restoreBackup({
        archive,
        root,
        ...(req.passphrase !== undefined ? { passphrase: req.passphrase } : {}),
        ...(req.skipSecrets === true ? { skipSecrets: true } : {}),
        ...(req.map !== undefined ? { map: req.map } : {}),
        onProgress,
        log,
      });
    } catch (err) {
      failure = failureOf(err, "failed");
      log(`failed: ${failure.code}: ${failure.message}`);
    }
    setState({ phase: "starting" });
    deps.server.setRestoring(false);
    let origin: string | null = null;
    try {
      origin = await deps.server.startServer();
    } catch (err) {
      log(`the server did not start again: ${messageOf(err)}`);
      failure ??= failureOf(err, "failed");
    }
    running = false;
    if (failure !== null || report === null) {
      setState({ phase: "failed", error: failure ?? { code: "failed", message: "" } });
      return;
    }
    chosen = null;
    log("done");
    // The restored data root is a new instance: the page boots afresh on it.
    const target = deps.currentWindow();
    if (origin !== null && target !== null && !target.isDestroyed()) {
      target.loadURL(`${origin}/`).catch((err: unknown) => {
        log(`the window did not load the app again: ${messageOf(err)}`);
      });
    }
    setState({ phase: "done", report: { ...report } });
  };

  const reset = async (): Promise<void> => {
    if (running) {
      log("ignored a reset while a restore is under way");
      return;
    }
    chosen = null;
    if (state.phase === "done" || state.phase === "failed") setState({ phase: "idle" });
    const root = deps.root();
    if (root === null) return;
    try {
      await deps.files.removeDir(deps.api.stagingDir(root));
    } catch (err) {
      log(`could not remove the staging folder: ${messageOf(err)}`);
    }
  };

  deps.ipc.handle(RESTORE_CHANNEL.firstRun, (event) =>
    ownWindow(event) === null ? false : deps.firstRun(),
  );
  deps.ipc.handle(RESTORE_CHANNEL.chooseBackup, (event) =>
    ownWindow(event) === null ? null : chooseBackup(),
  );
  deps.ipc.handle(RESTORE_CHANNEL.chooseFolder, (event, req) =>
    ownWindow(event) === null ? null : chooseFolder(folderRequest(req)),
  );
  deps.ipc.handle(RESTORE_CHANNEL.state, (event) =>
    ownWindow(event) === null ? { phase: "idle" } : state,
  );
  deps.ipc.on(RESTORE_CHANNEL.start, (event, req) => {
    if (ownWindow(event) !== null) void start(startRequest(req));
  });
  deps.ipc.on(RESTORE_CHANNEL.reset, (event) => {
    if (ownWindow(event) !== null) void reset();
  });
}

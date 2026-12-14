/**
 * The restore bridge's main-process end (backup-restore.ts): restoring the data root from a backup
 * in the desktop app, driven by the main window's page.
 *
 * - Given the person picks a backup in the open dialog, the page gets its summary and plan, read
 *   past the app's own server, with the file's size, this computer's data root and the app's
 *   version; a backup this build will not restore comes back as its refusal's code, anything else
 *   unreadable as `not_a_backup`; a cancelled dialog is no answer at all.
 * - Given a chosen backup, start stops the app's own server before restoring, restores that file
 *   whatever the page sends, starts the server again, loads the app afresh in the window and ends
 *   `done` with the report; nothing brings a server back on its own meanwhile.
 * - Given the restore fails, the server starts again, the page is left as it is, and the run ends
 *   `failed` with the restore's code; a wrong passphrase keeps the staging folder, and reset
 *   removes it and forgets the chosen backup.
 * - Given nothing chosen, a restore already under way, or a server the app did not start, start
 *   is refused and nothing is stopped.
 * - Progress reaches the page at most four times a second, and a new step at once.
 * - The folder dialog opens where the page asks, or in the home folder when that place is gone.
 * - Given a message from another page, nothing is shown, chosen, started or reset.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RestoreError } from "@prismshadow/penguin-server/restore";
import type {
  BackupManifest,
  RestorePlan,
  RestoreProgress,
  RestoreReport,
} from "@prismshadow/penguin-server/restore";
import { RESTORE_CHANNEL, installBackupRestore } from "../src/backup-restore.js";
import type { RestoreApi, RestoreDialogOptions, RestoreIpcEvent } from "../src/backup-restore.js";
import type { RestoreChoice, RestoreRunState } from "../src/restore-channel.js";

const ROOT = path.join("/home", "bob", ".penguin", "data");
const HOME = path.join("/home", "bob");
const BACKUP = path.join(HOME, "Downloads", "penguin-backup.tar.gz");
const ORIGIN = "http://localhost:7364";
const OWN_PID = 4242;

const manifest: BackupManifest = {
  format: 1,
  createdAt: "2026-12-01T10:00:00.000Z",
  app: { version: "0.2.21", webDbMigrations: [] },
  source: {
    os: "win32",
    arch: "x64",
    root: "C:\\Users\\alice\\.penguin\\data",
    home: "C:\\Users\\alice",
    installId: null,
  },
  contents: {
    secrets: "encrypted",
    external: [{ n: 0, path: "C:\\Users\\alice\\code\\app" }],
    logs: false,
    workspaces: ["C:\\Users\\alice\\code\\app"],
    secretPlaces: [],
  },
  counts: { projects: 2, agents: 3, sessions: 14, estimatedBytes: 1000 },
  runningSessions: [],
  plugins: [],
};

const plan: RestorePlan = {
  manifest,
  existing: "fresh",
  aside: `${ROOT}.before-restore-20261214-120000`,
  workspaces: [
    {
      from: "C:\\Users\\alice\\code\\app",
      suggested: path.join(HOME, "code", "app"),
      packed: true,
    },
  ],
  versionDiffers: true,
  source: "win32",
  target: "posix",
};

const report = {
  restoredAt: "2026-12-14T12:00:00.000Z",
  archive: BACKUP,
  counts: { projects: 2, agents: 3, sessions: 14 },
  secrets: "restored",
} as unknown as RestoreReport;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets every pending promise callback run. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

interface WorldOptions {
  /** The answer of the next open dialogs, in order; null is a cancel. */
  picks?: Array<string | null>;
  /** The root's server is another's: the app runs none of its own. */
  othersServer?: boolean;
  preview?: () => Promise<RestorePlan>;
  restore?: (opts: Parameters<RestoreApi["restoreBackup"]>[0]) => Promise<RestoreReport>;
  existing?: string[];
}

function world(opts: WorldOptions = {}) {
  let clock = 0;
  const picks = [...(opts.picks ?? [BACKUP])];
  /** What happened across every boundary, in order. */
  const events: string[] = [];
  const sent: RestoreRunState[] = [];
  const dialogs: RestoreDialogOptions[] = [];
  const previews: Array<Parameters<RestoreApi["previewBackupRestore"]>[0]> = [];
  const restores: Array<Parameters<RestoreApi["restoreBackup"]>[0]> = [];
  const removed: string[] = [];
  const log: string[] = [];
  let restoring = false;
  let ownPid: number | null = opts.othersServer === true ? null : OWN_PID;

  const on = new Map<string, (event: RestoreIpcEvent, ...args: unknown[]) => void>();
  const handle = new Map<string, (event: RestoreIpcEvent, ...args: unknown[]) => unknown>();
  const webContents = {
    send: (channel: string, state: RestoreRunState) => {
      if (channel === RESTORE_CHANNEL.update) sent.push(state);
    },
  };
  const window = {
    webContents,
    isDestroyed: () => false,
    loadURL: async (url: string) => {
      events.push(`load ${url}`);
    },
  };

  installBackupRestore({
    ipc: {
      on: (channel, fn) => on.set(channel, fn),
      handle: (channel, fn) => handle.set(channel, fn),
    },
    currentWindow: () => window,
    dialogs: {
      showOpenDialog: async (options) => {
        dialogs.push(options);
        const pick = picks.shift() ?? null;
        return pick === null
          ? { canceled: true, filePaths: [] }
          : { canceled: false, filePaths: [pick] };
      },
    },
    api: {
      previewBackupRestore: async (args) => {
        previews.push(args);
        return opts.preview !== undefined ? opts.preview() : plan;
      },
      restoreBackup: async (args) => {
        restores.push(args);
        events.push(`restore ${args.archive}${restoring ? " (guarded)" : ""}`);
        if (opts.restore !== undefined) return opts.restore(args);
        args.onProgress?.({ step: "unpack", bytesRead: 10, totalBytes: 100 });
        args.onProgress?.({ step: "replace" });
        return report;
      },
      stagingDir: (root) => `${root}.restoring`,
    },
    files: {
      size: async () => 123_456,
      exists: (file) => (opts.existing ?? []).includes(file),
      removeDir: async (dir) => {
        removed.push(dir);
      },
      home: () => HOME,
    },
    server: {
      ownServerPid: () => ownPid,
      setRestoring: (value) => {
        restoring = value;
        events.push(value ? "guard on" : "guard off");
      },
      stopOwnServer: async () => {
        events.push("stop server");
        ownPid = null;
      },
      startServer: async () => {
        events.push("start server");
        ownPid = OWN_PID + 1;
        return ORIGIN;
      },
    },
    root: () => ROOT,
    firstRun: () => true,
    appVersion: "0.2.22",
    locale: () => "en",
    log: (line) => log.push(line),
    now: () => clock,
  });

  const page: RestoreIpcEvent = { sender: webContents };
  const stranger: RestoreIpcEvent = { sender: {} };
  return {
    events,
    sent,
    dialogs,
    previews,
    restores,
    removed,
    log,
    page,
    stranger,
    pass: (ms: number) => {
      clock += ms;
    },
    firstRun: (from = page) => handle.get(RESTORE_CHANNEL.firstRun)!(from),
    chooseBackup: (from = page) =>
      handle.get(RESTORE_CHANNEL.chooseBackup)!(from) as Promise<RestoreChoice | null> | null,
    chooseFolder: (req: unknown, from = page) =>
      handle.get(RESTORE_CHANNEL.chooseFolder)!(from, req) as Promise<string | null> | null,
    state: (from = page) => handle.get(RESTORE_CHANNEL.state)!(from) as RestoreRunState,
    start: (req: unknown = {}, from = page) => on.get(RESTORE_CHANNEL.start)!(from, req),
    reset: (from = page) => on.get(RESTORE_CHANNEL.reset)!(from),
    /** Waits until the run has ended, done or failed. */
    finished: async () => {
      for (let i = 0; i < 50; i++) {
        const phase = sent.at(-1)?.phase;
        if (phase === "done" || phase === "failed") return;
        await settle();
      }
      throw new Error("the restore did not finish");
    },
  };
}

describe("the shell's restore from a backup", () => {
  it("shows the chosen backup's summary, read past the app's own server", async () => {
    const w = world();
    const choice = await w.chooseBackup();

    expect(w.dialogs[0]?.properties).toEqual(["openFile"]);
    expect(w.previews).toEqual([{ archive: BACKUP, root: ROOT, stopping: OWN_PID }]);
    expect(choice).toEqual({
      ok: true,
      file: BACKUP,
      plan: {
        createdAt: manifest.createdAt,
        source: {
          os: "win32",
          arch: "x64",
          root: manifest.source.root,
          home: manifest.source.home,
        },
        version: "0.2.21",
        appVersion: "0.2.22",
        versionDiffers: true,
        counts: { projects: 2, agents: 3, sessions: 14 },
        bytes: 123_456,
        secrets: true,
        existing: "fresh",
        aside: plan.aside,
        root: ROOT,
        workspaces: plan.workspaces,
      },
    });
  });

  it("answers a backup this build will not restore with the refusal's code, anything unreadable as not_a_backup", async () => {
    const tooNew = world({
      preview: async () => {
        throw new RestoreError("database_too_new", "Update this computer first.");
      },
    });
    expect(await tooNew.chooseBackup()).toEqual({
      ok: false,
      file: BACKUP,
      error: { code: "database_too_new", message: "Update this computer first." },
    });

    const garbage = world({
      preview: async () => {
        throw new Error("unexpected end of file");
      },
    });
    expect(await garbage.chooseBackup()).toMatchObject({
      ok: false,
      error: { code: "not_a_backup", message: "unexpected end of file" },
    });
    // A refused backup is not one start will restore.
    garbage.start();
    await garbage.finished();
    expect(garbage.restores).toEqual([]);
  });

  it("answers a cancelled open dialog with nothing", async () => {
    const w = world({ picks: [null] });
    expect(await w.chooseBackup()).toBeNull();
    expect(w.previews).toEqual([]);
  });

  it("stops the app's own server, restores the chosen file whatever the page sends, starts the server again and loads the app afresh", async () => {
    const w = world();
    await w.chooseBackup();
    w.start({
      archive: "/somewhere/else.tar.gz",
      passphrase: "correct horse",
      map: { "C:\\Users\\alice\\code\\app": path.join(HOME, "app"), bad: 3 },
    });
    await w.finished();

    expect(w.events).toEqual([
      "guard on",
      "stop server",
      `restore ${BACKUP} (guarded)`,
      "guard off",
      "start server",
      `load ${ORIGIN}/`,
    ]);
    expect(w.restores[0]).toMatchObject({
      archive: BACKUP,
      root: ROOT,
      passphrase: "correct horse",
      map: { "C:\\Users\\alice\\code\\app": path.join(HOME, "app") },
    });
    expect(w.sent.map((s) => s.phase)).toEqual([
      "stopping",
      "restoring",
      "restoring",
      "starting",
      "done",
    ]);
    expect(w.state()).toEqual({ phase: "done", report: { ...report } });
    expect(w.log.join("\n")).not.toContain("correct horse");
  });

  it("starts the server again after a failure, leaves the page as it is, and keeps a wrong passphrase's staging until reset", async () => {
    const w = world({
      restore: async () => {
        throw new RestoreError("wrong_passphrase", "The passphrase does not open the secrets.");
      },
    });
    await w.chooseBackup();
    w.start({ passphrase: "wrong" });
    await w.finished();

    expect(w.events).toEqual([
      "guard on",
      "stop server",
      `restore ${BACKUP} (guarded)`,
      "guard off",
      "start server",
    ]);
    expect(w.state()).toEqual({
      phase: "failed",
      error: { code: "wrong_passphrase", message: "The passphrase does not open the secrets." },
    });
    expect(w.removed).toEqual([]);

    w.reset();
    await settle();
    expect(w.removed).toEqual([`${ROOT}.restoring`]);
    expect(w.state()).toEqual({ phase: "idle" });
    // The chosen backup is forgotten with it.
    w.start();
    await w.finished();
    expect(w.restores).toHaveLength(1);
  });

  it("ends a failure that is not the restore's own as failed", async () => {
    const w = world({
      restore: async () => {
        throw new Error("disk full");
      },
    });
    await w.chooseBackup();
    w.start();
    await w.finished();
    expect(w.state()).toEqual({ phase: "failed", error: { code: "failed", message: "disk full" } });
  });

  it("refuses to start with nothing chosen", async () => {
    const w = world();
    w.start();
    await w.finished();
    expect(w.state()).toMatchObject({ phase: "failed", error: { code: "failed" } });
    expect(w.events).toEqual([]);
  });

  it("refuses to start on a server the app did not start, stopping nothing", async () => {
    const w = world({ othersServer: true });
    await w.chooseBackup();
    w.start();
    await w.finished();
    expect(w.state()).toMatchObject({ phase: "failed", error: { code: "server_holds_root" } });
    expect(w.events).toEqual([]);
  });

  it("refuses a second start while a restore is under way, and the first runs on", async () => {
    const gate = deferred<RestoreReport>();
    const w = world({ restore: () => gate.promise });
    await w.chooseBackup();
    w.start();
    await settle();
    w.start();
    await settle();
    expect(w.state()).toMatchObject({ phase: "restoring" });

    gate.resolve(report);
    await w.finished();
    expect(w.restores).toHaveLength(1);
    expect(w.events.filter((e) => e === "stop server")).toHaveLength(1);
    expect(w.state()).toMatchObject({ phase: "done" });
  });

  it("tells the page about progress at most four times a second, and about a new step at once", async () => {
    let progress: ((p: RestoreProgress) => void) | undefined;
    const gate = deferred<RestoreReport>();
    const w = world({
      restore: (args) => {
        progress = args.onProgress;
        return gate.promise;
      },
    });
    await w.chooseBackup();
    w.start();
    await settle();
    const before = w.sent.length;

    progress!({ step: "unpack", bytesRead: 10, totalBytes: 100 });
    progress!({ step: "unpack", bytesRead: 20, totalBytes: 100 });
    expect(w.sent.length).toBe(before);
    w.pass(250);
    progress!({ step: "unpack", bytesRead: 30, totalBytes: 100 });
    progress!({ step: "secrets" });
    expect(w.sent.slice(before)).toEqual([
      { phase: "restoring", step: "unpack", bytesRead: 30, totalBytes: 100 },
      { phase: "restoring", step: "secrets" },
    ]);

    gate.resolve(report);
    await w.finished();
  });

  it("opens the folder dialog where the page asks, or in the home folder when that place is gone", async () => {
    const kept = path.join(HOME, "code");
    const w = world({ picks: [kept, null], existing: [kept] });
    expect(await w.chooseFolder({ defaultPath: kept })).toBe(kept);
    expect(w.dialogs[0]).toMatchObject({
      defaultPath: kept,
      properties: ["openDirectory", "createDirectory"],
    });

    expect(await w.chooseFolder({ defaultPath: path.join(HOME, "gone") })).toBeNull();
    expect(w.dialogs[1]?.defaultPath).toBe(HOME);
  });

  it("tells the page whether this launch is a first run", () => {
    const w = world();
    expect(w.firstRun()).toBe(true);
  });

  it("ignores a message from another page", async () => {
    const w = world();
    expect(w.firstRun(w.stranger)).toBe(false);
    expect(await w.chooseBackup(w.stranger)).toBeNull();
    expect(await w.chooseFolder({}, w.stranger)).toBeNull();
    expect(w.dialogs).toEqual([]);

    await w.chooseBackup();
    w.start({}, w.stranger);
    w.reset(w.stranger);
    await settle();
    expect(w.events).toEqual([]);
    expect(w.removed).toEqual([]);
    expect(w.sent).toEqual([]);
    expect(w.log.some((line) => line.includes("other than the main window"))).toBe(true);
  });
});

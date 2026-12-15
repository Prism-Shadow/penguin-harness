/**
 * Backup & move's demo (`/api/admin/backup*`, the backup plugin's routes): what a backup of the
 * demo's data root would hold, a backup that runs for a few seconds, the first-run notice's
 * dismissal, automatic backups turned on with yesterday's backup written and today's next, and the
 * state a restore left — a report with schedules and bots still held at boot, and two data roots
 * moved aside — built once per demo store, on first use, and kept beside it.
 *
 * The demo is not the desktop shell: a file manager cannot show anything, and there is no backup
 * file to download. A backup's progress is read from the clock (the page reads the status when it
 * opens; the demo sends no events), and it ends written into the folder asked for.
 */
import type {
  AdminRestoreResponse,
  BackupEvery,
  BackupJob,
  BackupMeasureResponse,
  BackupScheduleStatus,
  BackupStatus,
} from "@penguinharness/backup/types";
import type { DemoStore } from "./store";

const MB = 1024 ** 2;
const GB = 1024 ** 3;
const DAY = 86_400_000;

/** How long a demo backup runs. */
const RUN_MS = 6000;

interface BackupDemo {
  folder: string;
  job: BackupJob | null;
  firstRunDismissed: boolean;
  schedule: BackupScheduleStatus;
  restore: AdminRestoreResponse;
}

const demos = new WeakMap<DemoStore, BackupDemo>();

function build(store: DemoStore): BackupDemo {
  const now = store.f.now;
  const iso = (ms: number) => new Date(ms).toISOString();
  const root = "/home/demo/.penguin/data";
  const drive = "/media/demo/backup-drive/PenguinHarness";
  const yesterday = `${drive}/PenguinHarness-backup-${new Date(now - DAY).toISOString().slice(0, 10)}-1200.tar.gz`;
  return {
    folder: "/home/demo/Documents",
    job: null,
    firstRunDismissed: false,
    schedule: {
      schedule: {
        enabled: true,
        folder: drive,
        every: "daily",
        at: "12:00",
        keep: 7,
        secrets: true,
      },
      lastRun: {
        at: iso(now - DAY),
        outcome: "done",
        file: yesterday,
        bytes: 1.94 * GB,
      },
      lastSuccess: {
        at: iso(now - DAY),
        outcome: "done",
        file: yesterday,
        bytes: 1.94 * GB,
      },
      failures: 0,
      nextRun: iso(now + 4 * 3_600_000),
      running: false,
      suggest: false,
    },
    restore: {
      report: {
        restoredAt: iso(now - 2 * 3_600_000),
        archive: "/home/demo/Downloads/penguin-backup-20261212-0930.tar.gz",
        createdAt: iso(now - 2 * DAY),
        source: {
          os: "darwin",
          arch: "arm64",
          root: "/Users/demo/.penguin/data",
          version: "1.3.0",
        },
        counts: { projects: 3, agents: 7, sessions: 214 },
        aside: `${root}.before-restore-20261214-083012`,
        secrets: "skipped",
        missingSecrets: [
          "projects/demo/.project_config.toml: providers.openai.api_key",
          "projects/demo/agents/docs-expert/.vault.toml",
        ],
        workspaces: [
          { from: "/Users/demo/code/site", to: "/home/demo/code/site", found: true },
          { from: "/Users/demo/code/notes", to: "/home/demo/code/notes", found: false },
        ],
        external: [],
        conflicts: [],
        links: [],
        machines: ["build-box"],
        plugins: { reinstall: true, list: [], done: true, failed: [] },
        paused: true,
        runningSessions: [],
      },
      held: { since: iso(now - 2 * 3_600_000), parts: ["schedules", "messaging"] },
      aside: [
        {
          name: "data.before-restore-20261214-083012",
          path: `${root}.before-restore-20261214-083012`,
          bytes: 3.4 * GB,
          modifiedAt: iso(now - 2 * 3_600_000),
        },
        {
          name: "data.before-restore-20261102-174455",
          path: `${root}.before-restore-20261102-174455`,
          bytes: null,
          modifiedAt: iso(now - 42 * DAY),
        },
      ],
    },
  };
}

function demoOf(store: DemoStore): BackupDemo {
  let demo = demos.get(store);
  if (demo === undefined) {
    demo = build(store);
    demos.set(store, demo);
  }
  return demo;
}

/** The running job as the clock reads it: its bytes, or its end. */
function advance(demo: BackupDemo): BackupJob | null {
  const job = demo.job;
  if (job === null || job.state !== "running") return job;
  const elapsed = Date.now() - Date.parse(job.startedAt);
  if (elapsed >= RUN_MS) {
    demo.job = {
      ...job,
      state: "done",
      endedAt: new Date().toISOString(),
      bytesRead: job.estimatedBytes,
      projectId: null,
      projectName: null,
      file: `${job.folder}/penguin-backup-${stamp(new Date())}.tar.gz`,
      bytes: Math.round(job.estimatedBytes * 0.62),
      ms: RUN_MS,
    };
    demo.folder = job.folder;
  } else {
    const share = elapsed / RUN_MS;
    demo.job = {
      ...job,
      bytesRead: Math.round(job.estimatedBytes * share),
      ...(share > 0.85 ? { projectId: null, projectName: null } : {}),
    };
  }
  return demo.job;
}

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export function backupStatus(store: DemoStore): BackupStatus {
  const demo = demoOf(store);
  // The demo's data root holds conversations: the first-run notice is not offered.
  return {
    job: advance(demo),
    folder: demo.folder,
    fresh: false,
    firstRunDismissed: demo.firstRunDismissed,
  };
}

export function dismissFirstRun(store: DemoStore): BackupStatus {
  demoOf(store).firstRunDismissed = true;
  return backupStatus(store);
}

export function backupMeasure(store: DemoStore): BackupMeasureResponse {
  return {
    ...backupStatus(store),
    parts: {
      traces: 1.86 * GB,
      agentState: 312 * MB,
      workspaces: 642 * MB,
      scratchpads: 288 * MB,
      appData: 96 * MB,
      plugins: 174 * MB,
      logs: 58 * MB,
      settings: 21 * MB,
    },
    counts: { projects: 3, agents: 7, sessions: 214 },
    outside: [
      { path: "/home/demo/code/site", bytes: 412 * MB },
      { path: "/home/demo/code/notes", bytes: 18 * MB },
      { path: "/mnt/old-disk/experiments", bytes: null },
    ],
    secrets: {
      modelKeys: 3,
      modelSignIns: 1,
      vaults: 2,
      bots: 1,
      sshPasswords: 0,
      pluginSettings: 0,
    },
    freeBytes: 184 * GB,
  };
}

/** Starts a demo backup; null while one runs. */
export function startBackup(
  store: DemoStore,
  body: { folder?: unknown; passphrase?: unknown; includeLogs?: unknown },
): BackupJob | null {
  const demo = demoOf(store);
  if (advance(demo)?.state === "running") return null;
  const measure = backupMeasure(store);
  const parts = measure.parts;
  const estimate =
    Object.values(parts).reduce((a, b) => a + b, 0) - (body.includeLogs === true ? 0 : parts.logs);
  demo.job = {
    id: `backup-${Date.now()}`,
    state: "running",
    startedAt: new Date().toISOString(),
    folder: typeof body.folder === "string" && body.folder !== "" ? body.folder : demo.folder,
    secrets: typeof body.passphrase === "string" && body.passphrase !== "",
    bytesRead: 0,
    estimatedBytes: Math.round(estimate),
    projectId: store.f.project.projectId,
    projectName: store.f.project.name ?? store.f.project.projectId,
    runningSessions: 1,
  };
  return demo.job;
}

export function cancelBackup(store: DemoStore): BackupJob | null {
  const demo = demoOf(store);
  const job = advance(demo);
  if (job === null || job.state !== "running") return null;
  demo.job = { ...job, state: "cancelled", endedAt: new Date().toISOString() };
  return demo.job;
}

export function scheduleStatus(store: DemoStore): BackupScheduleStatus {
  return demoOf(store).schedule;
}

/** Saves the demo's automatic backups; the demo has no folder to check and runs none of them. */
export function saveSchedule(
  store: DemoStore,
  body: Record<string, unknown>,
): BackupScheduleStatus {
  const demo = demoOf(store);
  const old = demo.schedule.schedule;
  const enabled = body.enabled === true;
  const every: BackupEvery = body.every === "weekly" ? "weekly" : "daily";
  demo.schedule = {
    ...demo.schedule,
    schedule: {
      enabled,
      folder: typeof body.folder === "string" && body.folder !== "" ? body.folder : old.folder,
      every,
      at: typeof body.at === "string" && body.at !== "" ? body.at : old.at,
      keep: typeof body.keep === "number" ? body.keep : old.keep,
      secrets: body.secrets === true,
    },
    nextRun: enabled
      ? new Date(Date.now() + (every === "daily" ? 1 : 7) * DAY).toISOString()
      : null,
    suggest: false,
  };
  return demo.schedule;
}

export function dismissScheduleSuggestion(store: DemoStore): BackupScheduleStatus {
  const demo = demoOf(store);
  demo.schedule = { ...demo.schedule, suggest: false };
  return demo.schedule;
}

export function restoreState(store: DemoStore): AdminRestoreResponse {
  return demoOf(store).restore;
}

export function enableRestored(
  store: DemoStore,
  body: { schedules?: unknown; messaging?: unknown },
): AdminRestoreResponse {
  const demo = demoOf(store);
  const held = demo.restore.held;
  if (held === null) return demo.restore;
  const both = body.schedules !== true && body.messaging !== true;
  const parts = held.parts.filter((part) => !(both || body[part] === true));
  demo.restore = { ...demo.restore, held: parts.length > 0 ? { ...held, parts } : null };
  return demo.restore;
}

export function dismissRestoreReport(store: DemoStore): AdminRestoreResponse {
  const demo = demoOf(store);
  if (demo.restore.report !== null) {
    demo.restore = {
      ...demo.restore,
      report: { ...demo.restore.report, dismissedAt: new Date().toISOString() },
    };
  }
  return demo.restore;
}

/** Forgets a data root moved aside; false when there is none by that name. */
export function deleteRestoreAside(store: DemoStore, name: string): AdminRestoreResponse | null {
  const demo = demoOf(store);
  if (!demo.restore.aside.some((a) => a.name === name)) return null;
  demo.restore = { ...demo.restore, aside: demo.restore.aside.filter((a) => a.name !== name) };
  return demo.restore;
}

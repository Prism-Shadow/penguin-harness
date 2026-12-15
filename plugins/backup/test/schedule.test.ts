/**
 * Automatic backups (src/server/scheduler.ts) on a data root built on disk, under a clock the test
 * moves: real backups into a real folder, the server's settings an in-memory table.
 *
 * - Given a daily schedule saved before its time, nothing runs before the time; at the time one
 *   backup is written, and no second one until the next day. A weekly one waits for the weekday
 *   it was saved on.
 * - Given a schedule saved after today's time, today's slot never runs.
 * - Given a slot missed while the server was off, the next start runs it once, not once per day
 *   missed.
 * - Given a backup started by hand still running, the automatic one waits for it to end; while
 *   the automatic one runs, a start by hand is refused. Never two at once.
 * - Given a folder that also holds another install's backup, a file that only looks like a
 *   backup, an unrelated file and a folder, retention keeps the newest `keep` of this install's
 *   automatic backups and touches nothing else.
 * - Given backups made by hand in the same folder (one from before manifests named their trigger),
 *   retention neither counts nor deletes them: only automatic backups, marked `schedule`, count.
 * - Given a restore's pause held (the start holds), automatic backups still run.
 * - Given the secrets on, each backup carries them encrypted to the schedule's key: restored
 *   through the restore the CLI runs, the passphrase brings them back and a wrong one is refused.
 *   The passphrase is in none of the server's settings.
 * - Given the folder gone, a run fails plainly (and makes no folder), the failures in a row are
 *   counted, and the next success clears them.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { START_HOLDS_KEY, startHoldsValue } from "@prismshadow/penguin-library-setting/start-holds";
import { rootLayout, writeBackup } from "../src/archive/index.js";
import { isBackupFileName, readBackupManifest } from "../src/format/index.js";
import { restoreDataRoot, type RestoreOptions } from "../src/restore/index.js";
import { webDbRestoreStore } from "../src/restore/web-db-store.js";
import { BackupBusyError, BackupJobs } from "../src/server/jobs.js";
import { BackupScheduler, type SchedulerTimers } from "../src/server/scheduler.js";
import type { BackupScheduleRequest, BackupScheduleStatus } from "../src/types.js";

const INSTALL = "install-here";
const PASSPHRASE = "correct horse battery";

let base: string;
let root: string;
let folder: string;
let clock: Date;
let table: Map<string, string>;
let published: BackupScheduleStatus[];
let onPublish: ((status: BackupScheduleStatus) => void) | null;
/** Every change of every job, `<id> <state>`, in order. */
let jobEvents: string[];
let logs: string[];

const settings = {
  get: (key: string) => table.get(key) ?? null,
  set: (key: string, value: string) => void table.set(key, value),
};

/** Timers that never fire on their own: the test calls `check()` as the clock reaches a time. */
const timers: SchedulerTimers = { set: () => ({}), clear: () => undefined };

/** A local date in December 2026 (the 14th is a Monday). */
const at = (day: number, hours: number, minutes = 0) => new Date(2026, 11, day, hours, minutes);

async function write(file: string, body: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, body);
}

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-backup-schedule-"));
  root = path.join(base, "data");
  folder = path.join(base, "backups");
  await fs.mkdir(folder, { recursive: true });
  const agent = path.join(root, "projects", "default_project", "agents", "a1");
  await write(path.join(agent, "traces", "s1.jsonl"), '{"type":"session_meta"}\n');
  await write(
    path.join(root, "projects", "default_project", ".project_config.toml"),
    '[providers.openai]\napi_key = "sk-live-1"\n',
  );
  openDatabase(path.join(root, "web.db")).close();
  clock = at(14, 9);
  table = new Map();
  published = [];
  onPublish = null;
  jobEvents = [];
  logs = [];
});

afterEach(async () => {
  await fs.rm(base, { recursive: true, force: true });
});

function jobsOf(): BackupJobs {
  return new BackupJobs({
    layout: rootLayout(root),
    dbPath: path.join(root, "web.db"),
    pluginSecretFields: () => [],
    appVersion: "0.2.22",
    installId: () => INSTALL,
    runningSessions: () => [],
    projectName: async () => null,
    publish: (job) => jobEvents.push(`${job.id} ${job.state}`),
    remember: (dir) => settings.set("backup:last-folder", dir),
    log: (line) => logs.push(line),
    now: () => clock,
  });
}

/** A server's backup module: its jobs and its scheduler, over the same settings. */
function server(jobs = jobsOf()) {
  const scheduler = new BackupScheduler({
    settings,
    jobs,
    installId: () => INSTALL,
    proposedFolder: async () => folder,
    madeByHand: () => settings.get("backup:last-folder") !== null,
    publish: (status) => {
      published.push(status);
      onPublish?.(status);
    },
    log: (line) => logs.push(line),
    now: () => clock,
    timers,
  });
  return { jobs, scheduler };
}

const daily = (over: Partial<BackupScheduleRequest> = {}): BackupScheduleRequest => ({
  enabled: true,
  folder,
  every: "daily",
  at: "10:00",
  keep: 7,
  secrets: false,
  ...over,
});

function restore(opts: Omit<RestoreOptions, "store" | "appVersion">) {
  return restoreDataRoot({ ...opts, store: webDbRestoreStore(), appVersion: "0.2.22" });
}

const backupsIn = async (dir: string) =>
  (await fs.readdir(dir)).filter((name) => isBackupFileName(name)).sort();

describe("automatic backups", () => {
  it("run at the time set, once a day", async () => {
    const { scheduler } = server();
    await scheduler.save(daily());
    clock = at(14, 9, 59);
    await scheduler.check();
    expect(await backupsIn(folder)).toEqual([]);

    clock = at(14, 10, 0);
    await scheduler.check();
    expect(await backupsIn(folder)).toEqual(["PenguinHarness-backup-2026-12-14-1000.tar.gz"]);
    const status = await scheduler.status();
    expect(status.lastRun?.outcome).toBe("done");
    expect(status.lastSuccess?.file).toBe(
      path.join(folder, "PenguinHarness-backup-2026-12-14-1000.tar.gz"),
    );
    expect(status.nextRun).toBe(at(15, 10).toISOString());

    clock = at(14, 23, 30);
    await scheduler.check();
    expect(await backupsIn(folder)).toHaveLength(1);

    clock = at(15, 10, 1);
    await scheduler.check();
    expect(await backupsIn(folder)).toEqual([
      "PenguinHarness-backup-2026-12-14-1000.tar.gz",
      "PenguinHarness-backup-2026-12-15-1001.tar.gz",
    ]);
  });

  it("run weekly on the weekday the schedule was saved", async () => {
    const { scheduler } = server();
    await scheduler.save(daily({ every: "weekly" }));
    expect((await scheduler.status()).nextRun).toBe(at(14, 10).toISOString());
    clock = at(14, 10);
    await scheduler.check();
    clock = at(20, 11);
    await scheduler.check();
    expect(await backupsIn(folder)).toHaveLength(1);
    expect((await scheduler.status()).nextRun).toBe(at(21, 10).toISOString());
    clock = at(21, 10);
    await scheduler.check();
    expect(await backupsIn(folder)).toHaveLength(2);
  });

  it("never run a slot that passed before the schedule was saved", async () => {
    clock = at(14, 15);
    const { scheduler } = server();
    await scheduler.save(daily());
    await scheduler.check();
    expect(await backupsIn(folder)).toEqual([]);
    expect((await scheduler.status()).nextRun).toBe(at(15, 10).toISOString());
  });

  it("run a slot missed while the server was off once, at the next start", async () => {
    const first = server();
    await first.scheduler.save(daily());
    clock = at(14, 10);
    await first.scheduler.check();
    first.scheduler.dispose();

    // Off for two days; started again in the afternoon.
    clock = at(17, 15);
    const again = server();
    expect((await again.scheduler.status()).nextRun).toBe(at(17, 15).toISOString());
    await again.scheduler.check();
    clock = at(17, 15, 5);
    await again.scheduler.check();
    expect(await backupsIn(folder)).toEqual([
      "PenguinHarness-backup-2026-12-14-1000.tar.gz",
      "PenguinHarness-backup-2026-12-17-1500.tar.gz",
    ]);
    expect((await again.scheduler.status()).nextRun).toBe(at(18, 10).toISOString());
  });

  it("wait for a backup started by hand, and refuse one by hand while they run", async () => {
    const { jobs, scheduler } = server();
    await scheduler.save(daily());
    clock = at(14, 10);
    const byHand = path.join(base, "by-hand");
    await fs.mkdir(byHand);
    const manual = jobs.start({ folder: byHand, includeWorkspaces: [], includeLogs: false });
    let refused: unknown = null;
    onPublish = (status) => {
      if (!status.running || refused !== null) return;
      try {
        jobs.start({ folder: byHand, includeWorkspaces: [], includeLogs: false });
      } catch (err) {
        refused = err;
      }
    };
    await scheduler.check();

    expect(refused).toBeInstanceOf(BackupBusyError);
    const automatic = jobEvents.find((e) => !e.startsWith(`${manual.id} `))!.split(" ")[0]!;
    // The automatic job began only once the one by hand had ended.
    expect(jobEvents.indexOf(`${manual.id} done`)).toBeLessThan(
      jobEvents.indexOf(`${automatic} running`),
    );
    expect(jobEvents.filter((e) => e.endsWith(" done"))).toEqual([
      `${manual.id} done`,
      `${automatic} done`,
    ]);
    expect(await backupsIn(byHand)).toHaveLength(1);
    expect(await backupsIn(folder)).toHaveLength(1);
  });

  it("keep the newest of this install's backups and touch nothing else", async () => {
    // Another computer's backup, a file that only looks like one, an unrelated file, a folder.
    const other = await writeBackup({
      layout: rootLayout(root),
      dbPath: path.join(root, "web.db"),
      out: folder,
      pluginSecretFields: () => [],
      appVersion: "0.2.22",
      installId: "install-elsewhere",
      now: () => at(1, 8),
    });
    const fake = path.join(folder, "PenguinHarness-backup-2026-12-02-0800.tar.gz");
    await fs.writeFile(fake, "not a backup");
    await fs.writeFile(path.join(folder, "notes.txt"), "mine\n");
    await fs.mkdir(path.join(folder, "PenguinHarness-backup-2026-12-03-0800.tar.gz"));

    const { scheduler } = server();
    await scheduler.save(daily({ keep: 2 }));
    for (const day of [14, 15, 16]) {
      clock = at(day, 10);
      await scheduler.check();
    }
    expect((await fs.readdir(folder)).sort()).toEqual(
      [
        path.basename(other.file),
        path.basename(fake),
        "PenguinHarness-backup-2026-12-03-0800.tar.gz",
        "PenguinHarness-backup-2026-12-15-1000.tar.gz",
        "PenguinHarness-backup-2026-12-16-1000.tar.gz",
        "notes.txt",
      ].sort(),
    );
    expect(await fs.readFile(path.join(folder, "notes.txt"), "utf8")).toBe("mine\n");
  });

  it("count and delete only automatic backups, never the ones made by hand", async () => {
    // A backup by hand from before manifests named their trigger, and one from now.
    const old = await writeBackup({
      layout: rootLayout(root),
      dbPath: path.join(root, "web.db"),
      out: folder,
      pluginSecretFields: () => [],
      appVersion: "0.2.22",
      installId: INSTALL,
      now: () => at(1, 8),
    });
    const manifest = await readBackupManifest(old.file);
    expect(manifest.trigger).toBe("manual");
    const { jobs, scheduler } = server();
    clock = at(13, 9);
    const byHand = jobs.start({ folder, includeWorkspaces: [], includeLogs: false });
    await jobs.idle();
    expect(jobs.current()).toMatchObject({ id: byHand.id, state: "done" });

    clock = at(14, 9);
    await scheduler.save(daily({ keep: 1 }));
    for (const day of [14, 15]) {
      clock = at(day, 10);
      await scheduler.check();
    }
    expect(await backupsIn(folder)).toEqual([
      path.basename(old.file),
      "PenguinHarness-backup-2026-12-13-0900.tar.gz",
      "PenguinHarness-backup-2026-12-15-1000.tar.gz",
    ]);
    const last = (await scheduler.status()).lastSuccess!.file!;
    expect((await readBackupManifest(last)).trigger).toBe("schedule");
  });

  it("keep running while a restore's pause holds the server's schedules", async () => {
    settings.set(
      START_HOLDS_KEY,
      startHoldsValue({ since: at(14, 8).toISOString(), parts: ["schedules", "messaging"] }),
    );
    const { scheduler } = server();
    await scheduler.save(daily());
    clock = at(14, 10);
    await scheduler.check();
    expect(await backupsIn(folder)).toEqual(["PenguinHarness-backup-2026-12-14-1000.tar.gz"]);
    expect((await scheduler.status()).lastRun?.outcome).toBe("done");
  });

  it("carry the secrets encrypted to the schedule's key, which the passphrase opens", async () => {
    const { scheduler } = server();
    const saved = await scheduler.save(daily({ secrets: true, passphrase: PASSPHRASE }));
    expect(saved.schedule.secrets).toBe(true);
    expect(JSON.stringify(saved)).not.toContain("privateKey");
    for (const value of table.values()) expect(value).not.toContain(PASSPHRASE);

    clock = at(14, 10);
    await scheduler.check();
    const file = (await scheduler.status()).lastSuccess!.file!;

    await expect(
      restore({
        archive: file,
        root: path.join(base, "wrong"),
        passphrase: "not it",
        home: base,
      }),
    ).rejects.toMatchObject({ code: "wrong_passphrase" });

    const target = path.join(base, "restored");
    const report = await restore({
      archive: file,
      root: target,
      passphrase: PASSPHRASE,
      home: base,
    });
    expect(report.secrets).toBe("restored");
    expect(
      await fs.readFile(
        path.join(target, "projects", "default_project", ".project_config.toml"),
        "utf8",
      ),
    ).toContain('api_key = "sk-live-1"');
  }, 30_000);

  it("fail plainly while the folder is gone, count the failures, and clear them on success", async () => {
    const { scheduler } = server();
    await scheduler.save(daily());
    await fs.rm(folder, { recursive: true });

    clock = at(14, 10);
    await scheduler.check();
    clock = at(15, 10);
    await scheduler.check();
    let status = await scheduler.status();
    expect(status.lastRun).toMatchObject({ outcome: "failed", error: { code: "folder_missing" } });
    expect(status.failures).toBe(2);
    expect(status.lastSuccess).toBeNull();
    await expect(fs.access(folder)).rejects.toThrow();

    await fs.mkdir(folder);
    clock = at(16, 10);
    await scheduler.check();
    status = await scheduler.status();
    expect(status.lastRun?.outcome).toBe("done");
    expect(status.failures).toBe(0);
  });
});

/**
 * Automatic backups (PRFC-0049 D9): off until an admin turns them on; then every day, or every
 * week, at the time set, into the folder set, keeping the newest `keep` of this install's automatic
 * backups.
 *
 * - **When.** The server's local clock, checked at most a minute apart and at the slot itself
 *   (./schedule-slots.ts). A slot missed while the server was off runs once, shortly after the
 *   next start; the slots before the schedule was saved never run.
 * - **One at a time.** An automatic backup is a job of the page's own (./jobs.ts): a backup
 *   started by hand that is still running delays it until that one ends, and while it runs a
 *   start by hand is refused like any second start (409 `backup_running`).
 * - **Secrets.** Carried when the schedule says so, encrypted to the schedule's public key: the
 *   server holds no passphrase, and restoring one of these backups asks for the one set.
 * - **The folder** must be there when it runs: a removable drive not connected or a network folder
 *   not mounted is a failure, never a folder made on the computer's own disk in its place.
 * - **What it writes** is marked `trigger: "schedule"` in its manifest. After a backup, retention
 *   (./retention.ts) deletes this install's older automatic backups in the folder; backups made by
 *   hand and anything else in it are neither counted nor touched.
 * - **A restore's pause** (the start holds) does not stop them: they read no hold.
 * - **What is recorded** (./schedule-store.ts): the last run with its outcome, file and size, the
 *   last success, and how many failed in a row; every admin's page is told each change.
 */
import fs from "node:fs/promises";
import { createBackupRecipient, type BackupRecipient } from "../format/index.js";
import { BackupError } from "../archive/index.js";
import type {
  BackupScheduleRequest,
  BackupScheduleRun,
  BackupScheduleStatus,
  BackupSchedule,
} from "../types.js";
import { BackupBusyError, type BackupJobs } from "./jobs.js";
import { pruneBackups } from "./retention.js";
import { isDue, nextSlot, type SlotRule } from "./schedule-slots.js";
import {
  AT_DEFAULT,
  KEEP_DEFAULT,
  dismissSuggestion,
  readRecord,
  readSchedule,
  suggestionDismissed,
  writeRecord,
  writeSchedule,
  type ScheduleRecord,
  type ScheduleSettings,
  type StoredSchedule,
} from "./schedule-store.js";

/** How long after the server starts the first check waits, so a missed backup does not slow the start. */
export const START_DELAY_MS = 30_000;
/** The longest wait between two checks: a computer that slept, or a clock that moved, is caught up. */
export const CHECK_MS = 60_000;

/** A timer the scheduler arms; a test passes its own. */
export interface SchedulerTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface BackupSchedulerDeps {
  settings: ScheduleSettings;
  jobs: BackupJobs;
  installId: () => string | null;
  /** The folder a schedule that was never saved proposes. */
  proposedFolder: () => Promise<string>;
  /** A backup was made by hand on this server (its folder is remembered). */
  madeByHand: () => boolean;
  /** Tells every admin's page. */
  publish: (status: BackupScheduleStatus) => void;
  log: (line: string) => void;
  now?: () => Date;
  timers?: SchedulerTimers;
  createRecipient?: (passphrase: string) => Promise<BackupRecipient>;
}

/** Why a schedule could not be saved. */
export class ScheduleError extends Error {
  override readonly name = "ScheduleError";
  constructor(
    readonly code: "passphrase_required" | "folder_not_found",
    message: string,
  ) {
    super(message);
  }
}

const REAL_TIMERS: SchedulerTimers = {
  set: (fn, ms) => {
    const handle = setTimeout(fn, ms);
    handle.unref?.();
    return handle;
  },
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function ruleOf(schedule: BackupSchedule, record: ScheduleRecord): SlotRule {
  return { every: schedule.every, at: schedule.at, anchor: new Date(record.since) };
}

/** The later of the moment the schedule was saved and the last run's start. */
function sinceOf(record: ScheduleRecord): Date {
  const since = Date.parse(record.since);
  const last = record.lastRun === null ? Number.NaN : Date.parse(record.lastRun.at);
  return new Date(Number.isFinite(last) ? Math.max(since, last) : since);
}

async function isFolder(dir: string): Promise<boolean> {
  return (await fs.stat(dir).catch(() => null))?.isDirectory() === true;
}

function errorOf(err: unknown): { code: string; message: string } {
  return {
    code: err instanceof BackupError ? err.code : "failed",
    message: err instanceof Error ? err.message : String(err),
  };
}

export class BackupScheduler {
  private timer: unknown = null;
  private checking: Promise<void> | null = null;
  private runningNow = false;
  private disposed = false;

  constructor(private readonly deps: BackupSchedulerDeps) {}

  private now(): Date {
    return (this.deps.now ?? (() => new Date()))();
  }

  private get timers(): SchedulerTimers {
    return this.deps.timers ?? REAL_TIMERS;
  }

  private record(now: Date): ScheduleRecord {
    return readRecord(this.deps.settings, this.deps.installId(), now);
  }

  /** Arms the first check, a little after the server starts. */
  start(): void {
    this.arm(START_DELAY_MS);
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }

  /** The page's view: the settings (never the key), the last runs, the next one. */
  async status(): Promise<BackupScheduleStatus> {
    const stored = readSchedule(this.deps.settings);
    const now = this.now();
    const record = this.record(now);
    const schedule: BackupSchedule =
      stored === null
        ? {
            enabled: false,
            folder: await this.deps.proposedFolder(),
            every: "daily",
            at: AT_DEFAULT,
            keep: KEEP_DEFAULT,
            secrets: false,
          }
        : {
            enabled: stored.enabled,
            folder: stored.folder,
            every: stored.every,
            at: stored.at,
            keep: stored.keep,
            secrets: stored.secrets,
          };
    let nextRun: string | null = null;
    if (schedule.enabled) {
      const rule = ruleOf(schedule, record);
      nextRun =
        !this.runningNow && isDue(rule, sinceOf(record), now)
          ? now.toISOString()
          : nextSlot(rule, now).toISOString();
    }
    return {
      schedule,
      lastRun: record.lastRun,
      lastSuccess: record.lastSuccess,
      failures: record.failures,
      nextRun,
      running: this.runningNow,
      suggest:
        stored === null && this.deps.madeByHand() && !suggestionDismissed(this.deps.settings),
    };
  }

  /**
   * Saves the settings (the route has checked their shape). Turning secrets on takes a passphrase,
   * which makes a new key pair; with secrets on and none given, the key stays. Saving starts the
   * schedule afresh: its weekday is today's, and no earlier slot is caught up.
   */
  async save(req: BackupScheduleRequest): Promise<BackupScheduleStatus> {
    const settings = this.deps.settings;
    const old = readSchedule(settings);
    if (req.enabled && !(await isFolder(req.folder))) {
      throw new ScheduleError(
        "folder_not_found",
        `${req.folder} is not a folder on this computer.`,
      );
    }
    let recipient: BackupRecipient | undefined;
    if (req.secrets) {
      if (req.passphrase !== undefined) {
        recipient = await (this.deps.createRecipient ?? createBackupRecipient)(req.passphrase);
      } else if (old?.recipient !== undefined) {
        recipient = old.recipient;
      } else {
        throw new ScheduleError(
          "passphrase_required",
          "Carrying the secrets needs a passphrase to encrypt them under.",
        );
      }
    }
    const next: StoredSchedule = {
      enabled: req.enabled,
      folder: req.folder,
      every: req.every,
      at: req.at,
      keep: req.keep,
      secrets: recipient !== undefined,
      ...(recipient !== undefined ? { recipient } : {}),
    };
    writeSchedule(settings, next);
    const now = this.now();
    writeRecord(settings, { ...this.record(now), since: now.toISOString() });
    this.deps.log(
      next.enabled
        ? `[backup] automatic backups on: ${next.every} at ${next.at} into ${next.folder}, keeping ${next.keep}`
        : "[backup] automatic backups off",
    );
    this.arm(CHECK_MS);
    return this.changed();
  }

  async dismissSuggestion(): Promise<BackupScheduleStatus> {
    dismissSuggestion(this.deps.settings);
    return this.changed();
  }

  /** Runs the automatic backup when one is due (the timer's check; a test calls it directly). */
  check(): Promise<void> {
    if (this.checking === null) {
      this.checking = this.runIfDue()
        .catch((err: unknown) => {
          this.deps.log(`[backup] the automatic backup check failed: ${String(err)}`);
        })
        .finally(() => {
          this.checking = null;
          this.arm(CHECK_MS);
        });
    }
    return this.checking;
  }

  private async changed(): Promise<BackupScheduleStatus> {
    const status = await this.status();
    this.deps.publish(status);
    return status;
  }

  /** The next check: at the next slot, at most `max` from now; none while they are off. */
  private arm(max: number): void {
    if (this.disposed) return;
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
    const schedule = readSchedule(this.deps.settings);
    if (schedule?.enabled !== true) return;
    const now = this.now();
    const wait = nextSlot(ruleOf(schedule, this.record(now)), now).getTime() - now.getTime();
    this.timer = this.timers.set(() => void this.check(), Math.min(Math.max(wait, 1000), max));
  }

  private async runIfDue(): Promise<void> {
    for (;;) {
      if (this.disposed) return;
      const schedule = readSchedule(this.deps.settings);
      if (schedule?.enabled !== true) return;
      const now = this.now();
      const record = this.record(now);
      if (!isDue(ruleOf(schedule, record), sinceOf(record), now)) return;
      if (this.deps.jobs.running()) {
        // A backup started by hand: this one follows it.
        await this.deps.jobs.idle();
        continue;
      }
      const at = now.toISOString();
      if (!(await isFolder(schedule.folder))) {
        await this.finish({
          at,
          outcome: "failed",
          error: {
            code: "folder_missing",
            message: `The folder ${schedule.folder} is not there: a removable drive may not be connected, or a network folder not mounted.`,
          },
        });
        return;
      }
      let started;
      try {
        started = this.deps.jobs.startAutomatic({
          folder: schedule.folder,
          ...(schedule.recipient !== undefined ? { recipient: schedule.recipient } : {}),
        });
      } catch (err) {
        if (err instanceof BackupBusyError) continue;
        throw err;
      }
      this.runningNow = true;
      await this.changed();
      let job;
      try {
        job = await started.ended;
      } finally {
        this.runningNow = false;
      }
      if (job.state === "done" && job.file !== undefined) {
        await this.prune(schedule);
        await this.finish({ at, outcome: "done", file: job.file, bytes: job.bytes ?? 0 });
      } else if (job.state === "cancelled") {
        await this.finish({ at, outcome: "cancelled" });
      } else {
        await this.finish({
          at,
          outcome: "failed",
          error: job.error ?? errorOf(new Error("The backup did not finish.")),
        });
      }
      return;
    }
  }

  private async prune(schedule: StoredSchedule): Promise<void> {
    try {
      const { deleted, failed } = await pruneBackups(
        schedule.folder,
        this.deps.installId(),
        schedule.keep,
      );
      for (const file of deleted) this.deps.log(`[backup] deleted the older backup ${file}`);
      for (const { file, message } of failed) {
        this.deps.log(`[backup] could not delete the older backup ${file}: ${message}`);
      }
    } catch (err) {
      this.deps.log(`[backup] could not look for older backups: ${String(err)}`);
    }
  }

  private async finish(run: BackupScheduleRun): Promise<void> {
    // The record as it is now: a save during the run moved its start, which stays.
    const current = this.record(this.now());
    const failures =
      run.outcome === "done"
        ? 0
        : run.outcome === "failed"
          ? current.failures + 1
          : current.failures;
    writeRecord(this.deps.settings, {
      ...current,
      lastRun: run,
      lastSuccess: run.outcome === "done" ? run : current.lastSuccess,
      failures,
    });
    if (run.outcome === "failed") {
      this.deps.log(
        `[backup] the automatic backup failed (${failures} in a row): ${run.error?.message ?? ""}`,
      );
    } else if (run.outcome === "done") {
      this.deps.log(`[backup] automatic backup written: ${run.file}`);
    }
    await this.changed();
  }
}

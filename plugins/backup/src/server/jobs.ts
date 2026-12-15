/**
 * The backups the Settings page starts: one at a time, written while the server keeps running
 * (the archive's writeBackup), each change told to every admin's page as a `backup_job` event.
 *
 * - Starting while one runs is refused (409 `backup_running`); the conversations running at the
 *   start are recorded in the backup (`runningSessions`) and counted for the done notice.
 * - Progress is the bytes read against the estimate, with the Project being read, named.
 * - Cancelling stops it and leaves no file; a failure says why (no room, a Workspace gone, a
 *   folder that is a file). The last backup — under way or ended — is kept until the next one, so a
 *   page opened later shows its notice, and its file is what "Show in folder" and the download
 *   serve.
 * - A finished backup's folder is remembered as the next one's proposal.
 * - Automatic backups (./scheduler.ts) run as the same job, under the same one-at-a-time rule:
 *   the page follows and can cancel one like any other. One encrypts the secrets to the
 *   schedule's public key instead of a passphrase, and its folder is not remembered as the
 *   dialog's proposal.
 */
import type { BackupRecipient, BackupTrigger } from "../format/index.js";
import {
  BackupError,
  writeBackup,
  type BackupLayout,
  type BackupProgress,
  type PluginSecretFields,
} from "../archive/index.js";
import { projectsOf } from "../archive/select.js";
import type { BackupJob, BackupStartRequest } from "../types.js";

export interface BackupJobsDeps {
  layout: BackupLayout;
  /** web.db (PENGUIN_WEB_DB may put it outside the data root). */
  dbPath: string;
  pluginSecretFields: PluginSecretFields;
  appVersion: string;
  installId: () => string | null;
  /** The Sessions running now. */
  runningSessions: () => string[];
  /** A Project's name, for the progress line. */
  projectName: (projectId: string) => Promise<string | null>;
  /** Tells the admins' pages (the user channel). */
  publish: (job: BackupJob) => void;
  /** Remembers a finished backup's folder for the next one. */
  remember: (folder: string) => void;
  log: (line: string) => void;
  now?: () => Date;
}

/** Why a backup could not start. */
export class BackupBusyError extends Error {
  override readonly name = "BackupBusyError";
}

/** An automatic backup: its folder, and the key its secrets are encrypted to, if it carries them. */
export interface AutomaticBackupRequest {
  folder: string;
  recipient?: BackupRecipient;
}

/** How one backup is written, beyond what the dialog asks for. */
interface RunOptions {
  recipient?: BackupRecipient;
  /** Recorded in the manifest: retention deletes only automatic backups. */
  trigger: BackupTrigger;
  /** Its folder becomes the dialog's next proposal. */
  remember: boolean;
}

export class BackupJobs {
  private job: BackupJob | null = null;
  private controller: AbortController | null = null;
  /** The backup under way's end. */
  private ending: Promise<BackupJob> | null = null;
  private seq = 0;

  constructor(private readonly deps: BackupJobsDeps) {}

  /** The backup under way, or the last one. */
  current(): BackupJob | null {
    return this.job;
  }

  running(): boolean {
    return this.job?.state === "running";
  }

  /** Starts a backup; throws {@link BackupBusyError} while one runs. */
  start(req: BackupStartRequest): BackupJob {
    return this.begin(req, { trigger: "manual", remember: true }).job;
  }

  /**
   * Starts an automatic backup: no Workspace outside the data root, no logs. Throws
   * {@link BackupBusyError} while one runs; `ended` settles with the job as it ended.
   */
  startAutomatic(req: AutomaticBackupRequest): { job: BackupJob; ended: Promise<BackupJob> } {
    return this.begin(
      { folder: req.folder, includeWorkspaces: [], includeLogs: false },
      {
        ...(req.recipient !== undefined ? { recipient: req.recipient } : {}),
        trigger: "schedule",
        remember: false,
      },
    );
  }

  /** Settles once no backup runs. */
  async idle(): Promise<void> {
    while (this.ending !== null) await this.ending;
  }

  private begin(
    req: BackupStartRequest,
    opts: RunOptions,
  ): { job: BackupJob; ended: Promise<BackupJob> } {
    if (this.running()) throw new BackupBusyError("A backup is already running.");
    const now = this.deps.now ?? (() => new Date());
    const running = this.deps.runningSessions();
    this.seq += 1;
    const controller = new AbortController();
    this.controller = controller;
    const job: BackupJob = {
      id: `${now().getTime()}-${this.seq}`,
      state: "running",
      startedAt: now().toISOString(),
      folder: req.folder,
      secrets: req.passphrase !== undefined || opts.recipient !== undefined,
      bytesRead: 0,
      estimatedBytes: 0,
      projectId: null,
      projectName: null,
      runningSessions: running.length,
    };
    this.set(job);
    const ended = this.run(job, req, opts, running, controller.signal);
    this.ending = ended;
    void ended.finally(() => {
      if (this.ending === ended) this.ending = null;
    });
    return { job, ended };
  }

  /** Cancels the backup under way; false when none runs. */
  cancel(): boolean {
    if (!this.running() || this.controller === null) return false;
    this.controller.abort();
    return true;
  }

  /** Ends a backup under way (the module is going away). */
  dispose(): void {
    this.controller?.abort();
  }

  private set(job: BackupJob): void {
    this.job = job;
    this.deps.publish(job);
  }

  private async run(
    job: BackupJob,
    req: BackupStartRequest,
    opts: RunOptions,
    running: readonly string[],
    signal: AbortSignal,
  ): Promise<BackupJob> {
    const deps = this.deps;
    const now = deps.now ?? (() => new Date());
    const names = new Map<string, string | null>();
    try {
      for (const { projectId } of await projectsOf(deps.layout)) {
        names.set(projectId, await deps.projectName(projectId).catch(() => null));
      }
    } catch {
      // Names are for the progress line only: the ids stand in.
    }
    const onProgress = (p: BackupProgress) => {
      if (this.job?.id !== job.id || this.job.state !== "running") return;
      this.set({
        ...this.job,
        bytesRead: p.bytesRead,
        estimatedBytes: p.estimatedBytes,
        projectId: p.projectId,
        projectName: p.projectId === null ? null : (names.get(p.projectId) ?? p.projectId),
      });
    };
    try {
      const result = await writeBackup({
        layout: deps.layout,
        dbPath: deps.dbPath,
        out: req.folder,
        ...(req.passphrase !== undefined ? { passphrase: req.passphrase } : {}),
        ...(opts.recipient !== undefined ? { recipient: opts.recipient } : {}),
        trigger: opts.trigger,
        includeWorkspaces: req.includeWorkspaces,
        includeLogs: req.includeLogs,
        runningSessions: running,
        pluginSecretFields: deps.pluginSecretFields,
        appVersion: deps.appVersion,
        installId: deps.installId(),
        signal,
        onProgress,
        now,
      });
      if (opts.remember) deps.remember(req.folder);
      deps.log(`[backup] wrote ${result.file} (${result.bytes} bytes in ${result.ms} ms)`);
      this.set({
        ...this.job!,
        state: "done",
        endedAt: now().toISOString(),
        bytesRead: this.job!.estimatedBytes,
        projectId: null,
        projectName: null,
        file: result.file,
        bytes: result.bytes,
        ms: result.ms,
      });
    } catch (err) {
      const cancelled = err instanceof BackupError && err.code === "cancelled";
      if (!cancelled) deps.log(`[backup] failed: ${(err as Error).message}`);
      this.set({
        ...this.job!,
        state: cancelled ? "cancelled" : "failed",
        endedAt: now().toISOString(),
        projectId: null,
        projectName: null,
        ...(cancelled
          ? {}
          : {
              error: {
                code: err instanceof BackupError ? err.code : "failed",
                message: err instanceof Error ? err.message : String(err),
              },
            }),
      });
    } finally {
      if (this.controller?.signal === signal) this.controller = null;
    }
    return this.job!;
  }
}

/**
 * What the disk refused of a Session's Trace, its subagents' included. Their Writers share one
 * `UnsavedTraces`: a subagent is released once its answer is in, and what its Trace still lacks
 * goes on being saved for as long as the Session that started it lives.
 */

/** `disk_full`: no space or quota left. `no_permission`: the folder cannot be written. `other`: any other failure. */
export type UnsavedReason = "disk_full" | "no_permission" | "other";

export interface UnsavedTrace {
  reason: UnsavedReason;
  /** When a record could first not be written (ISO 8601). */
  since: string;
}

/** A Writer that holds records its file does not have. */
export interface UnsavedWriter {
  readonly sessionId: string;
  /** Tries again to write them; whether none is left. */
  save(): Promise<boolean>;
}

const RETRY_MS = 3000;

const REASONS: Readonly<Record<string, UnsavedReason>> = {
  ENOSPC: "disk_full",
  EDQUOT: "disk_full",
  EACCES: "no_permission",
  EPERM: "no_permission",
  EROFS: "no_permission",
};

export class UnsavedTraces {
  /** Null when all is saved. */
  current: UnsavedTrace | null = null;
  /** Called when `current` begins, changes its reason or ends. */
  onChange: (() => void) | undefined;
  private readonly writers = new Set<UnsavedWriter>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;

  refused(writer: UnsavedWriter, err: unknown): void {
    this.writers.add(writer);
    if (!this.closed) {
      this.timer ??= setTimeout(() => {
        this.timer = undefined;
        void this.saveAll();
      }, RETRY_MS);
      this.timer.unref();
    }
    const { code = "", message = String(err) } = (err ?? {}) as { code?: string; message?: string };
    const reason = REASONS[code] ?? "other";
    if (this.current?.reason === reason) return;
    this.current = { reason, since: this.current?.since ?? new Date().toISOString() };
    process.stderr.write(`[trace] ${writer.sessionId}: not saved, tried again: ${message}\n`);
    this.onChange?.();
  }

  saved(writer: UnsavedWriter): void {
    if (!this.writers.delete(writer) || this.writers.size > 0) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.current = null;
    this.onChange?.();
  }

  /** Whether this Session's Trace is whole, after one more attempt: nobody may continue it from its file otherwise. */
  async settle(sessionId: string): Promise<boolean> {
    for (const writer of this.writers) if (writer.sessionId === sessionId) return writer.save();
    return true;
  }

  /** The last attempt: what the disk still refuses is lost. */
  async close(): Promise<void> {
    this.closed = true;
    clearTimeout(this.timer);
    await this.saveAll();
    for (const { sessionId } of this.writers) {
      process.stderr.write(`[trace] ${sessionId}: ended with records not saved\n`);
    }
  }

  private async saveAll(): Promise<void> {
    for (const writer of [...this.writers]) await writer.save();
  }
}

/**
 * The Trace as the running context writes to it: best-effort writes, and the file a new context
 * opens — deferred until its first record, and headed by what describes the context.
 */
import type { AmspRecord } from "@prismshadow/amsp/records";
import { errorMessage } from "../internal/error-message.js";
import type { TraceSink } from "./engine-deps.js";

/** What `ContextTrace` starts from: the first context's head, and what a resume recovered. */
export interface ContextTraceInit {
  /** The running context's session_meta. */
  meta?: AmspRecord | undefined;
  /** The records written right after it at a file's head: the context's toolset record, behind its MCP connect pair when it connected servers. */
  records: AmspRecord[];
  /** The text the context opened with, while no turn has completed on it. */
  opening?: AmspRecord | null | undefined;
  /** Whether the context's file is still to be opened (a resume over a closed context). */
  filePending?: boolean | undefined;
}

export class ContextTrace {
  private meta: AmspRecord | undefined;
  private records: AmspRecord[];
  /**
   * The summary, hand-off note or switch handoff the running context opened with, until a turn
   * completes on it: the only record of the conversation before the rotation. The rotation that
   * opens the context's file writes it at the head — the one place a context's opening is
   * written — so a model switch away from a context that never answered carries it to the next
   * file's head.
   */
  private opening: AmspRecord | null;
  /**
   * Set once a compaction or a model switch has put a new context in place: its file opens with
   * the next record that needs writing, so a context nothing follows leaves no file holding only
   * a head. There is no exception.
   */
  private filePending: boolean;

  constructor(
    private readonly sink: TraceSink | undefined,
    init: ContextTraceInit,
  ) {
    this.meta = init.meta;
    this.records = init.records;
    this.opening = init.opening ?? null;
    this.filePending = init.filePending ?? false;
  }

  /** Absolute path of the file the next write lands in; the closing file until the next one opens. */
  currentPath(): string | undefined {
    return this.sink?.currentPath?.();
  }

  /** Whether the next write opens a file (see `openPending`); never without a sink. */
  get opensFile(): boolean {
    return this.filePending && this.sink !== undefined;
  }

  /** The text the running context opened with, null once a turn completed on it. */
  get openingText(): AmspRecord | null {
    return this.opening;
  }

  /**
   * A new context is the running one: its file is to be opened, headed by its meta and records
   * (what it did not bring stays as the previous context's) and, behind them, `opening`.
   */
  startContext(
    head: { meta?: AmspRecord | undefined; records: AmspRecord[] },
    opening: AmspRecord | null,
  ): void {
    this.filePending = true;
    if (head.meta) this.meta = head.meta;
    if (head.records.length > 0) this.records = head.records;
    this.opening = opening;
  }

  /** A turn completed on the running context: the text it opened with is history now. */
  turnCompleted(): void {
    this.opening = null;
  }

  /**
   * Opens the running context's file when it is still to be opened: splits the file and writes
   * the head — the session_meta, the context's records, then the text it opens with.
   * Best-effort like every Trace write. Returns the session_meta it wrote (attempted, whatever
   * the outcome) for the caller to stream; null when no file was to be opened.
   */
  async openPending(): Promise<AmspRecord | null> {
    const sink = this.sink;
    if (!sink || !this.filePending) return null;
    this.filePending = false;
    try {
      if (sink.rotate) await sink.rotate();
      if (this.meta) await sink.write(this.meta);
      for (const record of this.records) await sink.write(record);
      if (this.opening) await sink.write(this.opening);
    } catch (err) {
      process.stderr.write(`[trace] rotate failed: ${errorMessage(err)}\n`);
    }
    return this.meta ?? null;
  }

  /**
   * Writes a record, opening the context's file first when it is still to be opened. Trace
   * writes are **best-effort**: observability must never interrupt the loop, so a failed write
   * warns and is otherwise ignored.
   */
  async write(msg: AmspRecord): Promise<void> {
    await this.openPending();
    if (!this.sink) return;
    try {
      await this.sink.write(msg);
    } catch (err) {
      process.stderr.write(`[trace] write failed: ${errorMessage(err)}\n`);
    }
  }
}

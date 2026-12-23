import { RunCollector } from "@prismshadow/amsp";
import type { AmspRecord, HostedRoundEnd } from "@prismshadow/penguin-core";
import type { ChannelEvent } from "@prismshadow/penguin-library-session";

/** The channel of the Session the round runs on (runtime/channel.ts). */
interface RoundChannel {
  subscribe(listener: (event: ChannelEvent) => void): () => void;
}

/** What was sent: by which Session, to which, and the very records, as its queue holds them. */
export interface SentRound {
  senderId: string;
  sessionId: string;
  input: readonly AmspRecord[];
}

/**
 * One round sent to a Session that another runtime drives, followed on that Session's own channel
 * for the Session that sent it: nothing else tells the sender how the round ended.
 *
 * It is made before the round is sent, so that no record is missed, and told when it was (`sent`).
 * `queued` says whether the prompt still waits in the Session's queue: until it leaves, what runs
 * and ends there is somebody else's.
 */
export class HostedRound {
  /** How the round ended; null when the sender needs no word of it (`stopping`, `drop`). */
  readonly ended: Promise<HostedRoundEnd | null>;
  /** Neither ended nor dropped. */
  open = true;
  /** What `ended` resolved with, once it has. */
  end: HostedRoundEnd | null = null;
  private isSent = false;
  private begun = false;
  private compacting = false;
  private answer = "";
  private readonly records: RunCollector;
  private readonly unsubscribe: () => void;
  private resolve!: (end: HostedRoundEnd | null) => void;

  constructor(
    readonly what: SentRound,
    channel: RoundChannel,
    readonly queued: () => boolean,
  ) {
    this.records = new RunCollector({ sessionId: what.sessionId });
    this.ended = new Promise((resolve) => (this.resolve = resolve));
    this.unsubscribe = channel.subscribe((event) => this.take(event));
  }

  /** The prompt was taken. `running`: whether the Session is at work now. */
  sent(running: boolean): void {
    this.isSent = true;
    if (!running) this.idle();
  }

  /**
   * The sender stops what runs there: when that is this round, it sees the end itself. A prompt
   * the Session has not taken yet (it still loads) is not stopped by that, and runs.
   */
  stopping(): void {
    if (this.isSent && !this.queued()) this.close(null);
  }

  /** A person took the prompt back out of the queue, or deleted the Session that ran it. */
  cutShort(): void {
    this.close({ status: "stopped", detail: "", text: this.answer });
  }

  drop(): void {
    this.close(null);
  }

  private take({ event, data }: ChannelEvent): void {
    if (event !== undefined) {
      const { type, state } = JSON.parse(data) as { type?: string; state?: string };
      if (type === "task_state" && state === "idle") this.idle();
      return;
    }
    // One per piece of streamed text, and none of them says how the round went.
    if (data.includes('"type":"partial_')) return;
    const record = JSON.parse(data) as AmspRecord;
    if (record.origin?.length || this.queued()) return;
    const { type, role, text } = record.payload as { type?: string; role?: string; text?: string };
    this.begun ||= type === "task_begin";
    if (!this.begun) return;
    this.records.add(record);
    if (type === "compaction_begin") this.compacting = true;
    else if (type === "compaction_end") this.compacting = false;
    // A compaction's summary is not an answer.
    else if (type === "text" && role === "assistant" && text && !this.compacting)
      this.answer = text;
  }

  /** The Session is at rest: the round is over, or its run broke before it began. */
  private idle(): void {
    if (this.queued() || (!this.begun && !this.isSent)) return;
    if (!this.begun) {
      const detail = "[subagent failed: its run broke before it began]";
      return this.close({ status: "failed", detail, text: "" });
    }
    const { status, error } = this.records.result();
    const text = this.answer;
    if (status === "completed") {
      const detail = text ? "" : "[subagent finished without a text answer]";
      return this.close({ status, detail, text });
    }
    // Every other abort is a person's.
    if (status === "aborted" && error?.code !== "max_turns")
      return this.close({ status: "stopped", detail: "", text });
    const cause = error ? `${error.code}${error.message ? ` — ${error.message}` : ""}` : status;
    this.close({ status: "failed", detail: `[subagent failed: ${cause}]`, text });
  }

  private close(end: HostedRoundEnd | null): void {
    if (!this.open) return;
    this.open = false;
    this.end = end;
    this.unsubscribe();
    this.resolve(end);
  }
}

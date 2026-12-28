/**
 * What the live engine sent as each turn's input, worked out again from the Trace.
 *
 * The Trace records what the user wrote; behind a stopped, failed or cut-off request the model was
 * sent it inside a `[turn_aborted]` block, or with a `[turn_retried]` block behind it. Everything
 * such a block holds is on the file, so a replay builds it with the engine's own functions and the
 * history reads byte for byte as it was sent: the prompt cache holds, and so does the thinking of a
 * model that binds it to what stood before (`LLMInterface.thinkingBoundToPrefix`). A restart ends
 * it: a new process starts from the plain input.
 */
import type { AmspRecord, RequestEndPayload, ToolCallPayload } from "@prismshadow/amsp/records";
import type { LLMOutcome } from "../../interfaces/index.js";
import { buildCarryOver, isSynthetic, transcribeAttempt, withRetriedBlock } from "../carry-over.js";
import type { Attempt } from "../carry-over.js";
import { isToolOutput } from "../payloads.js";
import { replaceInputImages } from "../rejected-images.js";
import { outputsInCallOrder } from "../tool-calls.js";

/** A request's input without its tool outputs, which the turn before has. */
export interface SentInput {
  records: AmspRecord[];
  /** False when the file can't say how the input was sent; `records` is then a guess. */
  known: boolean;
}

interface FailedRequest {
  outcome: LLMOutcome;
  /** `retry_in_ms` was announced: the turn goes again unless something else is recorded first. */
  resends: boolean;
  segments: AmspRecord[];
  toolCalls: AmspRecord<ToolCallPayload>[];
  outputs: AmspRecord[];
}

const callIdOf = (call: AmspRecord<ToolCallPayload>): string => call.payload.tool_call_id;

export class SentInputReplay {
  /** What the next turn starts with. */
  private held: AmspRecord[] = [];
  private known = true;
  /** The running turn: its input without a retry block, that block's lines, and what was last sent. */
  private turn: AmspRecord[] = [];
  private retried: string[] = [];
  private attempt: AmspRecord[] = [];
  private failed: FailedRequest | null = null;
  private resending = false;
  /** What a compaction that closes the context lets ride on into the next one. */
  private ridesOn: SentInput | null = null;
  /** The calls that went to the approval boundary, as every call that arrived whole does. */
  private readonly decided = new Set<string>();

  /** A process starts from `input`, as the file has it: a context's first, or a restarted one. */
  restart(input: readonly AmspRecord[], known = true): void {
    this.held = [...input];
    this.known = known;
    this.failed = null;
    this.resending = false;
  }

  /** Something else than a turn's request comes next. */
  close(): void {
    this.settle("other");
  }

  /** A compaction begins. A refused request it was begun for goes again as it was before its retries. */
  beginSpan(): void {
    const refused = this.failed?.outcome.status === "retryable" && this.failed.resends;
    const { turn } = this;
    this.close();
    this.ridesOn = { records: refused ? turn : this.held, known: this.known };
  }

  /** Whether the input the next context starts with is plain, so that a restart before it changes nothing. */
  ridesOnPlain(closedByCompaction: boolean): boolean {
    this.close();
    const { records, known } = (closedByCompaction && this.ridesOn) || {
      records: this.held,
      known: this.known,
    };
    return known && !records.some(isSynthetic);
  }

  /** New input was recorded. */
  add(record: AmspRecord): void {
    this.close();
    this.held.push(record);
  }

  /** A turn's request begins. */
  begin(): SentInput {
    this.settle("request");
    if (!this.resending) {
      this.turn = this.held;
      this.attempt = this.held;
      this.retried = [];
      this.held = [];
    }
    this.resending = false;
    return { records: this.attempt, known: this.known };
  }

  /** A compaction's request folds in what is held, `prompt` behind it; what it doesn't commit stays held. */
  beginCompaction(prompt: readonly AmspRecord[]): SentInput {
    this.close();
    return { records: [...this.held, ...prompt], known: this.known };
  }

  /** The request committed: what it was sent is answered. */
  commit(): void {
    this.held = [];
    this.known = true;
  }

  /** The turn's request ended without committing; `outputs` is what the model wrote. */
  fail(end: RequestEndPayload, outputs: readonly AmspRecord[]): void {
    const kind = (record: AmspRecord) => (record.payload as { type?: string }).type;
    this.failed = {
      outcome: {
        status: end.status,
        ...(end.error_code !== undefined ? { errorCode: end.error_code } : {}),
        ...(end.error_message !== undefined ? { errorMessage: end.error_message } : {}),
      },
      resends: end.retry_in_ms !== undefined,
      segments: outputs.filter((record) => kind(record) === "thinking" || kind(record) === "text"),
      toolCalls: outputs.filter(
        (record) => kind(record) === "tool_call",
      ) as AmspRecord<ToolCallPayload>[],
      outputs: [],
    };
  }

  /** A call was allowed or denied. */
  decide(toolCallId: string): void {
    this.decided.add(toolCallId);
  }

  /** A tool's output: one that answers the failed request's call is part of what it produced. */
  output(record: AmspRecord): void {
    this.failed?.outputs.push(record);
  }

  /** The run was stopped: in its request, or in the wait behind a failed one. */
  abort(errorCode: string | undefined): void {
    // A server's shutdown is recorded the same for both.
    if (errorCode === "server_shutdown" && this.failed?.outcome.status === "retryable") {
      this.known = false;
    }
    this.settle(errorCode === "user_abort" ? "stop" : "wait");
  }

  /** What became of the failed request, once what comes next on the file tells. */
  private settle(next: "request" | "stop" | "wait" | "other"): void {
    const { failed } = this;
    if (failed === null) return;
    this.failed = null;
    const { outcome, segments, resends } = failed;
    // A call cut off with its request was sent to nobody and is no part of the block. After a stop
    // a whole one isn't decided on either, and the file doesn't tell the two apart.
    const toolCalls = failed.toolCalls.filter((call) => this.decided.has(callIdOf(call)));
    const stopped = next === "stop" || outcome.status === "aborted";
    if (stopped && toolCalls.length < failed.toolCalls.length) this.known = false;
    const ids = toolCalls.map(callIdOf);
    const toolOutputs = outputsInCallOrder(ids, failed.outputs).filter((out) => out !== undefined);
    const attempt: Attempt = { outcome, segments, toolCalls, toolOutputs };
    // A retry that something else follows is a refused request whose hand-off came to nothing.
    if (outcome.status !== "retryable" || next === "stop" || (next === "other" && resends)) {
      this.held = buildCarryOver(this.attempt, attempt).filter((record) => !isToolOutput(record));
      return;
    }
    this.retried.push(...transcribeAttempt(attempt));
    if (outcome.errorCode === "image_rejected") this.turn = replaceInputImages(this.turn);
    this.attempt = withRetriedBlock(this.turn, this.retried, outcome);
    this.resending = next === "request" && resends;
    if (!this.resending) this.held = this.attempt;
  }
}

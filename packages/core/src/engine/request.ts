/**
 * One request through the model: the `request_begin` / `request_end` pair around it, the LLM
 * stream consumed to its end, each record written and streamed, and the tool calls it issues
 * handed to whoever asked for them. A turn's request and a compaction's go through here alike —
 * the same LLM object, toolset and effective thinking level — and neither policy lives here:
 * the caller says how the request's end is recorded (`settle`), which records ride the stream
 * (`streams`) and what happens to a tool call as it arrives (`onToolCall`).
 */
import { isCompleteModelMessage, requestBegin, requestEnd } from "@prismshadow/amsp/records";
import type { AmspRecord, ToolCallPayload } from "@prismshadow/amsp/records";
import type { LLMInterface, LLMOutcome, ThinkingLevelName } from "../interfaces/index.js";
import { isInterruptedToolCall } from "../interfaces/llm.js";
import { MergeQueue } from "../internal/merge-queue.js";
import type { Attempt } from "./carry-over.js";
import { outputsByCall } from "./tool-calls.js";
import type { ToolHost, ToolRun } from "./tool-calls.js";

/** What a request needs from the engine that owns the context. */
export interface RequestHost extends ToolHost {
  /** The running context's LLM object. */
  llm(): LLMInterface;
  /**
   * The level the request goes out at: resolved once per request, so the value written on
   * `request_begin` is the value handed to the LLM; undefined when no level is sent.
   */
  thinkingLevel(): ThinkingLevelName | undefined;
  /**
   * Takes a token_usage's figures into the engine's accounting and stamps the Session series
   * on the record, before it is streamed or written; false for any other record.
   */
  observeUsage(msg: AmspRecord): boolean;
}

/** What is known about a request when its outcome arrives. */
export interface RequestFacts {
  /**
   * Whether the stream yielded anything at all: one record is proof the connection was
   * established and the model was producing. Wider than what the request collected — a drop
   * mid-tool-call leaves a call that is never dispatched, yet those bytes did arrive.
   */
  receivedContent: boolean;
  /** Whether the request reported its usage: a completed one does, and so does one cut off at its output cap. */
  reportedUsage: boolean;
}

/** How a request's end is recorded. */
export interface Settlement {
  /** The outcome its `request_end` carries, which is the one the caller acts on. */
  outcome: LLMOutcome;
  /** The wait announced as `retry_in_ms`: present only when the caller will send the request again within this run. */
  retryInMs?: number | undefined;
}

export interface RequestOptions {
  signal?: AbortSignal | undefined;
  /** Attempts made before this one, which the `request_end` ordinal counts from. */
  priorAttempts: number;
  /**
   * Called once with the LLM's outcome, before the `request_end` is written: the caller's
   * bookkeeping for a committed request, and its retry policy.
   */
  settle(raw: LLMOutcome, facts: RequestFacts): Settlement;
  /** Whether a record of the LLM stream rides the output stream; absent: every one does. Every record is written, and a token_usage always rides. */
  streams?(msg: AmspRecord): boolean;
  /**
   * Handles a complete tool call as it arrives, before the next record of the stream is read.
   * Absent: the calls are only collected (see RequestResult.toolCalls). Not called for a call
   * the LLM closed early, nor once `signal` fired.
   */
  onToolCall?(call: AmspRecord<ToolCallPayload>, run: ToolRun): Promise<void>;
}

/** What a request produced (see {@link Attempt}), and whether anything arrived. */
export interface RequestResult extends Attempt {
  receivedContent: boolean;
}

/** Yields every record pushed to `queue` until its producers are done and it is empty. */
export async function* drain(queue: MergeQueue): AsyncGenerator<AmspRecord> {
  for (;;) {
    const msg = await queue.next();
    if (msg === null) return;
    yield msg;
  }
}

export async function* runRequest(
  host: RequestHost,
  input: AmspRecord[],
  opts: RequestOptions,
): AsyncGenerator<AmspRecord, RequestResult> {
  const { signal } = opts;
  // The LLM stream and every running tool write into one queue, which the single consumer
  // below yields from: tool outputs are streamed in completion order.
  const queue = new MergeQueue();
  const toolOutputs: AmspRecord[] = [];
  const toolCalls: AmspRecord<ToolCallPayload>[] = [];
  const assistantSegments: AmspRecord[] = [];
  let outcome: LLMOutcome = { status: "completed" };
  let receivedContent = false;
  let reportedUsage = false;

  queue.addProducer();
  const drive = (async () => {
    try {
      const level = host.thinkingLevel();
      const begin = requestBegin(level);
      queue.push(begin);
      await host.write(begin);
      // Iterated by hand for the generator's return value. The LLM never throws: an
      // interruption or a failure is closed off in well-formed records and reported there.
      const stream = host.llm().streamGenerate({
        newMessages: input,
        ...(signal ? { signal } : {}),
        ...(level !== undefined ? { thinkingLevel: level } : {}),
      });
      for (;;) {
        const next = await stream.next();
        if (next.done) {
          const settled = opts.settle(next.value, { receivedContent, reportedUsage });
          outcome = settled.outcome;
          const end = requestEnd(outcome.status, {
            // The failure detail rides on the event: a retried request produces no abort, so
            // this is the only place observability learns the real reason.
            ...(outcome.errorCode !== undefined ? { errorCode: outcome.errorCode } : {}),
            ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
            // The turn's total attempt count, 1-based: it never rewinds, so a host can render
            // "attempt N". A clean first-try completion stays unstamped.
            ...(outcome.status !== "completed" || opts.priorAttempts > 0
              ? { attempt: opts.priorAttempts + 1 }
              : {}),
            ...(settled.retryInMs !== undefined ? { retryInMs: settled.retryInMs } : {}),
          });
          queue.push(end);
          await host.write(end);
          break;
        }
        const msg = next.value;
        receivedContent = true;
        // Every attempt's usage rides the stream: a failed attempt burns real tokens.
        const usage = host.observeUsage(msg);
        if (usage) reportedUsage = true;
        if (usage || (opts.streams?.(msg) ?? true)) queue.push(msg);
        await host.write(msg);
        if (!isCompleteModelMessage(msg)) continue;
        if (msg.payload.type === "thinking" || msg.payload.type === "text") {
          assistantSegments.push(msg);
        }
        if (msg.payload.type !== "tool_call") continue;
        // A call the LLM closed early — its request ended before the call's own end arrived —
        // is written whole with the arguments that arrived, but it belongs to a request that is
        // never committed: it is not dispatched, not collected, and gets no output.
        if (isInterruptedToolCall(msg)) continue;
        const call = msg as AmspRecord<ToolCallPayload>;
        toolCalls.push(call);
        // Once interrupted, nothing new is dispatched; the stream is still consumed to its
        // end, which the LLM reaches quickly.
        if (!opts.onToolCall || signal?.aborted) continue;
        await opts.onToolCall(call, { queue, outputs: toolOutputs });
      }
    } finally {
      queue.removeProducer();
    }
  })();

  yield* drain(queue);
  await drive;

  const ids = toolCalls.map((call) => call.payload.tool_call_id);
  return {
    outcome,
    assistantSegments,
    toolCalls,
    // Fed back in call order, whatever order the tools finished in.
    toolOutputs: outputsByCall(ids, toolOutputs).filter(
      (out): out is AmspRecord => out !== undefined,
    ),
    receivedContent,
  };
}

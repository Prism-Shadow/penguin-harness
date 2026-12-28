/**
 * What a turn that did not commit leaves to be sent again: the carry-over held across runs,
 * and the retry input a reconnect resends within one. Pure.
 *
 * The text built here is synthetic: sent to the model only and never written to the Trace,
 * which records real messages alone. A resume rebuilds the same content from those.
 * Docs: /docs/agent-loop § "Interruption and carry-over", § "Automatic reconnect".
 */
import { userText } from "@prismshadow/amsp/records";
import {
  buildTurnAbortedBlock,
  buildTurnRetriedBlock,
  stripRequestErrorLines,
  transcribeRequestError,
  transcribeText,
  transcribeThinking,
  transcribeToolCall,
  transcribeToolCallOutput,
  transcribeUserInput,
  unwrapSyntheticBlock,
} from "@prismshadow/amsp/markers";
import type {
  AmspRecord,
  TextPayload,
  ThinkingPayload,
  ToolCallOutputPayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import type { LLMOutcome } from "../interfaces/index.js";
import { isText, isToolOutput, textOf } from "./payloads.js";
import { isFailure } from "./refusal.js";

/** What one request produced, as far as the carry-over reads it. */
export interface Attempt {
  /** The request's terminal state. */
  outcome: LLMOutcome;
  /** The tool calls the model issued, in the order it issued them. */
  toolCalls: AmspRecord<ToolCallPayload>[];
  /** The outputs answering them, in call order. */
  toolOutputs: AmspRecord[];
  /** The complete thinking and text segments, partial ones closed on interruption included. */
  segments: AmspRecord[];
}

/**
 * The carry-over a request that ended the run leaves behind (`aborted` or `fatal`; a retried
 * request never comes here).
 *
 * - The request **committed** (`completed`, then stopped while its calls waited or ran): MMSP
 *   holds the assistant turn and its tool calls, so they can only be answered structurally, with
 *   the outputs on record. The engine gave every call one: the next request is rejected for an
 *   unanswered tool_use (issue #33).
 * - The request **did not commit**: the outputs in its input (they pair with the turn before)
 *   stay as they are; the text input and everything this attempt produced are flattened into
 *   one `[turn_aborted]` text.
 */
export function buildCarryOver(attemptInput: AmspRecord[], attempt: Attempt): AmspRecord[] {
  return attempt.outcome.status === "completed"
    ? attempt.toolOutputs
    : flatten(attemptInput, attempt);
}

/**
 * The uncommitted case: the input's structured outputs, then one `[turn_aborted]` text holding
 * the text input and the attempt's output. A text input that is itself a synthetic block (an
 * earlier run's `[turn_aborted]`, or this turn's `[turn_retried]`) is unwrapped and merged, so
 * the block never nests or grows without bound, and its `[request_error]` line — an older
 * failure's — is dropped: the block ends with this attempt's line alone, or none after a user
 * interruption.
 *
 * TODO(multimodal): images in the input are lost here — the block has no transcription for
 * them yet.
 */
function flatten(attemptInput: AmspRecord[], attempt: Attempt): AmspRecord[] {
  const lines: string[] = [];
  for (const record of attemptInput) {
    if (!isText(record)) continue;
    const text = textOf(record);
    const inner = unwrapSyntheticBlock(text);
    if (inner === null) lines.push(transcribeUserInput(text));
    else {
      const kept = stripRequestErrorLines(inner);
      if (kept) lines.push(kept);
    }
  }
  lines.push(...transcribeAttempt(attempt));
  const error = requestErrorLine(attempt.outcome);
  if (error !== null) lines.push(error);
  return [...attemptInput.filter(isToolOutput), userText(buildTurnAbortedBlock(lines))];
}

/**
 * A reconnect's input: the turn's input as it is (structure and images kept), then one
 * `[turn_retried]` text holding what every failed attempt produced so far (`lines`, which the
 * caller accumulates with `transcribeAttempt`) and closed by a single `[request_error]` line,
 * the latest failure's. The model reads why the request failed and carries on from what it
 * already wrote instead of running the tools again. With nothing to say, the input alone.
 */
export function withRetriedBlock(
  input: AmspRecord[],
  lines: readonly string[],
  latest: LLMOutcome,
): AmspRecord[] {
  const error = requestErrorLine(latest);
  if (lines.length === 0 && error === null) return input;
  const block = error === null ? lines : [...lines, error];
  return [...input, userText(buildTurnRetriedBlock(block))];
}

/** One attempt's output as tagged lines: thinking and text in production order, then calls, then outputs. */
export function transcribeAttempt(attempt: Attempt): string[] {
  const lines: string[] = [];
  for (const segment of attempt.segments) {
    const payload = segment.payload as { type?: string };
    if (payload.type === "thinking") {
      lines.push(transcribeThinking((segment.payload as ThinkingPayload).thinking));
    } else if (payload.type === "text") {
      lines.push(transcribeText((segment.payload as TextPayload).text));
    }
  }
  for (const call of attempt.toolCalls) {
    const { name, tool_call_id, arguments: args } = call.payload;
    lines.push(transcribeToolCall(name, tool_call_id, args));
  }
  for (const output of attempt.toolOutputs) {
    const payload = output.payload as ToolCallOutputPayload;
    lines.push(
      transcribeToolCallOutput(payload.tool_call_id, payload.status ?? "completed", payload.output),
    );
  }
  return lines;
}

/**
 * The `[request_error]` line of a failed outcome (`fatal` or `retryable`, with whatever code
 * and text it carries — an idle timeout has a code and no text), or null for an outcome that is
 * no failure: a completed request, or a user interruption.
 */
function requestErrorLine(outcome: LLMOutcome): string | null {
  if (!isFailure(outcome)) return null;
  if (outcome.errorCode === undefined && outcome.errorMessage === undefined) return null;
  return transcribeRequestError(outcome.errorCode, outcome.errorMessage);
}

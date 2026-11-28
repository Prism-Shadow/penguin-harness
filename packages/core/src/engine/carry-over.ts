/**
 * Carry-over: what a turn that did not go through still owes the model, built from what the
 * attempt produced. Pure. The synthetic messages built here are sent to the model only and
 * never written to Trace — a resume rebuilds from the original records instead.
 */
import { userText } from "@prismshadow/amsp/records";
import type {
  AmspRecord,
  TextPayload,
  ThinkingPayload,
  ToolCallOutputPayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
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
import type { LLMOutcome } from "../interfaces/index.js";
import { interruptedOutput } from "./tool-calls.js";

/** What one attempt at a turn produced, as the builders here read it. */
export interface Attempt {
  /** How the attempt's request ended. */
  outcome: LLMOutcome;
  /** The complete thinking/text segments the model produced, partial ones finalized on interruption included. */
  assistantSegments: AmspRecord[];
  /** The tool calls the model issued, in call order. */
  toolCalls: AmspRecord<ToolCallPayload>[];
  /** The outputs answering them, in call order. */
  toolOutputs: AmspRecord[];
}

const typeOf = (msg: AmspRecord): string | undefined => (msg.payload as { type?: string }).type;

/**
 * What a turn that ends the run leaves to be resent, from the attempt's input and what it
 * produced. Only for the statuses that end a run (`aborted`, `fatal`); a retried attempt's
 * input is `withRetriedTurns`'s.
 *
 * - The request completed: its assistant turn, tool calls included, is committed to the model's
 *   history, so what is owed is one structured output per committed call — flattening them
 *   would leave a committed tool_call unanswered and the next request rejected. A call the
 *   interruption kept from finishing gets an interrupted placeholder.
 * - The request did not complete: nothing of it is committed. The structured outputs in its
 *   input, which pair with the previous completed turn, stay as they are; everything else — the
 *   text input and what the attempt produced — is flattened into one `[turn_aborted]` user text.
 */
export function carryOverAfter(attemptInput: AmspRecord[], attempt: Attempt): AmspRecord[] {
  if (attempt.outcome.status !== "completed") return flatten(attemptInput, attempt);
  const answered = new Set(
    attempt.toolOutputs.map((o) => (o.payload as { tool_call_id?: string }).tool_call_id),
  );
  const backfill = attempt.toolCalls
    .filter((call) => !answered.has(call.payload.tool_call_id))
    .map((call) => interruptedOutput(call.payload.tool_call_id));
  return backfill.length ? [...attempt.toolOutputs, ...backfill] : attempt.toolOutputs;
}

/**
 * The input of the next attempt at a turn whose earlier attempts failed: the original input as
 * it is (structure and images preserved), then one `[turn_retried]` text holding what each
 * failed attempt had produced, closed by one `[request_error]` line with the latest failure's
 * code and text. Rebuilt from scratch for every attempt, so a turn retried five times still
 * carries one such line. The model reads why the request failed and carries on from what it had
 * written, instead of being handed the same input with no word of what happened.
 */
export function withRetriedTurns(input: AmspRecord[], failed: Attempt[]): AmspRecord[] {
  const lines = failed.flatMap(transcribe);
  const last = failed.at(-1);
  const error = last ? requestErrorLine(last.outcome) : null;
  if (error !== null) lines.push(error);
  if (lines.length === 0) return input;
  return [...input, userText(buildTurnRetriedBlock(lines))];
}

/**
 * The carry-over of an attempt that committed nothing: the input's structured tool outputs,
 * then one `[turn_aborted]` text.
 *
 * Only text input is kept in the block — an image in the input is lost here, since the block
 * has no transcription for one.
 */
function flatten(attemptInput: AmspRecord[], attempt: Attempt): AmspRecord[] {
  const structured = attemptInput.filter((m) => typeOf(m) === "tool_call_output");
  const texts = attemptInput.filter((m) => typeOf(m) === "text");
  return [...structured, userText(turnAbortedText(texts, attempt))];
}

/**
 * The `[turn_aborted]` block: the text input, what the attempt produced, and — after a failure
 * — one `[request_error]` line, so the next request tells the model why the turn is sent again.
 * A text input that is itself a synthetic block (an earlier run's `[turn_aborted]`, or this
 * turn's `[turn_retried]`) is merged in by its inner lines, keeping one level; its own
 * request_error line describes an older failure and is dropped, so there is never more than
 * one. A user interruption carries no error and leaves none.
 */
function turnAbortedText(texts: AmspRecord[], attempt: Attempt): string {
  const lines: string[] = [];
  for (const msg of texts) {
    const text = (msg.payload as TextPayload).text;
    const inner = unwrapSyntheticBlock(text);
    if (inner === null) {
      lines.push(transcribeUserInput(text));
      continue;
    }
    const kept = stripRequestErrorLines(inner);
    if (kept) lines.push(kept);
  }
  lines.push(...transcribe(attempt));
  const error = requestErrorLine(attempt.outcome);
  if (error !== null) lines.push(error);
  return buildTurnAbortedBlock(lines);
}

/**
 * The `[request_error]` line for a failed attempt's outcome (`fatal` or `retryable`, with
 * whatever code and text it carries — an idle timeout has a code and no text), or null for an
 * outcome that is no failure: a completed request, or a user interruption.
 */
function requestErrorLine(outcome: LLMOutcome): string | null {
  if (outcome.status !== "fatal" && outcome.status !== "retryable") return null;
  if (outcome.errorCode === undefined && outcome.errorMessage === undefined) return null;
  return transcribeRequestError(outcome.errorCode, outcome.errorMessage);
}

/** What an attempt produced as tagged lines: its thinking and text in production order, its calls, then their outputs. */
function transcribe(attempt: Attempt): string[] {
  const lines: string[] = [];
  for (const segment of attempt.assistantSegments) {
    if (typeOf(segment) === "thinking") {
      lines.push(transcribeThinking((segment.payload as ThinkingPayload).thinking));
    } else if (typeOf(segment) === "text") {
      lines.push(transcribeText((segment.payload as TextPayload).text));
    }
  }
  for (const call of attempt.toolCalls) {
    const p = call.payload;
    lines.push(transcribeToolCall(p.name, p.tool_call_id, p.arguments));
  }
  for (const output of attempt.toolOutputs) {
    const p = output.payload as ToolCallOutputPayload;
    lines.push(transcribeToolCallOutput(p.tool_call_id, p.status ?? "completed", p.output));
  }
  return lines;
}

/**
 * A summarize compaction's requests: the compaction Prompt sent to the running LLM object, the
 * tool rounds a reply that is not the summary gets, and the retries — until the summary is
 * had, it is clear none will be, or the user stops it. What happens to the context afterwards
 * is the engine's business; this loop only reports how it ended.
 *
 * The requests go out like a turn's, on the same LLM object with the toolset unchanged, and
 * each only appends to the history the one before it left: a changed request prefix would
 * invalidate the provider's prompt cache exactly when the context is largest.
 *
 * - A committed reply that holds the summary ends the loop with it.
 * - Any other committed reply has its calls answered — run while a round is left and the gate
 *   and the approval allow, refused otherwise — and is followed by the reminder line, at most
 *   `maxRounds` times.
 * - A transport-class failure is waited out on the reconnect ladder, counted across the whole
 *   compaction; a refusal over images is sent again at once with the images replaced.
 * - Anything else ends the loop without a summary: a refusal, a reply cut at its output cap, a
 *   spent ladder, rounds used up.
 */
import { isCompleteModelMessage, userText } from "@prismshadow/amsp/records";
import type {
  AmspRecord,
  ErrorCode,
  TextPayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import { extractSummary, summaryInTags } from "@prismshadow/amsp/markers";
import type { ApproveFn, LLMOutcome } from "../interfaces/index.js";
import { errorMessage } from "../internal/error-message.js";
import { MergeQueue } from "../internal/merge-queue.js";
import type { CompactionSettings, CompactionToolGate } from "./compaction-policy.js";
import type { ReconnectLadder } from "./reconnect.js";
import { imageRejection } from "./refusal.js";
import { hasInputImages, replaceInputImages } from "./rejected-images.js";
import { drain, runRequest } from "./request.js";
import type { RequestHost } from "./request.js";
import { decideAndRun, interruptedOutput, outputsByCall, toolErrorOutput } from "./tool-calls.js";

/** What the loop needs besides the settings in force. */
export interface SummarizeDeps {
  host: RequestHost;
  ladder: ReconnectLadder;
  /** Transport-class retries the whole compaction may make. */
  maxReconnects: number;
  /** Which calls a tool round may run; absent: none. */
  gate: CompactionToolGate | undefined;
}

/** Why a compaction got no summary: the error pair its `compaction_end` carries. */
export interface NoSummary {
  errorCode: ErrorCode;
  errorMessage?: string;
}

/** How the requests of a summarize compaction ended. */
export interface SummarizeRun {
  end:
    | { kind: "summary"; summary: string }
    | { kind: "no_summary"; error: NoSummary }
    | { kind: "aborted" };
  /** The requests that were not tool rounds, failed attempts and retries included: `compaction_end.attempt`. */
  attempts: number;
  /**
   * What the old context is still owed if it is kept: the folded input while no reply was
   * committed (only a `completed` request commits), else the outputs answering the latest
   * committed reply's calls — the folded input then lives in the LLM object's history and must
   * never be resent, since a strict provider rejects the duplicates as stale tool_results.
   */
  owed: AmspRecord[];
}

const NO_ROUND_LEFT = "the compaction request expects a summary, not tool calls";

/** A failure the ladder waits out: a reply cut at its output cap is final. */
const isTransient = (outcome: LLMOutcome): boolean =>
  outcome.status === "retryable" && outcome.errorCode !== "output_truncated";

/**
 * Runs the requests. `folded` goes out ahead of the Prompt as one user turn — this turn's tool
 * results mid-Task, or the carry-over: an unanswered tool_use would get the compaction request
 * itself rejected. Between the caller's paired compaction events the stream carries each
 * request as `streamsInSpan` lets it through and every call with its decision and output; the
 * Prompt and the reminders are written to the Trace only.
 */
export async function* summarize(
  deps: SummarizeDeps,
  settings: CompactionSettings,
  folded: AmspRecord[],
  approve: ApproveFn,
  signal?: AbortSignal,
): AsyncGenerator<AmspRecord, SummarizeRun> {
  const { host, ladder, maxReconnects, gate } = deps;
  const maxRounds = settings.maxRounds ?? 0;
  // Tool results were written when they were produced and the carry-over's synthetic content
  // is never written; the Prompt and each reminder are written here, to the closing file.
  const line = async (text: string): Promise<AmspRecord> => {
    const msg = userText(text);
    await host.write(msg);
    return msg;
  };
  let requests = 0;
  let rounds = 0;
  let transport = 0;
  let owed = folded;
  let end: SummarizeRun["end"];
  let input = [...folded, await line(settings.prompt)];
  for (;;) {
    if (signal?.aborted) {
      end = { kind: "aborted" };
      break;
    }
    const attemptInput = input;
    const partials = { text: false, thinking: false };
    const reply = yield* runRequest(host, attemptInput, {
      signal,
      priorAttempts: requests - rounds,
      settle: (raw) => {
        // A refusal of an input that holds images is retried at once without them; any other
        // failure announces the ladder's wait when it is one the ladder waits out.
        const rejection = imageRejection(raw, attemptInput);
        if (rejection !== null) return { outcome: rejection, retryInMs: 0 };
        return {
          outcome: raw,
          retryInMs: isTransient(raw) ? ladder.delayMs(transport + 1, maxReconnects) : undefined,
        };
      },
      streams: (msg) => streamsInSpan(msg, partials),
    });
    const outcome = reply.outcome;
    requests += 1;
    if (outcome.status === "aborted") {
      end = { kind: "aborted" };
      break;
    }
    if (outcome.status === "completed") {
      const text = reply.assistantSegments
        .filter((m) => (m.payload as { type?: string }).type === "text")
        .map((m) => (m.payload as TextPayload).text)
        .join("");
      const called = reply.toolCalls.length > 0;
      const roundLeft = rounds < maxRounds;
      const summary = summaryOf(text, called);
      owed = called
        ? yield* answerCalls(host, reply.toolCalls, roundLeft ? gate : undefined, approve, signal)
        : [];
      // A stop while the calls are answered counts the reply as a round, not an attempt.
      if (signal?.aborted) {
        rounds += 1;
        end = { kind: "aborted" };
        break;
      }
      if (summary !== null) {
        end = { kind: "summary", summary };
        break;
      }
      const reminder =
        roundLeft && settings.reminder?.trim()
          ? fillReminder(settings.reminder, rounds + 1, maxRounds)
          : "";
      // Nothing more is sent: the allowance is used up, or there is nothing to send.
      if (!roundLeft || (owed.length === 0 && reminder === "")) {
        end = {
          kind: "no_summary",
          error: {
            errorCode: "malformed",
            errorMessage: called
              ? "the response called tools instead of writing a summary"
              : "the response contained no usable summary",
          },
        };
        break;
      }
      rounds += 1;
      input = reminder === "" ? owed : [...owed, await line(reminder)];
      continue;
    }
    // Not committed: the input is still owed in full, so every resend below starts from it.
    end = {
      kind: "no_summary",
      error: {
        errorCode: outcome.errorCode ?? "malformed",
        ...(outcome.errorMessage !== undefined ? { errorMessage: outcome.errorMessage } : {}),
      },
    };
    if (outcome.errorCode === "image_rejected" && hasInputImages(input)) {
      input = replaceInputImages(input);
      continue;
    }
    if (!isTransient(outcome) || transport >= maxReconnects) break;
    transport += 1;
    if (!(await ladder.wait(transport, signal))) {
      end = { kind: "aborted" };
      break;
    }
  }
  // A stop that lands before the context is handed off is a stop.
  if (end.kind === "no_summary" && signal?.aborted) end = { kind: "aborted" };
  return { end, attempts: requests - rounds, owed };
}

/**
 * Answers every call of a committed compaction reply, in call order: refused at once when no
 * round is left (`gate` absent) or by the gate, else through the approval boundary as a turn's
 * call is. On an interruption every call still without an output gets an aborted placeholder,
 * written and streamed, so the old context stays pairable and a resume reads the same pairing.
 * The outputs are the next request's input.
 */
async function* answerCalls(
  host: RequestHost,
  toolCalls: AmspRecord<ToolCallPayload>[],
  gate: CompactionToolGate | undefined,
  approve: ApproveFn,
  signal?: AbortSignal,
): AsyncGenerator<AmspRecord, AmspRecord[]> {
  // One output per tool_call_id: a provider reusing an id is answered once, as in a turn.
  const ids = toolCalls.map((call) => call.payload.tool_call_id);
  const calls = toolCalls.filter((call, i) => ids.indexOf(call.payload.tool_call_id) === i);
  const run = { queue: new MergeQueue(), outputs: [] as AmspRecord[] };
  run.queue.addProducer();
  const drive = (async () => {
    try {
      for (const call of calls) {
        if (signal?.aborted) break;
        const refusal = refusalOf(call, gate);
        if (refusal === null) {
          await decideAndRun(host, call, run, approve, signal);
          continue;
        }
        const refused = toolErrorOutput(call.payload.tool_call_id, refusal);
        run.queue.push(refused);
        await host.write(refused);
        run.outputs.push(refused);
      }
    } finally {
      run.queue.removeProducer();
    }
  })();
  yield* drain(run.queue);
  await drive;
  const found = outputsByCall(ids, run.outputs);
  const answered: AmspRecord[] = [];
  for (const [i, call] of calls.entries()) {
    let out = found[i];
    if (!out) {
      out = interruptedOutput(call.payload.tool_call_id);
      await host.write(out);
      yield out;
    }
    answered.push(out);
  }
  return answered;
}

/** Why a compaction call may not run (its `[tool error]` text), or null when it may: no round left (no gate), or the gate's refusal — a gate that throws refuses with its message. */
function refusalOf(
  toolCall: AmspRecord<ToolCallPayload>,
  gate: CompactionToolGate | undefined,
): string | null {
  if (gate === undefined) return NO_ROUND_LEFT;
  try {
    const verdict = gate(toolCall);
    return verdict.allow ? null : verdict.reason;
  } catch (err) {
    return errorMessage(err);
  }
}

/**
 * The summary a committed compaction reply holds, or null. Text only: whatever extracts
 * non-empty — the lenient rule, which takes a tagless reply. Beside tool calls only a closed,
 * non-empty `[summary]` block is one; the text is then a preamble.
 */
function summaryOf(text: string, calledTools: boolean): string | null {
  if (calledTools) {
    const tagged = summaryInTags(text);
    if (!tagged?.closed || tagged.text === "") return null;
  }
  return extractSummary(text) || null;
}

/** The reminder line, `{{ROUNDS_USED}}` and `{{ROUNDS_LEFT}}` filled. */
function fillReminder(template: string, used: number, max: number): string {
  return template
    .replaceAll("{{ROUNDS_USED}}", String(used))
    .replaceAll("{{ROUNDS_LEFT}}", String(max - used));
}

/**
 * Whether a compaction request's record rides the output stream (every record is written, and
 * its token_usage always rides): the partial thinking, text and tool-call fragments verbatim —
 * all three phases, so a live tail opens and closes its fragment and a join mid-compaction is
 * seeded with the accumulated prefix — and the complete tool calls, as a turn streams them; a
 * complete thinking or text only when no partial of its kind carried content, and never a
 * blank one — so consumers see each character once.
 */
function streamsInSpan(msg: AmspRecord, partials: { text: boolean; thinking: boolean }): boolean {
  const p = msg.payload as { type?: string; text?: string; thinking?: string };
  if (p.type === "partial_text") {
    if (typeof p.text === "string" && p.text !== "") partials.text = true;
    return true;
  }
  if (p.type === "partial_thinking") {
    if (typeof p.thinking === "string" && p.thinking !== "") partials.thinking = true;
    return true;
  }
  if (p.type === "partial_tool_call") return true;
  if (!isCompleteModelMessage(msg)) return false;
  if (p.type === "text") return !partials.text && p.text !== "";
  if (p.type === "thinking") return !partials.thinking && p.thinking !== "";
  return p.type === "tool_call";
}

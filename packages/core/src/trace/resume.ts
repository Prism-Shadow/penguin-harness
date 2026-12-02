/**
 * Trace replay — the core of Session resume.
 *
 * Replay produces two results: the **history** injected via setHistory (committed turns only),
 * and the **carry-over** input resent with the first `run` after resume. Resume is **best-effort**:
 * Trace only records real messages, so synthesized carry-over (`[turn_aborted]` flattening, pairing
 * placeholders) is never written to Trace — replay reconstructs from the original messages
 * (unanswered input is resent as-is, pairing placeholders are resynthesized as needed). History is
 * guaranteed to be **structurally valid** (turns complete, tool_call pairs matched), not a
 * byte-for-byte match of what MMSP actually received; incomplete model output (thinking/text)
 * is allowed to be lost.
 *
 * Messages are attributed to a Request by **position**, not by content inspection:
 *   - Input = user-side messages accumulated after the previous `request` `stop` (the first
 *     Request is `session_meta`) and before this `start` (messages are written to Trace before
 *     being sent with the request); user-side messages that land between `start` and `stop`
 *     (output from parallel tools completing during the request) count toward the **next** turn's
 *     input.
 *   - Output = assistant messages between this `start` and `stop`.
 *
 * Task records (`task_begin` / `task_end`) are events and take no part in this attribution.
 *
 * Determination order: first check whether the file's context is closed — by a completed
 * compaction, or by a model switch whose `session_update` is still pending (see
 * context-state.ts in @prismshadow/amsp/records); then evaluate turn by turn (completed turns go
 * to history, others are dropped wholesale while keeping outputs paired with already-committed
 * tool_calls — a turn whose provider rejected an image gives its input back with every image
 * replaced by the note the engine resent it with); finally, the remaining input is the
 * carry-over, with pairing backfill applied. A file closed by a pending switch alone is replayed
 * turn by turn first, and its result is then turned into a closed one.
 * Docs: /docs/sessions-and-traces § "Session recovery".
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import {
  closingCompaction,
  emptyTokenCounts,
  isCompleteModelMessage,
  isEventMessage,
  isSessionMeta,
  latestUpdatedModel,
  pendingModel,
  toolCallOutput,
  updatedModel,
  userText,
} from "@prismshadow/amsp/records";
import {
  buildCompactionHandoff,
  closingSpan,
  lastCompletedReply,
} from "../engine/compaction-carry.js";
import { replaceInputImages } from "../engine/rejected-images.js";
import { approximateMessagesTokens, approximateTokens } from "../llm/context-limits.js";
import { usableTargetContextCeiling } from "../llm/switch-budget.js";
import { projectWireMessages, type TurnOriginIdentity } from "../llm/wire-projection.js";
import { updateSystemPromptModelIdentity } from "../state/prompt-identity.js";
import type {
  CompactionBeginPayload,
  CompactionMode,
  CompactionReason,
  CompleteModelMessage,
  AmspRecord,
  RequestBeginPayload,
  RequestEndPayload,
  SessionMetaMessage,
  TokenCounts,
  TokenUsagePayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import {
  buildContextSummaryText,
  buildModelSwitchMessage,
  extractSummary,
  MARKER_TAGS,
  parseInPlaceModelSwitch,
  startsWithMarker,
} from "@prismshadow/amsp/markers";

/** Replay result: all the state needed to resume a Session. */
export interface ResumeResult {
  /** Committed history (complete model_msg, in order), injected in one shot via setHistory; empty on compaction closure. */
  history: CompleteModelMessage[];
  /** Index-aligned origin model identity for each record in `history`, tracked across `session_meta` and mid-shard `session_update` records. */
  historyOrigins?: (TurnOriginIdentity | undefined)[];
  /**
   * Pending input (carry-over): resent alongside new input with the first `run` after resume.
   * Already includes pairing-backfill placeholders — placeholders exist only in memory
   * (synthesized carry-over is never written to Trace) and are resynthesized on each resume.
   */
  carryOver: AmspRecord[];
  /** Index-aligned origin model identity for each record in `carryOver`. */
  carryOverOrigins?: (TurnOriginIdentity | undefined)[];
  /**
   * This file's context is closed (file-level) — by a completed compaction (or a pre-PRFC-0043
   * trailing uncompacted `session_update` that exceeds the target's usable context ceiling):
   * resume starts a new, empty context.
   */
  contextClosed: boolean;
  /**
   * The text the next context opens with when this file's context is closed, prepended to the
   * next run's input: the `[context_summary]` (or the hand-off note) rebuilt from the closing
   * compaction; for a legacy over-ceiling switch with no compaction, the `[model_switch_from]`
   * handoff regenerated from this file.
   */
  pendingSummary?: AmspRecord;
  /** The model a trailing `session_update` names when no `request_begin` followed it. */
  pendingModel?: { provider: string; model_id: string };
  /**
   * The latest model in force on this shard (`session_meta` advanced by every `session_update`
   * in sequence, whether or not later requests ran on it).
   */
  activeModel?: { provider: string; model_id: string };
  /**
   * The `[context_summary]` this file's context opened with — or the `[model_switch_from]`
   * handoff a model switch opened it with instead — while no turn has completed on it: its
   * first pending input (so it is in `carryOver` too). A model switch away from such a context
   * writes it at the head of the next file (see ContextEngine's `openingSummary`).
   */
  openingSummary?: AmspRecord;
  /** Session-level cumulative Token carry-over (the session value from the last token_usage). */
  sessionTokens: TokenCounts;
  /** The request.total from the last token_usage (context usage figure). */
  lastRequestTotal: number;
  /** Session cumulative turn count carry-over (count of completed requests). */
  sessionTurns: number;
  /** Rendering view: this context's complete model_msg plus key event_msg entries (including interrupted turns and their markers); empty on compaction closure. */
  renderMessages: AmspRecord[];
  /** The file's first session_meta; null if missing (unresumable — the caller reports the error). */
  meta: SessionMetaMessage | null;
  /**
   * A `compaction_begin` in this file has no matching `compaction_end`: the user quit (or the
   * process died) while the compaction ran. That compaction simply **failed** — the resume
   * path closes the span with a `failed` `compaction_end` before any new record lands, and
   * its half-written summary is discarded rather than reconstructed (best-effort: the
   * original context is still intact, and the standing threshold makes the compaction up at
   * the next trigger). Closing the span is what keeps the conversation that follows visible:
   * every reader treats messages between the paired events as compaction-internal, so an
   * unclosed span would hide everything appended after it (issue #288).
   */
  danglingCompaction?: { reason: CompactionReason; mode: CompactionMode };
}

/** Content of the pairing-backfill placeholder output (the tool hadn't finished and no output was persisted before the process exited). */
const PROCESS_EXIT_PLACEHOLDER = "[interrupted: process exited before the tool finished]";

/** Options for `parseTraceLines`. */
export interface ParseTraceLinesOptions {
  /**
   * Handling of a malformed line **in the middle** of the content (the trailing truncated
   * line is always tolerated and ignored, see `parseTraceLines`):
   *   - "skip" (default): drop that line and keep every parseable record. Reading a Trace back
   *     is best-effort — the corruption already happened, and throwing away the whole file
   *     helps no one. Replay is built to stay structurally valid with records missing (crash
   *     tolerance, pairing backfill), so surviving records still resume.
   *   - "throw": rethrow the JSON parse error. For validating untrusted input where damage
   *     should be reported instead of silently repaired (server-side Trace import).
   */
  onMalformed?: "skip" | "throw";
  /** Called for each skipped malformed middle line (1-based line number). Not called for the tolerated trailing truncated line. */
  onSkip?: (lineNumber: number, error: unknown) => void;
}

/**
 * Parse Trace JSONL content. Tolerates a **truncated last line** left behind by an abnormal
 * process exit (that line is silently ignored). A malformed line in the **middle** — e.g. a
 * record torn by the pre-fix concurrent-append interleaving (#215) — is skipped by default
 * (reported via `onSkip`), keeping every parseable record; pass `onMalformed: "throw"` to
 * make middle corruption a hard error instead.
 */
export function parseTraceLines(content: string, options?: ParseTraceLinesOptions): AmspRecord[] {
  const onMalformed = options?.onMalformed ?? "skip";
  const lines = content.split("\n");
  // Index of the last non-empty line, found with one backward scan up front. The malformed
  // branch below runs once per skipped line in skip mode, so rescanning the remainder there
  // (slice + every) would make widely damaged content O(n^2) — seconds of synchronous CPU on
  // the server history path for a large non-JSONL file.
  let lastNonEmptyIndex = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]!.trim().length > 0) {
      lastNonEmptyIndex = i;
      break;
    }
  }
  const out: AmspRecord[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line) continue;
    try {
      out.push(JSON.parse(line) as AmspRecord);
    } catch (err) {
      if (i === lastNonEmptyIndex) break; // truncated tail: expected crash artifact, ignore silently
      if (onMalformed === "throw") throw err;
      options?.onSkip?.(i + 1, err);
    }
  }
  return out;
}

/** Maximum count of skipped line numbers spelled out in the readTraceTolerant diagnostic. */
const SKIPPED_LINES_SHOWN = 20;

/**
 * Read and parse a Trace file, best-effort: tolerates a truncated last line, and skips
 * malformed middle lines (files damaged by the pre-fix concurrent-append bug, #215) while
 * keeping every parseable record. Skipped lines are diagnosed once per read on stderr, with
 * the spelled-out line-number list capped (a heavily damaged file can skip thousands).
 */
export async function readTraceTolerant(path: string): Promise<AmspRecord[]> {
  const skipped: number[] = [];
  const messages = parseTraceLines(await readFile(path, "utf8"), {
    onSkip: (lineNumber) => skipped.push(lineNumber),
  });
  if (skipped.length > 0) {
    const shown = skipped.slice(0, SKIPPED_LINES_SHOWN);
    const ellipsis = skipped.length > shown.length ? ", …" : "";
    process.stderr.write(
      `[trace] skipped ${skipped.length} malformed line(s) [${shown.join(", ")}${ellipsis}] in ${path}\n`,
    );
  }
  return messages;
}

/** A located Trace file: its path, containing date-directory name, and index. */
export interface LocatedTraceFile {
  path: string;
  dateDir: string;
  index: number;
}

const TRACE_FILE_RE = /^(.+)_(\d{3})\.jsonl$/;

/**
 * Locate the **highest-index** Trace file for a Session (one Trace file corresponds to one
 * complete model context). Scans `<tracesDir>/<yyyy-mm-dd>/<sessionId>_<index3>.jsonl`; returns
 * null if no match is found.
 */
export async function findLatestTraceFile(
  tracesDir: string,
  sessionId: string,
): Promise<LocatedTraceFile | null> {
  let best: LocatedTraceFile | null = null;
  for (const dateDir of await listDirs(tracesDir)) {
    for (const file of await listFiles(join(tracesDir, dateDir))) {
      const match = TRACE_FILE_RE.exec(file);
      if (!match || match[1] !== sessionId) continue;
      const index = Number(match[2]);
      if (!best || index > best.index) {
        best = { path: join(tracesDir, dateDir, file), dateDir, index };
      }
    }
  }
  return best;
}

/**
 * The id of the most recent Session under this Agent, determined by the timestamp embedded in
 * session_id (ids are zero-padded, so lexical order equals chronological order). Returns null if
 * there are no Sessions.
 */
export async function latestSessionId(tracesDir: string): Promise<string | null> {
  const dateDirs = (await listDirs(tracesDir)).sort((a, b) => b.localeCompare(a));
  for (const dateDir of dateDirs) {
    const files = (await listFiles(join(tracesDir, dateDir))).sort((a, b) => b.localeCompare(a));
    for (const file of files) {
      const match = TRACE_FILE_RE.exec(file);
      if (!match) continue;
      if (await hasResumableTraceContent(join(tracesDir, dateDir, file))) {
        return match[1]!;
      }
    }
  }
  return null;
}

async function hasResumableTraceContent(file: string): Promise<boolean> {
  try {
    const messages = await readTraceTolerant(file);
    return messages.some((msg) => !isSessionMeta(msg));
  } catch {
    return false;
  }
}

async function listDirs(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return []; // traces directory doesn't exist yet: no Sessions
  }
}

async function listFiles(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isFile()).map((e) => e.name);
  } catch {
    return [];
  }
}

function isRequestBegin(msg: AmspRecord): msg is AmspRecord<RequestBeginPayload> {
  return isEventMessage(msg) && (msg.payload as { type?: string }).type === "request_begin";
}

function isRequestEnd(msg: AmspRecord): msg is AmspRecord<RequestEndPayload> {
  return isEventMessage(msg) && (msg.payload as { type?: string }).type === "request_end";
}

/** A user-side complete model message: what a run sends as input. */
function isUserInput(msg: AmspRecord): boolean {
  return isCompleteModelMessage(msg) && (msg.payload as { role?: string }).role === "user";
}

/** Text alone: what a model switch carries to the next context (see ContextEngine's switchCarry). */
function isText(msg: AmspRecord): boolean {
  return (msg.payload as { type?: string }).type === "text";
}

/**
 * Whether the message is the text a context opened with: a `[context_summary]` user text (the
 * first input of a context a summarize compaction opened), or a user text that is one whole
 * `[model_switch_from]` block naming `sessionId`, the file's own Session (the handoff a model
 * switch opened it with when it could not summarize — a `/model` conversation's first message
 * names the Session it came from, and is the user's Prompt). Read off the text because no field
 * marks the record (see the markers module's consumption boundary for why that is safe here).
 */
function isOpeningText(msg: AmspRecord, sessionId: string | undefined): boolean {
  const p = msg.payload as { type?: string; role?: string; text?: string };
  if (p.type !== "text" || p.role !== "user") return false;
  const text = p.text ?? "";
  return (
    startsWithMarker(text, MARKER_TAGS.contextSummary) ||
    parseInPlaceModelSwitch(text, sessionId) !== null
  );
}

function toolCallOutputId(msg: AmspRecord): string | null {
  const p = msg.payload as { type?: string; tool_call_id?: string };
  return p.type === "tool_call_output" ? (p.tool_call_id ?? null) : null;
}

export interface ResumeTraceOptions {
  /** Absolute path of the file `messages` were read from, which the rebuilt opening names. */
  tracePath?: string;
  /** The hand-off note's template in force at resume (see CompactionSettings.handoffNote). */
  handoffNote?: string;
  /**
   * Target model's `context_window` (when known): if a pre-PRFC-0043 shard ends with a trailing
   * uncompacted `session_update` whose projected turns meet or exceed the target's usable
   * context ceiling, replay falls back to `[model_switch_from]` closure instead of keeping the
   * turns open.
   */
  targetContextWindow?: unknown;
  /** Whether the target model supports vision inputs (used when projecting legacy trailing-switch shards). */
  targetModelHasVision?: boolean;
  /** True when the shard carries a PRFC-0043 span-origin ledger, disabling legacy pre-PRFC-0043 switch fallback. */
  knownModernShard?: boolean;
}

/**
 * Replay a Trace file (the current context), reconstructing history and carry-over input.
 * Input is the message sequence parsed by `readTraceTolerant`.
 */
export function resumeTrace(messages: AmspRecord[], opts: ResumeTraceOptions = {}): ResumeResult {
  const meta = (messages.find(isSessionMeta) as SessionMetaMessage | undefined) ?? null;
  const metaModel =
    meta && typeof meta.payload.provider === "string" && typeof meta.payload.model_id === "string"
      ? { provider: meta.payload.provider, model_id: meta.payload.model_id }
      : undefined;
  const latestModel = latestUpdatedModel(messages) ?? metaModel;
  const sessionTokens = lastSessionTokens(messages);
  const lastRequestTotal = lastRequestTotalOf(messages);

  // —— First check the file-level case: the context is closed by a completed compaction (its last
  // compaction_end is `completed` and no request_begin follows). Closing switches always write a
  // completed compaction pair before `session_update`; uncompacted `session_update` records
  // advance the active model in place unless legacy ceiling fallback triggers below.
  const switched = pendingModel(messages);
  const switchAt = switched === undefined ? -1 : lastModelUpdate(messages);
  /** User-side input behind index `from`: text alone before the pending switch, as is after it. */
  const inputBehind = (from: number): AmspRecord[] =>
    messages
      .slice(from + 1)
      .map((msg, i) => ({ msg, at: from + 1 + i }))
      .filter(({ msg }) => isUserInput(msg))
      .filter(({ msg, at }) => (at < switchAt ? isText(msg) : toolCallOutputId(msg) === null))
      .map(({ msg }) => msg);
  const closed = (carryOver: AmspRecord[], opening: AmspRecord | undefined): ResumeResult => ({
    history: [],
    carryOver,
    contextClosed: true,
    ...(opening !== undefined ? { pendingSummary: opening } : {}),
    ...(switched !== undefined ? { pendingModel: switched } : {}),
    ...(latestModel !== undefined ? { activeModel: latestModel } : {}),
    sessionTokens,
    lastRequestTotal: 0, // new context has no usage yet
    sessionTurns: 0, // turn count resets when a context closes
    renderMessages: [],
    meta,
  });
  const closing = closingCompaction(messages);
  if (closing) {
    const p = closing.payload;
    const closingIdx = messages.lastIndexOf(closing);
    // Input written behind the compaction_end is the next context's own (rule 3 leaves no
    // tool output: the calls it answered stay with the closed context).
    const behind = inputBehind(closingIdx);
    if (p.mode !== "summarize") return closed(behind, undefined);
    // The opening the live engine wrote, rebuilt by the functions it used (compaction-carry).
    const { tracePath, handoffNote } = opts;
    if (p.error_code === undefined && p.error_message === undefined) {
      // A full summary: the text of the span's last completed Request, even an empty one (an
      // earlier one is a tool round's reply, never the summary). Always rebuilt in the current
      // [context_summary] form — extractSummary itself still accepts the old <summary> tags an
      // old Trace may contain.
      const summaryText = extractSummary(lastCompletedReply(closingSpan(messages)));
      if (summaryText !== "") {
        return closed(behind, userText(buildContextSummaryText(summaryText, tracePath)));
      }
      // The compaction output extracts to an **empty** summary: only a pre-#83 engine could
      // have written such a "completed" closure (a compaction never adopts an empty
      // summary, which would erase the task state). Void the closure and fall through to
      // turn-by-turn replay — the original context this file still holds is restored, and
      // the committed compaction turn stays in history like any committed turn.
    } else {
      // Closing compaction ended with an error pair: `error_code: "unavailable"` followed by
      // `session_update` is produced exclusively by `handOverContext` (a switch whose outgoing
      // model was unreachable or had summarization disabled), so rebuild `switchHandoff`
      // (`[model_switch_from]`) naming the outgoing model active right before `closing`. Other
      // degraded compactions (`rate_limited`, `rejected`, etc.) rebuild `buildCompactionHandoff`.
      if (
        p.error_code === "unavailable" &&
        switched !== undefined &&
        switchAt > closingIdx &&
        meta
      ) {
        let outgoing = metaModel;
        let beginIdx = -1;
        for (let i = 0; i < closingIdx; i++) {
          const m = messages[i]!;
          const u = updatedModel(m);
          if (u !== undefined) outgoing = u;
          if (isEventMessage(m) && (m.payload as { type?: string }).type === "compaction_begin") {
            beginIdx = i;
          }
        }
        let lastCompletedBeforeBegin = -1;
        for (let i = beginIdx - 1; i >= 0; i--) {
          const m = messages[i]!;
          if (isRequestEnd(m) && m.payload.status === "completed") {
            lastCompletedBeforeBegin = i;
            break;
          }
        }
        const preSwitchText: AmspRecord[] = [];
        let insidePriorCompaction = false;
        for (let i = lastCompletedBeforeBegin + 1; i < beginIdx; i++) {
          const m = messages[i]!;
          if (isEventMessage(m)) {
            const t = (m.payload as { type?: string }).type;
            if (t === "compaction_begin") insidePriorCompaction = true;
            else if (t === "compaction_end") insidePriorCompaction = false;
            continue;
          }
          if (insidePriorCompaction || !isCompleteModelMessage(m)) continue;
          const mp = m.payload as { role?: string; type?: string };
          if (mp.role === "user" && mp.type === "text") preSwitchText.push(m);
        }
        if (outgoing) {
          return closed(
            [...preSwitchText, ...behind],
            userText(
              buildModelSwitchMessage({
                sessionId: meta.payload.session_id,
                ...(tracePath !== undefined ? { tracePath } : {}),
                workspace: meta.payload.workspace,
                prevProvider: outgoing.provider,
                prevModelId: outgoing.model_id,
              }),
            ),
          );
        }
      }
      return closed(
        behind,
        userText(buildCompactionHandoff(messages, { tracePath, template: handoffNote })),
      );
    }
  }

  // —— Turn-by-turn determination + pending-input convergence.
  const history: CompleteModelMessage[] = [];
  const historyOrigins: (TurnOriginIdentity | undefined)[] = [];
  /** Pending-input buffer: user-side messages not yet sent with any committed Request. */
  let pending: AmspRecord[] = [];
  let pendingOrigins: (TurnOriginIdentity | undefined)[] = [];
  /** The current Request's input snapshot (frozen at begin) and its outputs. */
  let snapshot: AmspRecord[] = [];
  let snapshotOrigins: (TurnOriginIdentity | undefined)[] = [];
  let outputs: CompleteModelMessage[] = [];
  let inRequest = false;
  /** Model active at the current point in the shard (`session_meta` advanced by `session_update`). */
  let currentModel = metaModel;
  /** Zero-based model-span ordinal (`0` = `session_meta`, incremented on each `session_update`). */
  let currentSpanIndex = 0;
  /** Zero-based committed `request_end("completed")` ordinal in this shard. */
  let committedRequestIndex = 0;
  /** Most recent serialized toolset (`tool_list_ready`) active at the current point in the shard. */
  let activeToolsJson: string | undefined;
  /** True once any `request_begin` occurs after an earlier `session_update` (proving a modern PRFC-0043 shard). */
  let sawMidShardSwitchBeforeRequest = false;
  /** Model active immediately before the last `session_update` (for legacy handoff fallback). */
  let prevModelBeforeLastSwitch = metaModel;
  const toOrigin = (
    m: { provider: string; model_id: string } | undefined,
    reqIdx?: number,
  ): TurnOriginIdentity | undefined =>
    m
      ? {
          provider: m.provider,
          modelId: m.model_id,
          spanIndex: currentSpanIndex,
          ...(reqIdx !== undefined ? { requestIndex: reqIdx } : {}),
          ...(activeToolsJson !== undefined ? { toolsJson: activeToolsJson } : {}),
        }
      : undefined;
  /** Whether we're between a matched pair of compaction events: the compaction prompt in this
   * span is not conversational input and must not be resent as-is if uncommitted. */
  let inCompaction = false;
  /** The last compaction_begin still waiting for its end (null once matched): a non-null value at the end of the file is a compaction the user quit out of, closed as failed by the resume path (see ResumeResult.danglingCompaction). */
  let danglingBegin: AmspRecord<CompactionBeginPayload> | null = null;
  /** Ids of tool_calls that are committed (in history) and ids of outputs that are paired (in
   * history input). */
  const committedCallIds = new Set<string>();
  const committedCallOrigins = new Map<string, TurnOriginIdentity | undefined>();
  const answeredIds = new Set<string>();
  let sessionTurns = 0;
  const renderMessages: AmspRecord[] = [];

  const placeholderFor = (id: string): CompleteModelMessage =>
    toolCallOutput({
      output: PROCESS_EXIT_PLACEHOLDER,
      toolCallId: id,
      status: "aborted",
    }) as CompleteModelMessage;

  const dropUncommittedRound = (): void => {
    // Uncommitted turn: the whole turn is excluded from history. Its **original input** (user
    // text/images and structured tool output) goes back into the pending buffer as-is — best
    // effort to resend "the last input that got no response"; incomplete model output
    // (thinking/text) is allowed to be lost.
    // Exception: a failed compaction turn's compaction prompt is not conversational input and is
    // not reclaimed (structured output is still reclaimed, subject to eligibility filtering).
    const keptMsgs: AmspRecord[] = [];
    const keptOrigins: (TurnOriginIdentity | undefined)[] = [];
    for (let i = 0; i < snapshot.length; i++) {
      const m = snapshot[i]!;
      if (!inCompaction || toolCallOutputId(m) !== null) {
        keptMsgs.push(m);
        keptOrigins.push(snapshotOrigins[i]);
      }
    }
    pending = [...keptMsgs, ...pending];
    pendingOrigins = [...keptOrigins, ...pendingOrigins];
    snapshot = [];
    snapshotOrigins = [];
    outputs = [];
    inRequest = false;
  };

  for (const msg of messages) {
    if (isSessionMeta(msg)) continue;

    if (isRequestBegin(msg)) {
      // Defensive: the previous turn had begin but no end (shouldn't happen mid-file — a process
      // exit only affects the tail) — treat it as uncommitted.
      if (inRequest) dropUncommittedRound();
      if (currentSpanIndex > 0) sawMidShardSwitchBeforeRequest = true;
      inRequest = true;
      snapshot = pending;
      snapshotOrigins = pendingOrigins;
      pending = [];
      pendingOrigins = [];
      continue;
    }
    if (isRequestEnd(msg)) {
      if (msg.payload.status === "completed") {
        const spanOrigin = toOrigin(currentModel, committedRequestIndex);
        committedRequestIndex += 1;
        // Structural eligibility filter (same rule as the final carry-over): a tool_call_output
        // in the snapshot is kept only if it pairs with a tool_call that is **committed and not
        // yet answered** — tool output dispatched by a dropped turn gets persisted in the next
        // turn's input span, but its tool_call isn't in history, so keeping it as-is would create
        // an orphan tool_result with no preceding tool_use, which every request would be rejected
        // for by the provider after resume ("Replay Rules"' strict pairing guarantee).
        const eligible: AmspRecord[] = [];
        const eligibleOrigins: (TurnOriginIdentity | undefined)[] = [];
        for (let i = 0; i < snapshot.length; i++) {
          const m = snapshot[i]!;
          const id = toolCallOutputId(m);
          if (id === null || (committedCallIds.has(id) && !answeredIds.has(id))) {
            eligible.push(m);
            eligibleOrigins.push(
              id !== null
                ? (committedCallOrigins.get(id) ?? spanOrigin)
                : (snapshotOrigins[i] ?? spanOrigin),
            );
          }
        }
        // Structural repair (best-effort): a tool_call committed earlier but still unpaired — its
        // matching output was once sent as synthesized carry-over but **never written to Trace**
        // — resynthesize a placeholder before this turn's input, to keep the injected history
        // structurally valid (every assistant tool_use is followed by a user tool_result).
        const snapshotOutputIds = new Set(
          eligible.map(toolCallOutputId).filter((id): id is string => id !== null),
        );
        for (const id of committedCallIds) {
          if (answeredIds.has(id) || snapshotOutputIds.has(id)) continue;
          history.push(placeholderFor(id));
          historyOrigins.push(committedCallOrigins.get(id) ?? spanOrigin);
          answeredIds.add(id);
        }
        history.push(...(eligible as CompleteModelMessage[]), ...outputs);
        historyOrigins.push(...eligibleOrigins, ...outputs.map(() => spanOrigin));
        for (const id of snapshotOutputIds) answeredIds.add(id);
        // Every complete tool_call of a committed request is a committed call: a call closed
        // early belongs to a request that did not complete, which never reaches here. A
        // `stop_reason` on records written by older versions is not read.
        for (const m of outputs) {
          const p = m.payload as Partial<ToolCallPayload>;
          if (p.type === "tool_call" && p.tool_call_id) {
            committedCallIds.add(p.tool_call_id);
            committedCallOrigins.set(p.tool_call_id, spanOrigin);
          }
        }
        // A committed request inside a compaction span enters history as usual (MMSP
        // committed it — e.g. an invalid-summary attempt of a compaction that then failed),
        // but does not count as a Session turn: in-process runTurn counts a turn only for a
        // request outside a compaction span (`span` unset).
        if (!inCompaction) sessionTurns += 1;
        snapshot = [];
        snapshotOrigins = [];
        outputs = [];
        inRequest = false;
      } else {
        // The provider refused this turn's input over its images: the engine replaced every
        // image in it with the fixed note before sending it again, so the input goes back the
        // same way — otherwise the resumed history would carry the image the provider
        // refuses, and every request after resume would fail on it. Only the attempt's own
        // input: what landed during the request was never part of it. The `[request_error]`
        // line the retry carried is not rebuilt, like the rest of a failed attempt's transcript.
        if (msg.payload.error_code === "image_rejected") {
          snapshot = replaceInputImages(snapshot);
        }
        dropUncommittedRound();
      }
      continue;
    }

    if (isCompleteModelMessage(msg)) {
      renderMessages.push(msg);
      const role = (msg.payload as { role?: string }).role;
      if (role === "user") {
        // All user-side messages go into the pending buffer: ones between begin/end (output from
        // parallel tools completing during the request) count toward the next turn's input.
        pending.push(msg);
        pendingOrigins.push(toOrigin(currentModel));
      } else if (inRequest) {
        outputs.push(msg);
      }
      // Defensive: assistant messages outside a span (shouldn't happen) are excluded from
      // history, kept only for rendering.
      continue;
    }
    if (isEventMessage(msg)) {
      const nextModel = updatedModel(msg);
      if (nextModel !== undefined) {
        prevModelBeforeLastSwitch = currentModel;
        currentModel = nextModel;
        currentSpanIndex += 1;
        continue;
      }
      const t = (msg.payload as { type?: string }).type;
      if (t === "tool_list_ready") {
        const tools = (msg.payload as { tools?: unknown }).tools;
        if (Array.isArray(tools)) activeToolsJson = JSON.stringify(tools);
      } else if (t === "compaction_begin") {
        inCompaction = true;
        danglingBegin = msg as AmspRecord<CompactionBeginPayload>;
      } else if (t === "compaction_end") {
        inCompaction = false;
        danglingBegin = null;
      } else if (t === "abort" && (msg.origin?.length ?? 0) === 0) renderMessages.push(msg);
      // Other events (token_usage / approval_decision / tool_list_ready / mcp_connect_*,
      // task_begin / task_end, etc.) don't participate in turn determination and stay out of
      // the render view —
      // the bootstrap records are re-emitted live by the next run when they matter.
    }
  }

  // File ends mid-request (begin but no end — the process exited during a request): treat as an
  // uncommitted turn.
  if (inRequest) dropUncommittedRound();

  // —— Structured resend eligibility filter: a tool_call_output in the pending input is kept
  // only if it pairs with a tool_call that is **committed and not yet answered**. Tool output
  // dispatched by an uncommitted turn itself (which may be persisted before or after that turn's
  // end — the tool and LLM streams run concurrently, so finishing order is unpredictable) is
  // dropped entirely: its tool_call isn't in history, so a structured resend would form an orphan
  // tool_result with no preceding tool_use, which the provider would reject.
  const filteredPending: AmspRecord[] = [];
  const filteredPendingOrigins: (TurnOriginIdentity | undefined)[] = [];
  for (let i = 0; i < pending.length; i++) {
    const m = pending[i]!;
    const id = toolCallOutputId(m);
    if (id === null || (committedCallIds.has(id) && !answeredIds.has(id))) {
      filteredPending.push(m);
      filteredPendingOrigins.push(
        id !== null ? (committedCallOrigins.get(id) ?? pendingOrigins[i]) : pendingOrigins[i],
      );
    }
  }
  pending = filteredPending;
  pendingOrigins = filteredPendingOrigins;

  // —— Pairing backfill: for any tool_call committed in history with no matching output in
  // either history or pending input, add an interrupted-state placeholder to pending input.
  // Placeholders exist only in memory (synthesized carry-over is never written to Trace) and are
  // resynthesized on each resume as needed.
  const pairedIds = new Set<string>(answeredIds);
  for (const m of pending) {
    const id = toolCallOutputId(m);
    if (id !== null) pairedIds.add(id);
  }
  const pairingBackfill: AmspRecord[] = [];
  const pairingBackfillOrigins: (TurnOriginIdentity | undefined)[] = [];
  for (const id of committedCallIds) {
    if (pairedIds.has(id)) continue;
    pairingBackfill.push(placeholderFor(id));
    pairingBackfillOrigins.push(committedCallOrigins.get(id));
  }

  const opening = sessionTurns === 0 ? pending[0] : undefined;
  const opensWith = opening !== undefined && isOpeningText(opening, meta?.payload.session_id);

  // —— Pre-PRFC-0043 compatibility: if a legacy shard on disk (not marked modern by a span-origin
  // ledger, and holding no earlier mid-shard `session_update` followed by a `request_begin`) ends
  // with a trailing uncompacted `session_update` after committed turns AND the target-projected
  // turns meet or exceed the target model's usable context ceiling, fall back to
  // `[model_switch_from]` closure; otherwise uncompacted `session_update` records keep the shard
  // open on the latest model in place (PRFC-0043).
  if (
    switched !== undefined &&
    sessionTurns > 0 &&
    !opts.knownModernShard &&
    !sawMidShardSwitchBeforeRequest
  ) {
    const ceiling = usableTargetContextCeiling(opts.targetContextWindow);
    if (ceiling !== undefined) {
      const targetPrompt = updateSystemPromptModelIdentity(meta?.payload.system_prompt ?? "", {
        provider: switched.provider,
        modelId: switched.model_id,
      });
      const projected = projectWireMessages({
        history,
        historyOrigins,
        carryOver: [...pending, ...pairingBackfill],
        carryOverOrigins: [...pendingOrigins, ...pairingBackfillOrigins],
        target: {
          provider: switched.provider,
          modelId: switched.model_id,
          systemPrompt: targetPrompt,
          ...(activeToolsJson !== undefined ? { toolsJson: activeToolsJson } : {}),
          modelHasVision: opts.targetModelHasVision ?? true,
          supportsInlineData: false,
          toolCallIdMode: "id",
        },
      });
      const estimated = Math.max(
        lastRequestTotal,
        approximateTokens(targetPrompt) +
          (activeToolsJson ? approximateTokens(activeToolsJson) : 0) +
          approximateMessagesTokens(projected.history) +
          approximateMessagesTokens(projected.carryOver),
      );
      if (estimated >= ceiling) {
        const behind = new Set(messages.slice(switchAt + 1));
        const before = pending.filter((m) => !behind.has(m));
        const after = pending.filter((m) => behind.has(m));
        const prev = prevModelBeforeLastSwitch ?? metaModel;
        const handoff =
          meta && prev
            ? userText(
                buildModelSwitchMessage({
                  sessionId: meta.payload.session_id,
                  ...(opts.tracePath !== undefined ? { tracePath: opts.tracePath } : {}),
                  workspace: meta.payload.workspace,
                  prevProvider: prev.provider,
                  prevModelId: prev.model_id,
                }),
              )
            : undefined;
        const carried = before.filter((m) => m !== handoff && isText(m));
        return closed([...carried, ...after], handoff);
      }
    }
  }

  return {
    history,
    historyOrigins,
    carryOver: [...pending, ...pairingBackfill],
    carryOverOrigins: [...pendingOrigins, ...pairingBackfillOrigins],
    contextClosed: false,
    ...(switched !== undefined ? { pendingModel: switched } : {}),
    ...(currentModel !== undefined ? { activeModel: currentModel } : {}),
    ...(opensWith ? { openingSummary: opening } : {}),
    sessionTokens,
    lastRequestTotal,
    sessionTurns,
    renderMessages,
    meta,
    ...(danglingBegin !== null
      ? {
          danglingCompaction: {
            reason: danglingBegin.payload.reason,
            mode: danglingBegin.payload.mode,
          },
        }
      : {}),
  };
}

/** Index of the file's last session_update that names a model, or -1. */
function lastModelUpdate(messages: AmspRecord[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (updatedModel(messages[i]!) !== undefined) return i;
  }
  return -1;
}

/** The session cumulative total from the last token_usage (zero if none). */
function lastSessionTokens(messages: AmspRecord[]): TokenCounts {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!;
    if (!isEventMessage(msg)) continue;
    const p = msg.payload as Partial<TokenUsagePayload>;
    if (p.type === "token_usage" && p.session) return p.session;
  }
  return emptyTokenCounts();
}

/** The request.total from the last token_usage (context usage figure; 0 if none). */
function lastRequestTotalOf(messages: AmspRecord[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!;
    if (!isEventMessage(msg)) continue;
    const p = msg.payload as Partial<TokenUsagePayload>;
    if (p.type === "token_usage" && p.request) return p.request.total;
  }
  return 0;
}

/**
 * Trace replay — the core of Session resume (PRFC-0046).
 *
 * Replay produces two results: the **history** injected via `setHistory` (carried pre-open turns
 * + committed live turns), and the **carry-over** input resent with the first `run` after resume.
 *
 * Trace format independence (PRFC-0046):
 * - Closed shards (`_001.jsonl` ending with `compaction_end(status: "completed")`) carry the
 *   committed opening and exact carried `model_msg` turns right before `compaction_end`, so a
 *   deferred-rotation restart recovers them directly from standard AMSP records (falling back to
 *   legacy reply extraction for pre-PRFC-0046 Traces).
 * - Rotated shards (`_002.jsonl`) carry `session_meta`, opener events, the opening `model_msg`,
 *   and any carried pre-open `model_msg` turns before the first `task_begin` / `request_begin`.
 *   Carried turns keep `sessionTurns = 0` until a live request completes on `_002.jsonl`, while
 *   remaining part of active history for subsequent compactions.
 * - On standalone shard replay without verified origin metadata from predecessor shards, foreign
 *   `fidelity` and opaque reasoning are stripped from carried turns via `projectTurnsForModel`.
 */
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import {
  closingCompaction,
  emptyTokenCounts,
  isCompleteModelMessage,
  isEventMessage,
  isSessionMeta,
  pendingModel,
  updatedModel,
  userText,
} from "@prismshadow/amsp/records";
import {
  buildCompactionHandoff,
  closingSpan,
  lastCompletedReply,
} from "../engine/compaction-carry.js";
import {
  assembleHistoryAndCarryOver,
  carriedRecordSourceKey,
  cloneCanonicalTurn,
  foldCircuitBreakerEvents,
  materializeShard,
} from "../engine/compaction/canonical-turns.js";
import { projectTurnsForModel } from "../engine/compaction/wire-projection.js";
import type { CanonicalTurn, CompactionRuntimeState } from "../engine/compaction/types.js";
import type {
  AmspRecord,
  CompactionMode,
  CompactionReason,
  CompleteModelMessage,
  RequestBeginPayload,
  RequestEndPayload,
  SessionMetaMessage,
  TextSender,
  TokenCounts,
  TokenUsagePayload,
} from "@prismshadow/amsp/records";
import {
  buildCarriedUserRequestBlock,
  buildContextSummaryText,
  buildModelSwitchMessage,
  extractCarriedUserRequest,
  extractSummary,
  MARKER_TAGS,
  markerBlock,
  startsWithMarker,
} from "@prismshadow/amsp/markers";

/** Replay result: all the state needed to resume a Session. */
export interface ResumeResult {
  /** Committed history (complete model_msg, in order), injected in one shot via setHistory. */
  history: CompleteModelMessage[];
  /** Pending input (carry-over): resent alongside new input with the first `run` after resume. */
  carryOver: AmspRecord[];
  /** This file's context is closed — by a completed compaction or pending model switch. */
  contextClosed: boolean;
  /** The text the next context opens with when this file's context is closed. */
  pendingSummary?: AmspRecord;
  /** The model the next context opens on, when a completed switch's session_update is pending. */
  pendingModel?: { provider: string; model_id: string };
  /** The `[context_summary]` or `[model_switch_from]` this context opened with while `sessionTurns === 0`. */
  openingSummary?: AmspRecord;
  /** Session-level cumulative Token carry-over (the session value from the last token_usage). */
  sessionTokens: TokenCounts;
  /** The request.total from the last ordinary completed request (context usage figure). */
  lastRequestTotal: number;
  /** Session cumulative live turn count on the open shard (`0` until a live request completes). */
  sessionTurns: number;
  /** Rendering view: this context's complete model_msg plus key event_msg entries. */
  renderMessages: AmspRecord[];
  /** The file's first session_meta; null if missing. */
  meta: SessionMetaMessage | null;
  /** Unclosed `compaction_begin` left behind by a crash/exit during compaction. */
  danglingCompaction?: { reason: CompactionReason; mode: CompactionMode };
  /** Carried pre-open turns recovered from the shard (or closing compaction span). */
  retainedTurns?: CanonicalTurn[];
  /** Local live committed canonical turns recovered from the open shard. */
  localTurns?: CanonicalTurn[];
  /** Extracted shard-head opening without `[Carried user request]` items. */
  priorOpening?: AmspRecord | null;
  /** Recovered dual circuit-breaker state derived from Trace records. */
  compactionState?: CompactionRuntimeState;
  /** True when the closing compaction fell back to a degraded hand-off note. */
  compactionDegraded?: boolean;
}

/** Options for `parseTraceLines`. */
export interface ParseTraceLinesOptions {
  onMalformed?: "skip" | "throw";
  onSkip?: (lineNumber: number, error: unknown) => void;
}

/**
 * Parse Trace JSONL content. Tolerates a truncated last line left behind by an abnormal exit.
 */
export function parseTraceLines(content: string, options?: ParseTraceLinesOptions): AmspRecord[] {
  const onMalformed = options?.onMalformed ?? "skip";
  const lines = content.split("\n");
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
      if (i === lastNonEmptyIndex) break;
      if (onMalformed === "throw") throw err;
      options?.onSkip?.(i + 1, err);
    }
  }
  return out;
}

const SKIPPED_LINES_SHOWN = 20;

/** Read and parse a Trace file tolerantly. */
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

const TRACE_FILE_RE = /^(.+)_(\d{3,})\.jsonl$/;

/** Locate all Trace shard files for a Session sorted ascending by shard index. */
export async function findSessionTraceFiles(
  tracesDir: string,
  sessionId: string,
): Promise<LocatedTraceFile[]> {
  const byIndex = new Map<number, LocatedTraceFile>();
  for (const dateDir of await listDirs(tracesDir)) {
    for (const file of await listFiles(join(tracesDir, dateDir))) {
      const match = TRACE_FILE_RE.exec(file);
      if (!match || match[1] !== sessionId) continue;
      const index = Number(match[2]);
      if (!Number.isSafeInteger(index) || index < 1) continue;
      byIndex.set(index, { path: join(tracesDir, dateDir, file), dateDir, index });
    }
  }
  return [...byIndex.values()].sort((a, b) => a.index - b.index);
}

/** Locate the highest-index Trace file for a Session. */
export async function findLatestTraceFile(
  tracesDir: string,
  sessionId: string,
): Promise<LocatedTraceFile | null> {
  const all = await findSessionTraceFiles(tracesDir, sessionId);
  return all.length > 0 ? all[all.length - 1]! : null;
}

/** Most recent Session id under this Agent's traces directory. */
export async function latestSessionId(tracesDir: string): Promise<string | null> {
  const dateDirs = (await listDirs(tracesDir)).sort((a, b) => b.localeCompare(a));
  for (const dateDir of dateDirs) {
    const files = (await listFiles(join(tracesDir, dateDir))).sort((a, b) => {
      const ma = TRACE_FILE_RE.exec(a);
      const mb = TRACE_FILE_RE.exec(b);
      if (ma && mb && ma[1] === mb[1]) {
        return Number(mb[2]) - Number(ma[2]);
      }
      return b.localeCompare(a);
    });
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
    return entries.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name);
  } catch {
    return [];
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

function isUserInput(msg: AmspRecord): boolean {
  return isCompleteModelMessage(msg) && (msg.payload as { role?: string }).role === "user";
}

function isText(msg: AmspRecord): boolean {
  return (msg.payload as { type?: string }).type === "text";
}

function toolCallOutputId(msg: AmspRecord): string | null {
  const p = msg.payload as { type?: string; tool_call_id?: string };
  return p.type === "tool_call_output" ? (p.tool_call_id ?? null) : null;
}

export interface ResumeTraceOptions {
  /** Absolute path of the file `messages` were read from, which the rebuilt opening names. */
  tracePath?: string;
  /** The hand-off note's template in force at resume. */
  handoffNote?: string;
  /** Expected session ID (falls back to `session_meta.payload.session_id` or `tracePath`). */
  sessionId?: string;
  /** Predecessor shard's records when available to verify carried turns' model origin. */
  predecessorMessages?: readonly AmspRecord[];
  /** All available shard record lists (oldest -> latest) for multi-shard circuit-breaker folding. */
  allShardMessages?: readonly (readonly AmspRecord[])[];
  /** Fallback cumulative `sessionTokens` from predecessor shards when `messages` has no `token_usage`. */
  fallbackSessionTokens?: TokenCounts;
  /** When `false`, images on carried/local turns are replaced with text notes during wire projection. */
  targetVision?: boolean;
}

function recordsToCarriedItems(records: readonly AmspRecord[]) {
  const out: { text: string; sender?: TextSender }[] = [];
  for (const m of records) {
    if (m.type !== "model_msg") continue;
    const p = m.payload as {
      type?: string;
      role?: string;
      text?: string;
      sender?: TextSender;
      mime_type?: string;
    };
    if (p.role !== "user") continue;
    if (p.type === "text" && typeof p.text === "string") {
      out.push({ text: p.text, ...(p.sender !== undefined ? { sender: p.sender } : {}) });
    } else if (p.type === "image_url") {
      out.push({ text: "[attached image carried across context compaction]" });
    } else if (p.type === "inline_data") {
      out.push({
        text: `[attached ${p.mime_type ?? "binary"} item carried across context compaction]`,
      });
    }
  }
  return out;
}

function mergeBehindIntoOpening(
  openingRecord: AmspRecord | null | undefined,
  behindRecords: readonly AmspRecord[],
  mode: CompactionMode,
): {
  traceOpening: AmspRecord | undefined;
  wireOpening: AmspRecord | null;
  allCarried: AmspRecord[];
} {
  if (!openingRecord) {
    if (mode === "discard" && behindRecords.length === 0) {
      return { traceOpening: undefined, wireOpening: null, allCarried: [] };
    }
    return {
      traceOpening: undefined,
      wireOpening: null,
      allCarried: [...behindRecords],
    };
  }
  const rawText = (openingRecord.payload as { text?: string }).text ?? "";
  const { openingWithoutCarried, carriedItems } = extractCarriedUserRequest(rawText);
  const existingCarriedRecords = carriedItems.map((it) =>
    it.sender !== undefined ? userText(it.text, it.sender) : userText(it.text),
  );
  const allCarried = [...existingCarriedRecords, ...behindRecords];
  const wireOpening =
    openingWithoutCarried !== "" ? userText(openingWithoutCarried, "harness") : null;

  if (behindRecords.length === 0) {
    return { traceOpening: openingRecord, wireOpening, allCarried };
  }

  const mergedItems = [...carriedItems, ...recordsToCarriedItems(behindRecords)];
  const carriedBlock = buildCarriedUserRequestBlock(mergedItems);
  let rebuiltText: string;
  if (openingWithoutCarried === "") {
    rebuiltText = markerBlock(MARKER_TAGS.contextSummary, carriedBlock);
  } else if (startsWithMarker(openingWithoutCarried, MARKER_TAGS.contextSummary)) {
    const inner = openingWithoutCarried
      .replace(/^\[context_summary\]\n?/, "")
      .replace(/\n?\[\/context_summary\]$/, "");
    rebuiltText = markerBlock(MARKER_TAGS.contextSummary, `${inner}\n\n${carriedBlock}`);
  } else if (startsWithMarker(openingWithoutCarried, MARKER_TAGS.modelSwitchFrom)) {
    const inner = openingWithoutCarried
      .replace(/^\[model_switch_from\]\n?/, "")
      .replace(/\n?\[\/model_switch_from\]$/, "");
    rebuiltText = markerBlock(MARKER_TAGS.modelSwitchFrom, `${inner}\n\n${carriedBlock}`);
  } else {
    rebuiltText = `${openingWithoutCarried}\n\n${carriedBlock}`;
  }
  return {
    traceOpening: userText(rebuiltText, "harness"),
    wireOpening,
    allCarried,
  };
}

/**
 * Verifies carried turns' per-turn model origin against predecessor shard records when available.
 * Turns whose source records cannot be matched remain `originVerified: false` so wire projection
 * strips unverified foreign `fidelity` and opaque reasoning safely.
 */
function verifyCarriedTurnOrigins(
  carriedTurns: readonly CanonicalTurn[],
  predecessorMessages: readonly AmspRecord[] | undefined,
  sessionId: string | undefined,
): CanonicalTurn[] {
  if (!predecessorMessages || predecessorMessages.length === 0 || carriedTurns.length === 0) {
    return carriedTurns.map(cloneCanonicalTurn);
  }
  const predShard = materializeShard(predecessorMessages, {
    shardFilename: "predecessor.jsonl",
    ...(sessionId !== undefined ? { sessionId } : {}),
  });
  const originByKey = new Map<string, { provider: string; modelId: string }>();
  for (const turn of [...predShard.carriedTurns, ...predShard.committedTurns]) {
    if (!turn.model) continue;
    for (const rec of [...turn.assistant, ...turn.toolOutputs, ...turn.userInputs]) {
      const k = carriedRecordSourceKey(rec);
      if (k !== null) originByKey.set(k, turn.model);
    }
  }
  return carriedTurns.map((turn) => {
    const copy = cloneCanonicalTurn(turn);
    for (const rec of copy.assistant) {
      const k = carriedRecordSourceKey(rec);
      if (k !== null) {
        const verified = originByKey.get(k);
        if (verified) {
          copy.model = { ...verified };
          copy.originVerified = true;
          return copy;
        }
      }
    }
    return copy;
  });
}

/**
 * Replay a Trace file (the current context), reconstructing history and carry-over input.
 */
export function resumeTrace(messages: AmspRecord[], opts: ResumeTraceOptions = {}): ResumeResult {
  const meta = (messages.find(isSessionMeta) as SessionMetaMessage | undefined) ?? null;
  const shardFilename = opts.tracePath
    ? basename(opts.tracePath)
    : `${opts.sessionId ?? meta?.payload.session_id ?? "session"}_001.jsonl`;
  const effectiveSessionId = opts.sessionId ?? meta?.payload.session_id;

  const shard = materializeShard(messages, {
    shardFilename,
    ...(effectiveSessionId !== undefined ? { sessionId: effectiveSessionId } : {}),
  });

  const rawTokens = lastSessionTokens(messages);
  const sessionTokens =
    rawTokens.total > 0 || !opts.fallbackSessionTokens ? rawTokens : opts.fallbackSessionTokens;

  const breakerCounts =
    opts.allShardMessages && opts.allShardMessages.length > 0
      ? foldCircuitBreakerEvents(opts.allShardMessages)
      : opts.predecessorMessages && opts.predecessorMessages.length > 0
        ? foldCircuitBreakerEvents([opts.predecessorMessages, messages])
        : {
            consecutiveSummarizeFailures: shard.consecutiveSummarizeFailures,
            consecutiveFatalRotations: shard.consecutiveFatalRotations,
          };

  const compactionState: CompactionRuntimeState = {
    consecutiveSummarizeFailures: breakerCounts.consecutiveSummarizeFailures,
    consecutiveFatalRotations: breakerCounts.consecutiveFatalRotations,
    noReclaimArmed: false,
  };

  const switched = pendingModel(messages);
  const switchAt = switched === undefined ? -1 : lastModelUpdate(messages);
  const inputBehind = (from: number): AmspRecord[] =>
    messages
      .slice(from + 1)
      .map((msg, i) => ({ msg, at: from + 1 + i }))
      .filter(({ msg }) => isUserInput(msg))
      .filter(({ msg, at }) => (at < switchAt ? isText(msg) : toolCallOutputId(msg) === null))
      .map(({ msg }) => msg);

  const closing = closingCompaction(messages);

  const closedResult = (
    carryOver: AmspRecord[],
    opening: AmspRecord | undefined,
    degraded = false,
  ): ResumeResult => ({
    history: [],
    carryOver,
    contextClosed: true,
    ...(opening !== undefined ? { pendingSummary: opening, openingSummary: opening } : {}),
    ...(switched !== undefined ? { pendingModel: switched } : {}),
    sessionTokens,
    lastRequestTotal: 0,
    sessionTurns: 0,
    renderMessages: [],
    meta,
    retainedTurns: [],
    localTurns: [],
    priorOpening: opening ?? null,
    compactionState,
    ...(degraded ? { compactionDegraded: true } : {}),
  });

  // —— Path 1: Shard closed by `compaction_end(status: "completed")` (deferred rotation on `_001.jsonl`).
  if (closing) {
    const p = closing.payload;
    const closingIdx = messages.lastIndexOf(closing);
    const behind = inputBehind(closingIdx);

    // Durable PRFC-0046 closing-span commit: exact opening + carried turns recorded inside `_001.jsonl`
    // right before `compaction_end(status: "completed")`.
    const committed = shard.closingCompaction;
    if (committed && (committed.openingRecord !== null || committed.carriedTurns.length > 0)) {
      const { traceOpening, wireOpening, allCarried } = mergeBehindIntoOpening(
        committed.openingRecord,
        behind,
        committed.mode,
      );
      const targetModel = switched
        ? { provider: switched.provider, modelId: switched.model_id }
        : meta
          ? { provider: meta.payload.provider, modelId: meta.payload.model_id }
          : undefined;
      const projected = projectTurnsForModel(committed.carriedTurns, [], {
        ...(targetModel !== undefined ? { targetModel } : {}),
        ...(opts.targetVision !== undefined ? { targetVision: opts.targetVision } : {}),
      });
      if (projected.turns.length > 0) {
        const { history, carryOver } = assembleHistoryAndCarryOver({
          priorOpening: wireOpening,
          retainedTurns: projected.turns,
          localTurns: [],
          carriedUserInputs: allCarried,
          pendingUserInputs: [],
        });
        return {
          history: history as CompleteModelMessage[],
          carryOver,
          contextClosed: true,
          // Note: `history` already begins with `wireOpening` via `assembleHistoryAndCarryOver`,
          // so omit `pendingSummary` here to avoid sending `wireOpening` a second time on Turn 1.
          ...(traceOpening !== undefined ? { openingSummary: traceOpening } : {}),
          ...(switched !== undefined ? { pendingModel: switched } : {}),
          sessionTokens,
          lastRequestTotal: 0,
          sessionTurns: 0,
          renderMessages: [],
          meta,
          retainedTurns: projected.turns,
          localTurns: [],
          priorOpening: wireOpening,
          compactionState,
          ...(committed.errorCode !== undefined ? { compactionDegraded: true } : {}),
        };
      }
      return {
        history: [],
        carryOver: allCarried,
        contextClosed: true,
        ...(wireOpening !== null ? { pendingSummary: wireOpening } : {}),
        ...(traceOpening !== undefined ? { openingSummary: traceOpening } : {}),
        ...(switched !== undefined ? { pendingModel: switched } : {}),
        sessionTokens,
        lastRequestTotal: 0,
        sessionTurns: 0,
        renderMessages: [],
        meta,
        retainedTurns: [],
        localTurns: [],
        priorOpening: wireOpening,
        compactionState,
        ...(committed.errorCode !== undefined ? { compactionDegraded: true } : {}),
      };
    }

    // Legacy pre-PRFC-0046 closing shard fallback.
    let beginIdx = -1;
    for (let i = closingIdx - 1; i >= 0; i--) {
      const m = messages[i]!;
      if (isEventMessage(m) && (m.payload as { type?: string }).type === "compaction_begin") {
        beginIdx = i;
        break;
      }
    }
    const preClosureMat =
      beginIdx >= 0
        ? materializeShard(messages, {
            shardFilename,
            ...(effectiveSessionId !== undefined ? { sessionId: effectiveSessionId } : {}),
            stopBeforeIndex: beginIdx,
          })
        : null;
    const preClosureHuman = preClosureMat?.pendingUserInputs ?? [];

    if (p.mode !== "summarize") {
      const mergedDiscard = [...preClosureHuman, ...behind];
      if (preClosureHuman.length > 0) {
        const items = recordsToCarriedItems(mergedDiscard);
        const traceWrap = userText(
          markerBlock(MARKER_TAGS.contextSummary, buildCarriedUserRequestBlock(items)),
          "harness",
        );
        return {
          ...closedResult(mergedDiscard, undefined),
          openingSummary: traceWrap,
        };
      }
      return closedResult(mergedDiscard, undefined);
    }

    const { tracePath, handoffNote } = opts;
    if (p.error_code === undefined && p.error_message === undefined) {
      const span = closingSpan(messages);
      const spanHadRequest = span.some(isRequestBegin);
      const summaryText = extractSummary(lastCompletedReply(span));
      if (summaryText !== "") {
        return closedResult(
          behind,
          userText(buildContextSummaryText(summaryText, tracePath), "harness"),
        );
      }
      if (!spanHadRequest) {
        const merged = [...preClosureHuman, ...behind];
        return closedResult(
          merged,
          userText(
            buildCompactionHandoff(messages, { tracePath, template: handoffNote }),
            "harness",
          ),
          true,
        );
      }
      // Pre-#83 empty-reply compaction: fall through to open-shard replay.
    } else {
      const merged = [...preClosureHuman, ...behind];
      return closedResult(
        merged,
        userText(buildCompactionHandoff(messages, { tracePath, template: handoffNote }), "harness"),
        true,
      );
    }
  }

  // —— Path 2: Open shard replay (`_001.jsonl` or rotated `_002.jsonl` with pre-open carried turns).
  const opensWith = shard.sessionTurns === 0 && shard.rawOpeningRecord !== null;

  // Pending switch with no compaction on an open shard.
  if (switched !== undefined) {
    const behindSet = new Set(messages.slice(switchAt + 1));
    const allPendingText = [
      ...(shard.priorOpening ? [shard.priorOpening] : []),
      ...shard.carriedUserInputs,
      ...shard.pendingUserInputs,
    ];
    const before = allPendingText.filter((m) => !behindSet.has(m));
    const after = shard.pendingUserInputs.filter((m) => behindSet.has(m));
    let handoff: AmspRecord | undefined;
    if (shard.sessionTurns > 0 && meta) {
      handoff = userText(
        buildModelSwitchMessage({
          sessionId: meta.payload.session_id,
          ...(opts.tracePath !== undefined ? { tracePath: opts.tracePath } : {}),
          workspace: meta.payload.workspace,
          prevProvider: meta.payload.provider,
          prevModelId: meta.payload.model_id,
        }),
        "harness",
      );
    } else if (opensWith) {
      handoff = shard.rawOpeningRecord ?? undefined;
    }
    const carried = before.filter((m) => m !== handoff && isText(m));
    const switchTextInputs = [...carried, ...after];
    // When switching away from a 0-new-turn shard that already carries verbatim retained turns
    // from a prior compaction, preserve those retained turns (projected for the target model) so
    // restart agrees 1:1 with live `ContextEngine.replaceContext`.
    if (shard.sessionTurns === 0 && shard.carriedTurns.length > 0) {
      const verifiedCarried = verifyCarriedTurnOrigins(
        shard.carriedTurns,
        opts.predecessorMessages,
        effectiveSessionId,
      );
      const targetModel = { provider: switched.provider, modelId: switched.model_id };
      const projected = projectTurnsForModel(verifiedCarried, [], {
        targetModel,
        ...(opts.targetVision !== undefined ? { targetVision: opts.targetVision } : {}),
      });
      if (projected.turns.length > 0) {
        const wireOpening = shard.priorOpening ?? handoff ?? null;
        const { history, carryOver } = assembleHistoryAndCarryOver({
          priorOpening: wireOpening,
          retainedTurns: projected.turns,
          localTurns: [],
          carriedUserInputs: switchTextInputs,
          pendingUserInputs: [],
        });
        return {
          history: history as CompleteModelMessage[],
          carryOver,
          contextClosed: true,
          ...(handoff !== undefined ? { openingSummary: handoff } : {}),
          pendingModel: switched,
          sessionTokens,
          lastRequestTotal: 0,
          sessionTurns: 0,
          renderMessages: [],
          meta,
          retainedTurns: projected.turns,
          localTurns: [],
          priorOpening: wireOpening,
          compactionState,
        };
      }
    }
    return closedResult(switchTextInputs, handoff);
  }

  // Verify carried pre-open turn origins against predecessor shard when available; otherwise
  // `originVerified: false` causes `projectTurnsForModel` to strip unverified foreign fidelity.
  const verifiedCarried = verifyCarriedTurnOrigins(
    shard.carriedTurns,
    opts.predecessorMessages,
    effectiveSessionId,
  );
  const targetModel = shard.activeModel ?? undefined;
  const projected = projectTurnsForModel([...verifiedCarried, ...shard.replayTurns], [], {
    ...(targetModel !== undefined ? { targetModel } : {}),
    ...(opts.targetVision !== undefined ? { targetVision: opts.targetVision } : {}),
  });
  const carriedLen = verifiedCarried.length;
  const projectedCarried = projected.turns.slice(0, carriedLen);
  const projectedReplay = projected.turns.slice(carriedLen);
  const projectedLocal =
    shard.replayTurns.length === shard.committedTurns.length
      ? projectedReplay
      : projectTurnsForModel(shard.committedTurns, [], {
          ...(targetModel !== undefined ? { targetModel } : {}),
          ...(opts.targetVision !== undefined ? { targetVision: opts.targetVision } : {}),
        }).turns;

  const { history, carryOver } = assembleHistoryAndCarryOver({
    priorOpening: shard.priorOpening,
    retainedTurns: projectedCarried,
    localTurns: projectedReplay,
    carriedUserInputs: shard.carriedUserInputs,
    pendingUserInputs: shard.pendingUserInputs,
  });

  return {
    history: history as CompleteModelMessage[],
    carryOver,
    contextClosed: false,
    ...(opensWith && shard.rawOpeningRecord !== null
      ? { openingSummary: shard.rawOpeningRecord }
      : {}),
    sessionTokens,
    lastRequestTotal: shard.lastOrdinaryRequestTotal,
    sessionTurns: shard.sessionTurns,
    renderMessages: shard.renderMessages,
    meta: shard.meta,
    ...(shard.danglingCompaction !== undefined
      ? {
          danglingCompaction: {
            reason: shard.danglingCompaction.reason,
            mode: shard.danglingCompaction.mode,
          },
        }
      : {}),
    retainedTurns: projectedCarried,
    localTurns: projectedLocal,
    priorOpening: shard.priorOpening,
    compactionState,
  };
}

function lastModelUpdate(messages: AmspRecord[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (updatedModel(messages[i]!) !== undefined) return i;
  }
  return -1;
}

function lastSessionTokens(messages: AmspRecord[]): TokenCounts {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!;
    if (!isEventMessage(msg)) continue;
    const p = msg.payload as Partial<TokenUsagePayload>;
    if (p.type === "token_usage" && p.session) return p.session;
  }
  return emptyTokenCounts();
}

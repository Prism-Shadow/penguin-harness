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
  foldCircuitBreakerEvents,
  materializeShard,
} from "../engine/compaction/canonical-turns.js";
import { parseTraceFileName } from "./file-name.js";
import { DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES } from "../state/compaction-config.js";
import {
  carriedItemsOf,
  carriedRecordsOf,
  nameCarried,
  wireOpening,
} from "../engine/compaction/opening-assembly.js";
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
  TokenCounts,
  TokenUsagePayload,
  ToolDefinition,
} from "@prismshadow/amsp/records";
import {
  buildContextSummaryText,
  buildModelSwitchMessage,
  extractCarriedUserRequest,
  extractSummary,
} from "@prismshadow/amsp/markers";

/** Replay result: all the state needed to resume a Session. */
export interface ResumeResult {
  /** Committed history (complete model_msg, in order), injected in one shot via setHistory. */
  history: CompleteModelMessage[];
  /**
   * How many records of `history` hold thinking whose start has changed since it was written: the
   * turns the context was handed, and those before a change of the toolset or a replaced image.
   * What is behind them stands where it was written. A model that binds its thinking to what
   * stood before it (`LLMInterface.thinkingBoundToPrefix`) takes back only that.
   */
  staleThinkingEnd: number;
  /** The toolset the open context last ran with, where its file records one. */
  toolset?: ToolDefinition[] | undefined;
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

/**
 * Locate all Trace shard files for a Session sorted ascending by shard index
 * (`<tracesDir>/<yyyy-mm-dd>/<sessionId>_<index>.jsonl`, the index zero-padded to at least
 * 3 digits: `001`..`999`, `1000`, …).
 */
export async function findSessionTraceFiles(
  tracesDir: string,
  sessionId: string,
): Promise<LocatedTraceFile[]> {
  const byIndex = new Map<number, LocatedTraceFile>();
  for (const dateDir of await listDirs(tracesDir)) {
    for (const file of await listFiles(join(tracesDir, dateDir))) {
      const parsed = parseTraceFileName(file);
      if (!parsed || parsed.sessionId !== sessionId) continue;
      const { index } = parsed;
      if (!Number.isSafeInteger(index) || index < 1) continue;
      byIndex.set(index, { path: join(tracesDir, dateDir, file), dateDir, index });
    }
  }
  return [...byIndex.values()].sort((a, b) => a.index - b.index);
}

/**
 * The records of a Session's newest Trace files, oldest first and the running context's last: as
 * many as say where the Session stands, and no more. Behind the running file those are the ones
 * back to what last set each counter of the circuit breaker, or to `maxFailures` failures in a
 * row, and to the newest token usage. A long Session is mostly older files. An older file that
 * can't be read counts as empty.
 */
export async function readShardsForResume(
  files: readonly LocatedTraceFile[],
  maxFailures: number = DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES,
): Promise<AmspRecord[][]> {
  const shards: AmspRecord[][] = [];
  const open = { consecutiveSummarizeFailures: 0, consecutiveFatalRotations: 0 };
  const known = new Set<keyof typeof open>();
  let hasUsage = false;
  for (const file of files.toReversed()) {
    const read = readTraceTolerant(file.path);
    const records = await (shards.length === 0 ? read : read.catch(() => []));
    shards.unshift(records);
    hasUsage ||= lastSessionTokens(records).total > 0;
    const own = foldCircuitBreakerEvents([records]);
    const carriedIn = foldCircuitBreakerEvents([records], Infinity);
    for (const counter of ["consecutiveSummarizeFailures", "consecutiveFatalRotations"] as const) {
      open[counter] += own[counter];
      if (carriedIn[counter] !== Infinity || open[counter] >= maxFailures) known.add(counter);
    }
    if (hasUsage && known.size === 2) break;
  }
  return shards;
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
      const pa = parseTraceFileName(a);
      const pb = parseTraceFileName(b);
      if (pa && pb && pa.sessionId === pb.sessionId) return pb.index - pa.index;
      return b.localeCompare(a);
    });
    for (const file of files) {
      const parsed = parseTraceFileName(file);
      if (!parsed) continue;
      if (await hasResumableTraceContent(join(tracesDir, dateDir, file))) {
        return parsed.sessionId;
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
  /** Predecessor shard's records when available (circuit-breaker folding across a rotation). */
  predecessorMessages?: readonly AmspRecord[];
  /** The records of the Session's files the breaker's counters can depend on, oldest first (`readShardsForResume`). */
  allShardMessages?: readonly (readonly AmspRecord[])[];
  /** Fallback cumulative `sessionTokens` from predecessor shards when `messages` has no `token_usage`. */
  fallbackSessionTokens?: TokenCounts;
  /** When `false`, images on carried/local turns are replaced with text notes during wire projection. */
  targetVision?: boolean;
}

/**
 * The opening of a closed file's next context with `behind`, the input that came after it, named
 * beside what it names already; and all of it as the records that context's first request sends.
 * A model switch carries no attachment on.
 */
function openingWith(
  openingRecord: AmspRecord | null,
  behind: readonly AmspRecord[],
  switched = false,
): { traceOpening: AmspRecord | null; wire: AmspRecord | null; allCarried: AmspRecord[] } {
  const named = openingRecord
    ? extractCarriedUserRequest(
        (openingRecord.payload as { text?: string }).text ?? "",
      ).carriedItems.filter((item) => !switched || item.attachment === undefined)
    : [];
  return {
    traceOpening: nameCarried(wireOpening(openingRecord), [...named, ...carriedItemsOf(behind)]),
    wire: wireOpening(openingRecord),
    allCarried: [...carriedRecordsOf(named), ...behind],
  };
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

  const closedFile = opts.allShardMessages?.at(-2) ?? opts.predecessorMessages ?? [];
  const carriedPlain =
    closedFile.length > 0 && materializeShard(closedFile, { shardFilename: "" }).ridesOnPlain;
  const shard = materializeShard(messages, {
    shardFilename,
    carriedPlain,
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

  /** The next context opens with `opening`, and `behind` is still to be answered. */
  const closedResult = (
    behind: readonly AmspRecord[],
    opening: AmspRecord | undefined,
    degraded = false,
  ): ResumeResult => {
    const { traceOpening, wire, allCarried } = openingWith(
      opening ?? null,
      behind,
      switched !== undefined,
    );
    return {
      history: [],
      staleThinkingEnd: 0,
      carryOver: allCarried,
      contextClosed: true,
      ...(wire !== null ? { pendingSummary: wire } : {}),
      ...(traceOpening !== null ? { openingSummary: traceOpening } : {}),
      ...(switched !== undefined ? { pendingModel: switched } : {}),
      sessionTokens,
      lastRequestTotal: 0,
      sessionTurns: 0,
      renderMessages: [],
      meta,
      retainedTurns: [],
      localTurns: [],
      priorOpening: wire,
      compactionState,
      ...(degraded ? { compactionDegraded: true } : {}),
    };
  };

  // —— Path 1: Shard closed by `compaction_end(status: "completed")` (deferred rotation on `_001.jsonl`).
  if (closing) {
    const p = closing.payload;
    const closingIdx = messages.lastIndexOf(closing);
    const behind = inputBehind(closingIdx);

    // Durable PRFC-0046 closing-span commit: exact opening + carried turns recorded inside `_001.jsonl`
    // right before `compaction_end(status: "completed")`.
    const committed = shard.closingCompaction;
    if (committed && (committed.openingRecord !== null || committed.carriedTurns.length > 0)) {
      const { traceOpening, wire, allCarried } = openingWith(
        committed.openingRecord,
        behind,
        switched !== undefined,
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
          priorOpening: wire,
          retainedTurns: projected.turns,
          localTurns: [],
          carriedUserInputs: allCarried,
          pendingUserInputs: [],
        });
        return {
          history: history as CompleteModelMessage[],
          staleThinkingEnd: history.length,
          carryOver,
          contextClosed: true,
          // Note: `history` already begins with `wire` via `assembleHistoryAndCarryOver`,
          // so omit `pendingSummary` here to avoid sending it a second time on Turn 1.
          ...(traceOpening !== null ? { openingSummary: traceOpening } : {}),
          ...(switched !== undefined ? { pendingModel: switched } : {}),
          sessionTokens,
          lastRequestTotal: 0,
          sessionTurns: 0,
          renderMessages: [],
          meta,
          // A switch pending after the compaction holds these turns over to its target, stamped
          // with it, as the live engine does.
          retainedTurns:
            switched !== undefined && targetModel !== undefined
              ? projected.turns.map((t) => ({ ...t, model: targetModel }))
              : projected.turns,
          localTurns: [],
          priorOpening: wire,
          compactionState,
          ...(committed.errorCode !== undefined ? { compactionDegraded: true } : {}),
        };
      }
      return closedResult(
        behind,
        committed.openingRecord ?? undefined,
        committed.errorCode !== undefined,
      );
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

    if (p.mode !== "summarize") return closedResult([...preClosureHuman, ...behind], undefined);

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
    const allPendingText = [...shard.carriedUserInputs, ...shard.pendingUserInputs];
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
      handoff = shard.priorOpening ?? undefined;
    }
    const carried = before.filter(isText);
    const switchTextInputs = [...carried, ...after];
    // When switching away from a 0-new-turn shard that already carries verbatim retained turns
    // from a prior compaction, preserve those retained turns (projected for the target model) so
    // restart agrees 1:1 with live `ContextEngine.replaceContext`.
    if (shard.sessionTurns === 0 && shard.carriedTurns.length > 0) {
      const targetModel = { provider: switched.provider, modelId: switched.model_id };
      const projected = projectTurnsForModel(shard.carriedTurns, [], {
        targetModel,
        ...(opts.targetVision !== undefined ? { targetVision: opts.targetVision } : {}),
      });
      const retainedTurns = projected.turns.map((t) => ({ ...t, model: targetModel }));
      if (projected.turns.length > 0) {
        const { traceOpening, wire } = openingWith(handoff ?? null, switchTextInputs);
        const { history, carryOver } = assembleHistoryAndCarryOver({
          priorOpening: wire,
          retainedTurns: projected.turns,
          localTurns: [],
          carriedUserInputs: switchTextInputs,
          pendingUserInputs: [],
        });
        return {
          history: history as CompleteModelMessage[],
          staleThinkingEnd: history.length,
          carryOver,
          contextClosed: true,
          ...(traceOpening !== null ? { openingSummary: traceOpening } : {}),
          pendingModel: switched,
          sessionTokens,
          lastRequestTotal: 0,
          sessionTurns: 0,
          renderMessages: [],
          meta,
          retainedTurns,
          localTurns: [],
          priorOpening: wire,
          compactionState,
        };
      }
    }
    return closedResult(switchTextInputs, handoff);
  }

  // Carried pre-open turns were produced on this shard's own model: a model switch never carries
  // verbatim turns it has not already projected for the target.
  const targetModel = shard.activeModel ?? undefined;
  const projected = projectTurnsForModel([...shard.carriedTurns, ...shard.replayTurns], [], {
    ...(targetModel !== undefined ? { targetModel } : {}),
    ...(opts.targetVision !== undefined ? { targetVision: opts.targetVision } : {}),
  });
  const carriedLen = shard.carriedTurns.length;
  const projectedCarried = projected.turns.slice(0, carriedLen);
  const projectedReplay = projected.turns.slice(carriedLen);
  // The same turns as the model was sent them, which is what its history holds.
  const sentTurns = projectTurnsForModel(
    [
      ...shard.carriedTurns,
      ...shard.replayTurns.map((turn, i) => ({
        ...turn,
        userInputs: shard.sentInputs[i] ?? turn.userInputs,
      })),
    ],
    [],
    {
      ...(targetModel !== undefined ? { targetModel } : {}),
      ...(opts.targetVision !== undefined ? { targetVision: opts.targetVision } : {}),
    },
  ).turns;
  const sentReplay = sentTurns.slice(carriedLen);

  // From here on nothing before the thinking has changed since it was written.
  const { toolset, since: toolsetSince } = lastToolset(messages);
  const since = Math.max(toolsetSince, shard.unsettledUntil - 1);
  const recorded = [...shard.carriedTurns, ...shard.replayTurns];
  const imagesReplaced =
    opts.targetVision === false &&
    projected.turns.some(
      (turn, i) =>
        turn.userInputs.some((record, j) => record !== recorded[i]!.userInputs[j]) ||
        turn.toolOutputs.some((record, j) => record !== recorded[i]!.toolOutputs[j]),
    );
  const standing = imagesReplaced
    ? -1
    : shard.replayTurns.findIndex((turn) => messages.indexOf(turn.assistant[0]!) > since);
  const firstStanding = standing < 0 ? undefined : sentReplay[standing]!.assistant[0];

  const { history, carryOver } = assembleHistoryAndCarryOver({
    // It is part of the first turn's input where that is given as it was sent.
    priorOpening: carriedLen === 0 && shard.sentInputs[0] ? null : shard.priorOpening,
    retainedTurns: sentTurns.slice(0, carriedLen),
    localTurns: sentReplay,
    carriedUserInputs: shard.carriedUserInputs,
    pendingUserInputs: shard.pendingUserInputs,
  });

  return {
    history: history as CompleteModelMessage[],
    staleThinkingEnd: firstStanding === undefined ? history.length : history.indexOf(firstStanding),
    toolset,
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
    // The compaction requests an abandoned compaction left in the history included, as live.
    localTurns: projectedReplay,
    priorOpening: shard.priorOpening,
    compactionState,
  };
}

/** The toolset the file's context last ran with, and where a change to it was recorded (-1: never). */
function lastToolset(messages: readonly AmspRecord[]): {
  toolset: ToolDefinition[] | undefined;
  since: number;
} {
  let toolset: ToolDefinition[] | undefined;
  let since = -1;
  messages.forEach((message, i) => {
    const p = message.payload as { type?: string; tools?: ToolDefinition[] };
    if (p.type !== "tool_list_ready" || !Array.isArray(p.tools)) return;
    if (toolset !== undefined && !sameToolset(toolset, p.tools)) since = i;
    toolset = p.tools;
  });
  return { toolset, since };
}

/** Whether two toolsets are the same in a request, down to the wording. */
export function sameToolset(
  a: readonly ToolDefinition[] | undefined,
  b: readonly ToolDefinition[] | undefined,
): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function lastModelUpdate(messages: AmspRecord[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (updatedModel(messages[i]!) !== undefined) return i;
  }
  return -1;
}

export function lastSessionTokens(messages: AmspRecord[]): TokenCounts {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!;
    if (!isEventMessage(msg)) continue;
    const p = msg.payload as Partial<TokenUsagePayload>;
    if (p.type === "token_usage" && p.session) return p.session;
  }
  return emptyTokenCounts();
}

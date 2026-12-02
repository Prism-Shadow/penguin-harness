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
  applyPersistedSlotMasks,
  assembleHistoryAndCarryOver,
  cloneCanonicalTurn,
  extractRetainedSliceTrailer,
  formatShardFilename,
  injectUnavailableSegmentsNotice,
  materializeShard,
  parseShardFilename,
  projectTurnsForModel,
  reconstructCompactionStateFromRecords,
  resolveCommittedClosureEntry,
  validateSegmentAgainstTurns,
} from "../engine/compaction/index.js";
import type {
  CanonicalTurn,
  CompactionRuntimeState,
  PersistedClosureCheckpointFile,
} from "../engine/compaction/index.js";
import type {
  CompactionMode,
  CompactionReason,
  CompleteModelMessage,
  AmspRecord,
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
  /** Committed history (complete model_msg, in order), injected in one shot via setHistory; empty on compaction closure. */
  history: CompleteModelMessage[];
  /**
   * Pending input (carry-over): resent alongside new input with the first `run` after resume.
   * Already includes pairing-backfill placeholders — placeholders exist only in memory
   * (synthesized carry-over is never written to Trace) and are resynthesized on each resume.
   */
  carryOver: AmspRecord[];
  /**
   * This file's context is closed (file-level) — by a completed compaction, or by a model switch
   * whose `session_update` is still pending: resume starts a new, empty context.
   */
  contextClosed: boolean;
  /**
   * The text the next context opens with when this file's context is closed, prepended to the
   * next run's input: the `[context_summary]` (or the hand-off note) rebuilt from the closing
   * compaction; for a pending switch with no compaction, the `[model_switch_from]` handoff
   * regenerated from this file, or the text this context itself opened with.
   */
  pendingSummary?: AmspRecord;
  /** The model the next context opens on, when a completed switch's session_update is still pending in this file. */
  pendingModel?: { provider: string; model_id: string };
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
  /** Retained cross-shard canonical turns seeded when resuming a `keep_tail` context. */
  retainedTurns?: CanonicalTurn[];
  /** Local committed canonical turns recovered from the open shard. */
  localTurns?: CanonicalTurn[];
  /** Extracted shard-head opening without `[Carried user request]` items. */
  priorOpening?: AmspRecord | null;
  /** Total committed turn counts of predecessor shards referenced by `retainedTurns`. */
  shardTotalTurns?: Map<number, number>;
  /** Cumulative open-shard `request_begin.masked_slots`. */
  maskedSlots?: string[];
  /** Cumulative open-shard `request_begin.stripped_image_slots`. */
  strippedImageSlots?: string[];
  /** Recovered circuit-breaker and `no_reclaim` state. */
  compactionState?: CompactionRuntimeState;
  /** True when recovery degraded due to unavailable retained segments or missing closure checkpoint. */
  compactionDegraded?: boolean;
  /** Number of retained shard segments dropped during recovery. */
  unavailableRetainedSegments?: number;
  /** Latest upstream provider dispatch/completion timestamp (ms) on the open shard. */
  lastProviderDispatchEndMs?: number;
  /** Missing compacting-switch `session_update` to append idempotently once before opening successor shard. */
  missingSessionUpdateToRepair?: { provider: string; model_id: string };
}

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

const TRACE_FILE_RE = /^(.+)_(\d{3,})\.jsonl$/;

/**
 * Locate all Trace shard files for a Session under `<tracesDir>/<yyyy-mm-dd>/<sessionId>_<index>.jsonl`,
 * sorted ascending by numeric shard index.
 */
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

/**
 * Locate the **highest-index** Trace file for a Session (one Trace file corresponds to one
 * complete model context). Scans `<tracesDir>/<yyyy-mm-dd>/<sessionId>_<index>.jsonl`; returns
 * null if no match is found.
 */
export async function findLatestTraceFile(
  tracesDir: string,
  sessionId: string,
): Promise<LocatedTraceFile | null> {
  const all = await findSessionTraceFiles(tracesDir, sessionId);
  return all.length > 0 ? all[all.length - 1]! : null;
}

/**
 * The id of the most recent Session under this Agent, determined by the timestamp embedded in
 * session_id (ids are zero-padded, so lexical order equals chronological order). Returns null if
 * there are no Sessions.
 */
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
  /** The hand-off note's template in force at resume (see CompactionSettings.handoffNote). */
  handoffNote?: string;
  /** Expected session ID (falls back to `session_meta.payload.session_id` or `tracePath`). */
  sessionId?: string;
  /** 1-based shard index of `messages` (falls back to parsing `tracePath`, else `1`). */
  shardIndex?: number;
  /** Parsed `<sessionId>_<shardIndex>.closure.json` for this shard, when available. */
  closureCheckpoint?: PersistedClosureCheckpointFile | null;
  /** Predecessor shard's `<sessionId>_<shardIndex - 1>.closure.json`, when `messages` is an open shard `>= 2`. */
  predecessorClosureCheckpoint?: PersistedClosureCheckpointFile | null;
  /** Predecessor shard's messages, used to verify committed entries on `predecessorClosureCheckpoint`. */
  predecessorMessages?: readonly AmspRecord[];
  /** Persisted `.compaction-state/<sessionId>.json` state, when available. */
  compactionStateCheckpoint?: CompactionRuntimeState | null;
  /** Fallback cumulative `sessionTokens` from predecessor shards when `messages` has no `token_usage`. */
  fallbackSessionTokens?: TokenCounts;
  /** Synchronous raw-JSONL reader for predecessor shards (`1 .. shardIndex - 1`) to resolve `Retained context slice:`. */
  readPredecessorShard?: (shardIndex: number) => string | null;
  /** When `false`, images on retained/local turns are replaced with text notes during wire projection. */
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
  openingRecord: AmspRecord | undefined,
  behindRecords: readonly AmspRecord[],
  mode: CompactionMode,
): {
  traceOpening: AmspRecord | undefined;
  wireOpening: AmspRecord | null;
  allCarried: AmspRecord[];
} {
  const extraItems = recordsToCarriedItems(behindRecords);
  if (!openingRecord) {
    if (extraItems.length === 0) {
      return { traceOpening: undefined, wireOpening: null, allCarried: [] };
    }
    if (mode === "discard") {
      const carriedOnly = userText(
        markerBlock(MARKER_TAGS.contextSummary, buildCarriedUserRequestBlock(extraItems)),
        "harness",
      );
      return {
        traceOpening: carriedOnly,
        wireOpening: null,
        allCarried: [...behindRecords],
      };
    }
    return { traceOpening: undefined, wireOpening: null, allCarried: [...behindRecords] };
  }

  const rawText = (openingRecord.payload as { text?: string }).text ?? "";
  const sender = (openingRecord.payload as { sender?: TextSender }).sender;
  const { openingWithoutCarried, carriedItems } =
    sender === "harness"
      ? extractCarriedUserRequest(rawText)
      : { openingWithoutCarried: rawText, carriedItems: [] };
  const mergedItems = [...carriedItems, ...extraItems];
  const mergedCarriedRecords: AmspRecord[] = [
    ...carriedItems.map((it) =>
      it.sender !== undefined ? userText(it.text, it.sender) : userText(it.text),
    ),
    ...behindRecords,
  ];

  if (mergedItems.length === 0) {
    return {
      traceOpening: openingRecord,
      wireOpening: openingRecord,
      allCarried: [],
    };
  }

  const wireOpening =
    openingWithoutCarried !== "" ? userText(openingWithoutCarried, "harness") : null;
  if (extraItems.length === 0) {
    return {
      traceOpening: openingRecord,
      wireOpening,
      allCarried: mergedCarriedRecords,
    };
  }

  const carriedBlock = buildCarriedUserRequestBlock(mergedItems);
  let rebuiltText: string;
  if (openingWithoutCarried === "") {
    rebuiltText = markerBlock(MARKER_TAGS.contextSummary, carriedBlock);
  } else if (startsWithMarker(openingWithoutCarried, MARKER_TAGS.contextSummary)) {
    const closeIdx = openingWithoutCarried.lastIndexOf("[/context_summary]");
    const inner =
      closeIdx >= 0
        ? openingWithoutCarried.slice("[context_summary]".length, closeIdx).trim()
        : openingWithoutCarried;
    rebuiltText = markerBlock(MARKER_TAGS.contextSummary, `${inner}\n\n${carriedBlock}`);
  } else if (startsWithMarker(openingWithoutCarried, MARKER_TAGS.modelSwitchFrom)) {
    const closeIdx = openingWithoutCarried.lastIndexOf("[/model_switch_from]");
    const inner =
      closeIdx >= 0
        ? openingWithoutCarried.slice("[model_switch_from]".length, closeIdx).trim()
        : openingWithoutCarried;
    rebuiltText = markerBlock(MARKER_TAGS.modelSwitchFrom, `${inner}\n\n${carriedBlock}`);
  } else {
    rebuiltText = `${openingWithoutCarried}\n\n${carriedBlock}`;
  }

  return {
    traceOpening: userText(rebuiltText, "harness"),
    wireOpening,
    allCarried: mergedCarriedRecords,
  };
}

function resolveRetainedTurnsFromOpening(opts: {
  openingRecord: AmspRecord | null;
  trusted: boolean;
  sessionId: string | undefined;
  currentShardIndex: number;
  readPredecessorShard?: (shardIndex: number) => string | null;
  inMemoryShards?: ReadonlyMap<number, readonly AmspRecord[]>;
}): {
  retainedTurns: CanonicalTurn[];
  shardTotalTurns: Map<number, number>;
  inheritedMaskedSlots: string[];
  inheritedStrippedImageSlots: string[];
  updatedOpening: AmspRecord | null;
  degraded: boolean;
  unavailableCount: number;
} {
  if (!opts.openingRecord || !opts.trusted) {
    return {
      retainedTurns: [],
      shardTotalTurns: new Map(),
      inheritedMaskedSlots: [],
      inheritedStrippedImageSlots: [],
      updatedOpening: opts.openingRecord,
      degraded: false,
      unavailableCount: 0,
    };
  }
  const rawText = (opts.openingRecord.payload as { text?: string }).text ?? "";
  const trailer = extractRetainedSliceTrailer(rawText);
  if (!trailer.malformed && trailer.segments.length === 0) {
    return {
      retainedTurns: [],
      shardTotalTurns: new Map(),
      inheritedMaskedSlots: [],
      inheritedStrippedImageSlots: [],
      updatedOpening: opts.openingRecord,
      degraded: false,
      unavailableCount: 0,
    };
  }

  if (trailer.malformed || trailer.segments.length > 4 || !opts.sessionId) {
    const dropCount = Math.max(1, trailer.rawSegmentCount || trailer.segments.length);
    const updatedText = injectUnavailableSegmentsNotice(rawText, dropCount);
    return {
      retainedTurns: [],
      shardTotalTurns: new Map(),
      inheritedMaskedSlots: [],
      inheritedStrippedImageSlots: [],
      updatedOpening: userText(updatedText, "harness"),
      degraded: true,
      unavailableCount: dropCount,
    };
  }

  // Validate chronological ordering and resolve each predecessor shard strictly.
  interface ResolvedSeg {
    shardIndex: number;
    totalTurns: number;
    turns: CanonicalTurn[];
    maskedSlots: string[];
    strippedImageSlots: string[];
  }
  const resolved: (ResolvedSeg | null)[] = [];
  let prevIdx = 0;

  for (const seg of trailer.segments) {
    const stepPrevIdx = prevIdx;
    prevIdx = Math.max(prevIdx, seg.shardIndex);
    if (
      seg.sessionId !== opts.sessionId ||
      seg.shardIndex <= stepPrevIdx ||
      seg.shardIndex >= opts.currentShardIndex
    ) {
      resolved.push(null);
      continue;
    }

    let shardRecords: readonly AmspRecord[] | null = null;
    if (opts.readPredecessorShard) {
      const rawContent = opts.readPredecessorShard(seg.shardIndex);
      if (rawContent !== null) {
        try {
          shardRecords = parseTraceLines(rawContent, { onMalformed: "throw" });
        } catch {
          shardRecords = null;
        }
      }
    } else {
      shardRecords = opts.inMemoryShards?.get(seg.shardIndex) ?? null;
    }

    if (!shardRecords) {
      resolved.push(null);
      continue;
    }

    // Freeze strictly prior to any completed closing compaction_begin on that predecessor shard.
    const predClosing = closingCompaction(shardRecords as AmspRecord[]);
    let stopBefore: number | undefined;
    if (predClosing) {
      for (let i = shardRecords.length - 1; i >= 0; i--) {
        const rec = shardRecords[i]!;
        if (isEventMessage(rec) && (rec.payload as { type?: string }).type === "compaction_begin") {
          stopBefore = i;
          break;
        }
      }
    }

    const predMat = materializeShard(shardRecords, {
      source: seg.shardIndex,
      shardFilename: formatShardFilename(opts.sessionId, seg.shardIndex),
      sessionId: opts.sessionId,
      ...(stopBefore !== undefined ? { stopBeforeIndex: stopBefore } : {}),
    });

    if (
      !validateSegmentAgainstTurns(
        seg,
        opts.sessionId,
        opts.currentShardIndex,
        stepPrevIdx,
        predMat.committedTurns,
      )
    ) {
      resolved.push(null);
      continue;
    }

    const sliced = predMat.committedTurns.slice(seg.startTurn, seg.endTurn + 1);
    const masked = applyPersistedSlotMasks(sliced, seg.maskedSlots, seg.strippedImageSlots);
    resolved.push({
      shardIndex: seg.shardIndex,
      totalTurns: predMat.committedTurns.length,
      turns: masked,
      maskedSlots: [...seg.maskedSlots],
      strippedImageSlots: [...seg.strippedImageSlots],
    });
  }

  // Dropping an unavailable/invalid segment also drops all earlier segments before it.
  let lastFailedIdx = -1;
  for (let i = 0; i < resolved.length; i++) {
    if (resolved[i] === null) lastFailedIdx = i;
  }

  const kept = lastFailedIdx >= 0 ? resolved.slice(lastFailedIdx + 1) : resolved;
  const unavailableCount = lastFailedIdx >= 0 ? lastFailedIdx + 1 : 0;
  const retainedTurns: CanonicalTurn[] = [];
  const shardTotalTurns = new Map<number, number>();
  const inheritedMaskedSlots: string[] = [];
  const inheritedStrippedImageSlots: string[] = [];
  for (const item of kept) {
    if (!item) continue;
    shardTotalTurns.set(item.shardIndex, item.totalTurns);
    retainedTurns.push(...item.turns);
    inheritedMaskedSlots.push(...item.maskedSlots);
    inheritedStrippedImageSlots.push(...item.strippedImageSlots);
  }

  if (unavailableCount > 0) {
    const updatedText = injectUnavailableSegmentsNotice(rawText, unavailableCount);
    return {
      retainedTurns,
      shardTotalTurns,
      inheritedMaskedSlots,
      inheritedStrippedImageSlots,
      updatedOpening: userText(updatedText, "harness"),
      degraded: true,
      unavailableCount,
    };
  }

  return {
    retainedTurns,
    shardTotalTurns,
    inheritedMaskedSlots,
    inheritedStrippedImageSlots,
    updatedOpening: opts.openingRecord,
    degraded: false,
    unavailableCount: 0,
  };
}

/**
 * Replay a Trace file (the current context), reconstructing history and carry-over input.
 * Input is the message sequence parsed by `readTraceTolerant`.
 */
export function resumeTrace(messages: AmspRecord[], opts: ResumeTraceOptions = {}): ResumeResult {
  const meta = (messages.find(isSessionMeta) as SessionMetaMessage | undefined) ?? null;
  const parsedTraceFile = opts.tracePath ? parseShardFilename(basename(opts.tracePath)) : null;
  const effectiveSessionId =
    opts.sessionId ?? meta?.payload.session_id ?? parsedTraceFile?.sessionId;
  const currentShardIndex = opts.shardIndex ?? parsedTraceFile?.index ?? 1;

  const rawTokens = lastSessionTokens(messages);
  const sessionTokens =
    rawTokens.total > 0 || !opts.fallbackSessionTokens ? rawTokens : opts.fallbackSessionTokens;

  const recoveredCompactionState =
    opts.compactionStateCheckpoint ?? reconstructCompactionStateFromRecords(messages);

  const switched = pendingModel(messages);
  const switchAt = switched === undefined ? -1 : lastModelUpdate(messages);
  const inputBehind = (from: number): AmspRecord[] =>
    messages
      .slice(from + 1)
      .map((msg, i) => ({ msg, at: from + 1 + i }))
      .filter(({ msg }) => isUserInput(msg))
      .filter(({ msg, at }) => (at < switchAt ? isText(msg) : toolCallOutputId(msg) === null))
      .map(({ msg }) => msg);

  // Check committed closure checkpoint on this shard when closed.
  const closing = closingCompaction(messages);
  const committedEntry =
    closing || switched !== undefined
      ? resolveCommittedClosureEntry(opts.closureCheckpoint ?? null, messages)
      : null;

  if (committedEntry && (closing || switched !== undefined)) {
    const closeIdx =
      committedEntry.commitKind === "session_update" && switchAt >= 0
        ? switchAt
        : closing
          ? messages.lastIndexOf(closing)
          : switchAt;
    const behind = closeIdx >= 0 ? inputBehind(closeIdx) : [];
    const { traceOpening, wireOpening, allCarried } = mergeBehindIntoOpening(
      committedEntry.openingMessage,
      behind,
      committedEntry.mode,
    );

    const targetModelPair =
      switched ??
      (committedEntry.commitKind === "session_update" && committedEntry.targetModel
        ? {
            provider: committedEntry.targetModel.provider,
            model_id: committedEntry.targetModel.modelId,
          }
        : committedEntry.isModelSwitch && committedEntry.targetModel
          ? {
              provider: committedEntry.targetModel.provider,
              model_id: committedEntry.targetModel.modelId,
            }
          : undefined);
    const missingSessionUpdateToRepair =
      committedEntry.commitKind === "compaction" &&
      committedEntry.isModelSwitch === true &&
      committedEntry.targetModel !== undefined &&
      switched === undefined
        ? {
            provider: committedEntry.targetModel.provider,
            model_id: committedEntry.targetModel.modelId,
          }
        : undefined;

    const effectiveTokens = sessionTokens.total > 0 ? sessionTokens : committedEntry.sessionTokens;
    const inMemoryMap = new Map<number, readonly AmspRecord[]>([[currentShardIndex, messages]]);
    const sliceRes = resolveRetainedTurnsFromOpening({
      openingRecord: wireOpening,
      trusted: Boolean(
        traceOpening && (traceOpening.payload as { sender?: string }).sender === "harness",
      ),
      sessionId: effectiveSessionId,
      currentShardIndex: currentShardIndex + 1,
      readPredecessorShard: opts.readPredecessorShard,
      inMemoryShards: inMemoryMap,
    });

    const finalWireOpening = sliceRes.degraded ? sliceRes.updatedOpening : wireOpening;
    const finalTraceOpening =
      sliceRes.degraded && traceOpening
        ? userText(
            injectUnavailableSegmentsNotice(
              (traceOpening.payload as { text?: string }).text ?? "",
              sliceRes.unavailableCount,
            ),
            "harness",
          )
        : traceOpening;

    const targetForProjection = targetModelPair
      ? { provider: targetModelPair.provider, modelId: targetModelPair.model_id }
      : meta
        ? { provider: meta.payload.provider, modelId: meta.payload.model_id }
        : undefined;

    if (sliceRes.retainedTurns.length > 0) {
      const projected = projectTurnsForModel(sliceRes.retainedTurns, [], {
        ...(targetForProjection !== undefined ? { targetModel: targetForProjection } : {}),
        ...(opts.targetVision !== undefined ? { targetVision: opts.targetVision } : {}),
      });
      const { history, carryOver } = assembleHistoryAndCarryOver({
        priorOpening: finalWireOpening,
        retainedTurns: projected.turns,
        localTurns: [],
        carriedUserInputs: allCarried,
        pendingUserInputs: committedEntry.syntheticResiduals,
      });
      return {
        history: history as CompleteModelMessage[],
        carryOver,
        contextClosed: true,
        ...(finalTraceOpening !== undefined ? { openingSummary: finalTraceOpening } : {}),
        ...(targetModelPair !== undefined ? { pendingModel: targetModelPair } : {}),
        ...(missingSessionUpdateToRepair !== undefined ? { missingSessionUpdateToRepair } : {}),
        sessionTokens: effectiveTokens,
        lastRequestTotal: 0,
        sessionTurns: 0,
        renderMessages: [],
        meta,
        retainedTurns: sliceRes.retainedTurns,
        localTurns: [],
        priorOpening: finalWireOpening,
        shardTotalTurns: sliceRes.shardTotalTurns,
        maskedSlots: sliceRes.inheritedMaskedSlots,
        strippedImageSlots: sliceRes.inheritedStrippedImageSlots,
        compactionState: committedEntry.compactionState,
        ...(sliceRes.degraded || committedEntry.errorCode !== undefined
          ? { compactionDegraded: true }
          : {}),
        ...(sliceRes.unavailableCount > 0
          ? { unavailableRetainedSegments: sliceRes.unavailableCount }
          : {}),
      };
    }

    return {
      history: [],
      carryOver: [...allCarried, ...committedEntry.syntheticResiduals],
      contextClosed: true,
      ...(finalWireOpening !== null ? { pendingSummary: finalWireOpening } : {}),
      ...(finalTraceOpening !== undefined ? { openingSummary: finalTraceOpening } : {}),
      ...(targetModelPair !== undefined ? { pendingModel: targetModelPair } : {}),
      ...(missingSessionUpdateToRepair !== undefined ? { missingSessionUpdateToRepair } : {}),
      sessionTokens: effectiveTokens,
      lastRequestTotal: 0,
      sessionTurns: 0,
      renderMessages: [],
      meta,
      retainedTurns: [],
      localTurns: [],
      priorOpening: finalWireOpening,
      compactionState: committedEntry.compactionState,
      ...(sliceRes.degraded || committedEntry.errorCode !== undefined
        ? { compactionDegraded: true }
        : {}),
      ...(sliceRes.unavailableCount > 0
        ? { unavailableRetainedSegments: sliceRes.unavailableCount }
        : {}),
    };
  }

  const closedLegacy = (
    carryOver: AmspRecord[],
    opening: AmspRecord | undefined,
    degraded = false,
  ): ResumeResult => ({
    history: [],
    carryOver,
    contextClosed: true,
    ...(opening !== undefined ? { pendingSummary: opening } : {}),
    ...(switched !== undefined ? { pendingModel: switched } : {}),
    sessionTokens,
    lastRequestTotal: 0,
    sessionTurns: 0,
    renderMessages: [],
    meta,
    compactionState: recoveredCompactionState,
    ...(degraded ? { compactionDegraded: true } : {}),
  });

  if (closing) {
    const p = closing.payload;
    const closingIdx = messages.lastIndexOf(closing);
    const behind = inputBehind(closingIdx);

    // Reconstruct any unanswered human inputs pending right before the closing `compaction_begin`
    // (for standalone imported closing shards without `.closure.json`).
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
            source: "local",
            shardFilename: formatShardFilename(effectiveSessionId ?? "session", currentShardIndex),
            sessionId: effectiveSessionId,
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
          ...closedLegacy(mergedDiscard, undefined),
          openingSummary: traceWrap,
        };
      }
      return closedLegacy(mergedDiscard, undefined);
    }

    const { tracePath, handoffNote } = opts;
    if (p.error_code === undefined && p.error_message === undefined) {
      const span = closingSpan(messages);
      const spanHadRequest = span.some(isRequestBegin);
      const summaryText = extractSummary(lastCompletedReply(span));
      if (summaryText !== "") {
        return closedLegacy(behind, userText(buildContextSummaryText(summaryText, tracePath)));
      }
      if (!spanHadRequest) {
        // Zero-LLM `summarize`-mode closure imported without its `.closure.json` checkpoint:
        // open visibly degraded rather than voiding the closure.
        const merged = [...preClosureHuman, ...behind];
        const fallbackText = buildCompactionHandoff(messages, {
          ...(tracePath !== undefined ? { tracePath } : {}),
          ...(handoffNote !== undefined ? { template: handoffNote } : {}),
        });
        const degradedNote = userText(
          fallbackText.replace(
            /^\[context_summary\]\n/,
            "[context_summary]\n[closure checkpoint unavailable during import]\n\n",
          ),
          "harness",
        );
        return closedLegacy(merged, degradedNote, true);
      }
      // Pre-#83 empty-reply compaction: void closure and fall through to open-shard replay.
    } else {
      const merged = [...preClosureHuman, ...behind];
      return closedLegacy(
        merged,
        userText(buildCompactionHandoff(messages, { tracePath, template: handoffNote })),
        true,
      );
    }
  }

  // —— Open shard materialization & recovery.
  const shardFilename = formatShardFilename(effectiveSessionId ?? "session", currentShardIndex);
  const shard = materializeShard(messages, {
    source: "local",
    shardFilename,
    sessionId: effectiveSessionId,
  });

  // Check if `messages` is a partial custom-sink header on shard >= 2 whose predecessor had a
  // committed non-discard closure checkpoint and `_002.jsonl` died before writing its opening.
  if (
    currentShardIndex > 1 &&
    shard.committedTurns.length === 0 &&
    shard.rawOpeningRecord === null &&
    opts.predecessorClosureCheckpoint &&
    opts.predecessorMessages
  ) {
    const predEntry = resolveCommittedClosureEntry(
      opts.predecessorClosureCheckpoint,
      opts.predecessorMessages,
    );
    if (predEntry && predEntry.openingMessage) {
      const merged = mergeBehindIntoOpening(
        predEntry.openingMessage,
        shard.pendingUserInputs,
        predEntry.mode,
      );
      const sliceRes = resolveRetainedTurnsFromOpening({
        openingRecord: merged.wireOpening,
        trusted: true,
        sessionId: effectiveSessionId,
        currentShardIndex,
        readPredecessorShard: opts.readPredecessorShard,
      });
      const finalWire = sliceRes.degraded ? sliceRes.updatedOpening : merged.wireOpening;
      const targetModel = shard.activeModel ?? undefined;
      const projected = projectTurnsForModel(sliceRes.retainedTurns, [], {
        ...(targetModel !== undefined ? { targetModel } : {}),
        ...(opts.targetVision !== undefined ? { targetVision: opts.targetVision } : {}),
      });
      const { history, carryOver } = assembleHistoryAndCarryOver({
        priorOpening: finalWire,
        retainedTurns: projected.turns,
        localTurns: [],
        carriedUserInputs: merged.allCarried,
        pendingUserInputs: predEntry.syntheticResiduals,
      });
      return {
        history: history as CompleteModelMessage[],
        carryOver,
        contextClosed: false,
        ...(merged.traceOpening !== undefined ? { openingSummary: merged.traceOpening } : {}),
        sessionTokens: sessionTokens.total > 0 ? sessionTokens : predEntry.sessionTokens,
        lastRequestTotal: 0,
        sessionTurns: 0,
        renderMessages: [
          ...(merged.traceOpening ? [merged.traceOpening] : []),
          ...shard.renderMessages,
        ],
        meta: shard.meta,
        retainedTurns: sliceRes.retainedTurns,
        localTurns: [],
        priorOpening: finalWire,
        shardTotalTurns: sliceRes.shardTotalTurns,
        maskedSlots: Array.from(new Set([...sliceRes.inheritedMaskedSlots, ...shard.maskedSlots])),
        strippedImageSlots: Array.from(
          new Set([...sliceRes.inheritedStrippedImageSlots, ...shard.strippedImageSlots]),
        ),
        compactionState: predEntry.compactionState,
        ...(sliceRes.degraded ? { compactionDegraded: true } : {}),
      };
    }
  }

  // Resolve any `Retained context slice:` on the verified `sender: "harness"` shard-head opening.
  const sliceRes = resolveRetainedTurnsFromOpening({
    openingRecord: shard.priorOpening,
    trusted: shard.priorOpeningTrusted,
    sessionId: effectiveSessionId,
    currentShardIndex,
    readPredecessorShard: opts.readPredecessorShard,
  });

  // Apply cumulative open-shard `request_begin.{masked_slots, stripped_image_slots}` to both
  // inherited retained turns (`<pred_index>:*`) and local committed turns (`local:*`).
  const combinedMasked =
    shard.maskedSlots.length > 0 || shard.strippedImageSlots.length > 0
      ? applyPersistedSlotMasks(
          [...sliceRes.retainedTurns, ...shard.committedTurns],
          shard.maskedSlots,
          shard.strippedImageSlots,
        )
      : [...sliceRes.retainedTurns, ...shard.committedTurns].map(cloneCanonicalTurn);

  const retainedLen = sliceRes.retainedTurns.length;
  const maskedRetained = combinedMasked.slice(0, retainedLen);
  const maskedLocal = combinedMasked.slice(retainedLen);

  // When `localTurns.length === 0`, attach any checkpointed transient synthetic residuals from predecessor closure.
  let syntheticFromPred: AmspRecord[] = [];
  if (maskedLocal.length === 0 && opts.predecessorClosureCheckpoint && opts.predecessorMessages) {
    const predEntry = resolveCommittedClosureEntry(
      opts.predecessorClosureCheckpoint,
      opts.predecessorMessages,
    );
    if (predEntry && predEntry.syntheticResiduals.length > 0) {
      syntheticFromPred = [...predEntry.syntheticResiduals];
    }
  }

  const effectivePriorOpening = sliceRes.degraded ? sliceRes.updatedOpening : shard.priorOpening;
  const opensWith = shard.sessionTurns === 0 && shard.rawOpeningRecord !== null;

  // Pending switch with no compaction on an open shard (Rule 1).
  if (switched !== undefined) {
    const behindSet = new Set(messages.slice(switchAt + 1));
    const allPendingText = [
      ...(effectivePriorOpening ? [effectivePriorOpening] : []),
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
      );
    } else if (opensWith) {
      handoff = shard.rawOpeningRecord ?? undefined;
    }
    const carried = before.filter((m) => m !== handoff && isText(m));
    return closedLegacy([...carried, ...after], handoff);
  }

  const targetModel = shard.activeModel ?? undefined;
  const projected = projectTurnsForModel([...maskedRetained, ...maskedLocal], [], {
    ...(targetModel !== undefined ? { targetModel } : {}),
    ...(opts.targetVision !== undefined ? { targetVision: opts.targetVision } : {}),
  });
  const { history, carryOver } = assembleHistoryAndCarryOver({
    priorOpening: effectivePriorOpening,
    retainedTurns: projected.turns.slice(0, retainedLen),
    localTurns: projected.turns.slice(retainedLen),
    carriedUserInputs: shard.carriedUserInputs,
    pendingUserInputs: [...syntheticFromPred, ...shard.pendingUserInputs],
  });

  // Update `renderMessages[0]` in memory when `sliceRes.degraded` injected the unavailable-segment notice
  // so Web/CLI views see the exact degraded notice inside the opening banner.
  let renderMessages = shard.renderMessages;
  if (sliceRes.degraded && shard.rawOpeningRecord !== null) {
    const rawIdx = renderMessages.indexOf(shard.rawOpeningRecord);
    if (rawIdx >= 0) {
      const updatedRaw = userText(
        injectUnavailableSegmentsNotice(
          (shard.rawOpeningRecord.payload as { text?: string }).text ?? "",
          sliceRes.unavailableCount,
        ),
        "harness",
      );
      renderMessages = [...renderMessages];
      renderMessages[rawIdx] = updatedRaw;
    }
  }

  const openingSummaryForResult = opensWith
    ? sliceRes.degraded && effectivePriorOpening
      ? effectivePriorOpening
      : (shard.rawOpeningRecord ?? undefined)
    : undefined;

  return {
    history: history as CompleteModelMessage[],
    carryOver,
    contextClosed: false,
    ...(openingSummaryForResult !== undefined ? { openingSummary: openingSummaryForResult } : {}),
    sessionTokens,
    lastRequestTotal: shard.lastOrdinaryRequestTotal,
    sessionTurns: shard.sessionTurns,
    renderMessages,
    meta: shard.meta,
    ...(shard.danglingCompaction !== undefined
      ? {
          danglingCompaction: {
            reason: shard.danglingCompaction.reason,
            mode: shard.danglingCompaction.mode,
          },
        }
      : {}),
    retainedTurns: maskedRetained,
    localTurns: maskedLocal,
    priorOpening: effectivePriorOpening,
    shardTotalTurns: sliceRes.shardTotalTurns,
    maskedSlots: Array.from(new Set([...sliceRes.inheritedMaskedSlots, ...shard.maskedSlots])),
    strippedImageSlots: Array.from(
      new Set([...sliceRes.inheritedStrippedImageSlots, ...shard.strippedImageSlots]),
    ),
    compactionState: recoveredCompactionState,
    ...(sliceRes.degraded ? { compactionDegraded: true } : {}),
    ...(sliceRes.unavailableCount > 0
      ? { unavailableRetainedSegments: sliceRes.unavailableCount }
      : {}),
    lastProviderDispatchEndMs: lastDispatchTimestampMs(messages),
  };
}

/** Latest upstream provider dispatch/completion timestamp (ms) on non-isolated requests, or 0. */
function lastDispatchTimestampMs(messages: readonly AmspRecord[]): number {
  let inIsolated = false;
  let latestMs = 0;
  for (const msg of messages) {
    if (!isEventMessage(msg)) continue;
    if (isRequestBegin(msg)) {
      inIsolated = msg.payload.isolated === true;
      if (!inIsolated && typeof msg.timestamp === "string") {
        const parsed = Date.parse(msg.timestamp);
        if (Number.isFinite(parsed) && parsed > latestMs) latestMs = parsed;
      }
    } else if (isRequestEnd(msg)) {
      if (!inIsolated && typeof msg.timestamp === "string") {
        const parsed = Date.parse(msg.timestamp);
        if (Number.isFinite(parsed) && parsed > latestMs) latestMs = parsed;
      }
      inIsolated = false;
    }
  }
  return latestMs;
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

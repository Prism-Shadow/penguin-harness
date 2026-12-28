/**
 * Canonical turn materialization over a Trace shard, pre-open carried turn parsing,
 * closing-span durable commit extraction, and the four-case history/carryOver join (PRFC-0046).
 *
 * Shared by live rotation, `resumeTrace`, dry-run preview, multi-shard transcript deduplication,
 * and context breakdown so live and replayed model prefixes stay identical with zero custom
 * slice-pointer grammars or sidecar files.
 */
import { createHash } from "node:crypto";
import {
  extractCarriedUserRequest,
  MARKER_TAGS,
  parseBackgroundTaskDoneMessage,
  parseInPlaceModelSwitch,
  parseUserSteeringText,
  startsWithMarker,
  unwrapSyntheticBlock,
} from "@prismshadow/amsp/markers";
import {
  emptyTokenCounts,
  isCompleteModelMessage,
  isEventMessage,
  isSessionMeta,
  toolCallOutput,
  userText,
} from "@prismshadow/amsp/records";
import type {
  AmspRecord,
  CompactionBeginPayload,
  CompactionEndPayload,
  CompactionMode,
  CompactionReason,
  CompleteModelMessage,
  ErrorCode,
  RequestBeginPayload,
  RequestEndPayload,
  SessionMetaMessage,
  SessionUpdatePayload,
  StopReason,
  TokenCounts,
  TokenUsagePayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import { isInterruptedToolCall } from "../../interfaces/llm.js";
import { refusedAsSent, replaceInputImages, withoutAttachments } from "../rejected-images.js";
import { carriedRecordsOf, wireOpening } from "./opening-assembly.js";
import { SentInputReplay } from "./sent-input.js";
import type { SentInput } from "./sent-input.js";
import type { CanonicalTurn, CompactionRuntimeState } from "./types.js";

function isRequestBegin(msg: AmspRecord): msg is AmspRecord<RequestBeginPayload> {
  return isEventMessage(msg) && (msg.payload as { type?: string }).type === "request_begin";
}

function isRequestEnd(msg: AmspRecord): msg is AmspRecord<RequestEndPayload> {
  return isEventMessage(msg) && (msg.payload as { type?: string }).type === "request_end";
}

export const PROCESS_EXIT_TOOL_PLACEHOLDER =
  "[interrupted: process exited before the tool finished]";
export const USER_ABORT_TOOL_PLACEHOLDER = "[interrupted: tool aborted by user]";
export const CONTEXT_CONTINUED_BRIDGE = "[context continued]";

function isMainRecord(msg: AmspRecord): boolean {
  return !msg.origin || msg.origin.length === 0;
}

function toolCallOutputId(msg: AmspRecord): string | null {
  if (msg.type !== "model_msg") return null;
  const p = msg.payload as { type?: string; tool_call_id?: string };
  return p.type === "tool_call_output" ? (p.tool_call_id ?? null) : null;
}

function isConversationalOpeningCandidate(
  msg: AmspRecord,
  sessionId: string | undefined,
): { isOpening: boolean; trusted: boolean; text: string } {
  if (!isCompleteModelMessage(msg)) return { isOpening: false, trusted: false, text: "" };
  const p = msg.payload as { type?: string; role?: string; text?: string; sender?: string };
  if (p.type !== "text" || p.role !== "user" || typeof p.text !== "string") {
    return { isOpening: false, trusted: false, text: "" };
  }
  const matchesMarker =
    startsWithMarker(p.text, MARKER_TAGS.contextSummary) ||
    parseInPlaceModelSwitch(p.text, sessionId) !== null;
  if (!matchesMarker) return { isOpening: false, trusted: false, text: "" };
  return { isOpening: true, trusted: p.sender === "harness", text: p.text };
}

function isThinking(msg: AmspRecord): boolean {
  const { type } = msg.payload as { type?: string };
  return type === "thinking" || type === "inline_thinking";
}

function isSyntheticTurnRecord(msg: AmspRecord): boolean {
  if (!isCompleteModelMessage(msg)) return false;
  const p = msg.payload as { type?: string; role?: string; text?: string };
  return (
    p.type === "text" &&
    p.role === "user" &&
    typeof p.text === "string" &&
    unwrapSyntheticBlock(p.text) !== null
  );
}

/** True when a user-side non-tool record starts a fresh `read_file` deduplication epoch (human prompt / Task boundary). */
export function isHumanReadEpochBoundary(items: readonly AmspRecord[]): boolean {
  for (const msg of items) {
    if (!isCompleteModelMessage(msg)) continue;
    const p = msg.payload as { type?: string; role?: string; text?: string; sender?: string };
    if (p.role !== "user" || p.type === "tool_call_output") continue;
    if (p.type === "image_url" || p.type === "inline_data") {
      if (p.sender === undefined || p.sender === "user") return true;
      continue;
    }
    if (p.type === "text" && typeof p.text === "string") {
      if (unwrapSyntheticBlock(p.text) !== null) continue;
      if (parseBackgroundTaskDoneMessage(p.text) !== null) continue;
      if (parseUserSteeringText(p.text) !== null) {
        if (p.sender === undefined || p.sender === "user") return true;
        continue;
      }
      if (p.sender === undefined || p.sender === "user") return true;
    }
  }
  return false;
}

function hashStr(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function isStrippedImagePlaceholderText(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed.startsWith("[image stripped during compaction") ||
    trimmed.startsWith("[image omitted") ||
    trimmed.startsWith("[image removed") ||
    trimmed.startsWith("[Image ") ||
    trimmed.startsWith("[attached image ") ||
    trimmed.startsWith("[attached ")
  );
}

/**
 * Stable collision-free identity key for matching a carried pre-open `model_msg` record on
 * shard `k` against its original committed source record in an earlier shard (preserved even
 * when `tool_call_output` text was pruned to a placeholder).
 */
export function carriedRecordSourceKey(msg: AmspRecord): string | null {
  if (!isCompleteModelMessage(msg) || !isMainRecord(msg)) return null;
  const p = msg.payload as {
    type?: string;
    role?: string;
    tool_call_id?: string;
    text?: string;
    name?: string;
    image_url?: string;
    mime_type?: string;
    data?: string;
  };
  if (typeof p.type !== "string" || typeof p.role !== "string") return null;
  if (p.type === "tool_call" || p.type === "tool_call_output") {
    return `${msg.timestamp}\0${p.type}\0${p.role}\0${p.tool_call_id ?? ""}`;
  }
  if (p.type === "image_url") {
    return `${msg.timestamp}\0image_url\0${p.role}\0${hashStr(p.image_url ?? "")}`;
  }
  if (p.type === "inline_data") {
    return `${msg.timestamp}\0inline_data\0${p.role}\0${p.mime_type ?? ""}\0${hashStr(p.data ?? "")}`;
  }
  if (typeof p.text === "string") {
    return `${msg.timestamp}\0${p.type}\0${p.role}\0${hashStr(p.text)}`;
  }
  return `${msg.timestamp}\0${p.type}\0${p.role}`;
}

/**
 * Matches pre-open carried `model_msg` records on `currentRecords` against earlier shards with
 * occurrence multiplicity and awareness of pruned tool outputs, stripped image placeholders, and
 * cross-model projection. Suppresses ONLY carried records with a verified earlier source match,
 * consuming each source occurrence at most once across both exact and placeholder matches.
 */
export function findSuppressedCarriedRecordIndices(
  currentRecords: readonly AmspRecord[],
  earlierShards: readonly (readonly AmspRecord[])[],
): Set<number> {
  const carriedIndices = findPreOpenCarriedRecordIndices(currentRecords);
  if (carriedIndices.size === 0 || earlierShards.length === 0) return new Set();

  // Track each earlier main-session source record individually so every source occurrence is
  // consumed at most once across exact, stripped-image placeholder, and projected-reasoning matches.
  interface SourceOccurrence {
    consumed: boolean;
  }
  const exactPools = new Map<string, SourceOccurrence[]>();
  const imagePools = new Map<string, SourceOccurrence[]>();
  const reasoningPools = new Map<string, SourceOccurrence[]>();

  const pushPool = (map: Map<string, SourceOccurrence[]>, key: string, occ: SourceOccurrence) => {
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(occ);
  };
  const consumeOne = (map: Map<string, SourceOccurrence[]>, key: string): boolean => {
    const list = map.get(key);
    if (!list) return false;
    for (const occ of list) {
      if (!occ.consumed) {
        occ.consumed = true;
        return true;
      }
    }
    return false;
  };

  for (const shard of earlierShards) {
    let inCompaction = false;
    for (const m of shard) {
      if (!isMainRecord(m)) continue;
      if (isEventMessage(m)) {
        const t = (m.payload as { type?: string }).type;
        if (t === "compaction_begin") inCompaction = true;
        else if (t === "compaction_end") inCompaction = false;
        continue;
      }
      if (inCompaction || !isCompleteModelMessage(m)) continue;
      const occ: SourceOccurrence = { consumed: false };
      const key = carriedRecordSourceKey(m);
      if (key !== null) {
        pushPool(exactPools, key, occ);
      }
      const p = m.payload as { type?: string; role?: string };
      if ((p.type === "image_url" || p.type === "inline_data") && typeof p.role === "string") {
        pushPool(imagePools, `${m.timestamp}\0${p.role}`, occ);
      } else if ((p.type === "reasoning" || p.type === "thought") && typeof p.role === "string") {
        pushPool(reasoningPools, `${m.timestamp}\0${p.role}\0${p.type}`, occ);
      }
    }
  }

  const suppressed = new Set<number>();
  const orderedIndices = [...carriedIndices].sort((a, b) => a - b);

  // Pass 1: exact matches (including tool_call/tool_call_output, image_url/inline_data, and text).
  for (const idx of orderedIndices) {
    const rec = currentRecords[idx];
    if (!rec || !isCompleteModelMessage(rec) || !isMainRecord(rec)) continue;
    const key = carriedRecordSourceKey(rec);
    if (key !== null && consumeOne(exactPools, key)) {
      suppressed.add(idx);
    }
  }

  // Pass 2: placeholder & projected matches against remaining unconsumed source occurrences.
  for (const idx of orderedIndices) {
    if (suppressed.has(idx)) continue;
    const rec = currentRecords[idx];
    if (!rec || !isCompleteModelMessage(rec) || !isMainRecord(rec)) continue;
    const p = rec.payload as { type?: string; role?: string; text?: string };
    if (
      p.type === "text" &&
      typeof p.role === "string" &&
      typeof p.text === "string" &&
      isStrippedImagePlaceholderText(p.text)
    ) {
      if (consumeOne(imagePools, `${rec.timestamp}\0${p.role}`)) {
        suppressed.add(idx);
        continue;
      }
    }
    if ((p.type === "reasoning" || p.type === "thought") && typeof p.role === "string") {
      if (consumeOne(reasoningPools, `${rec.timestamp}\0${p.role}\0${p.type}`)) {
        suppressed.add(idx);
        continue;
      }
    }
  }
  return suppressed;
}

/**
 * Flattens canonical carried turns into the standard AMSP `model_msg` record sequence written
 * inside `_001.jsonl`'s closing compaction span and at the head of `_002.jsonl`.
 */
export function flattenCarriedTurnsToRecords(turns: readonly CanonicalTurn[]): AmspRecord[] {
  const out: AmspRecord[] = [];
  for (const turn of turns) {
    out.push(...turn.userInputs, ...turn.assistant, ...turn.toolOutputs);
  }
  return out;
}

/**
 * Parses a sequence of standard AMSP `model_msg` records into complete carried canonical turns
 * `(user_inputs*, assistant+, paired_tool_outputs*)` plus any trailing unmatched user inputs.
 */
export function parseCarriedTurnsFromRecords(
  records: readonly AmspRecord[],
  opts: {
    shardFilename: string;
    model?: { provider: string; modelId: string };
  },
): { carriedTurns: CanonicalTurn[]; trailingUserInputs: AmspRecord[] } {
  const carriedTurns: CanonicalTurn[] = [];
  let userInputs: AmspRecord[] = [];
  let assistant: AmspRecord[] = [];
  let toolCallIds: string[] = [];
  let toolOutputs = new Map<string, AmspRecord>();

  const flushTurn = (): void => {
    if (assistant.length === 0) return;
    const orderedOutputs: AmspRecord[] = [];
    for (const id of toolCallIds) {
      const found = toolOutputs.get(id);
      if (found) orderedOutputs.push(found);
    }
    const idx = carriedTurns.length;
    carriedTurns.push({
      shardFilename: opts.shardFilename,
      ordinal: idx,
      ...(opts.model !== undefined ? { model: { ...opts.model } } : {}),
      startsNewReadEpoch: idx === 0 || isHumanReadEpochBoundary(userInputs),
      userInputs: [...userInputs],
      assistant: [...assistant],
      toolOutputs: orderedOutputs,
    });
    userInputs = [];
    assistant = [];
    toolCallIds = [];
    toolOutputs = new Map();
  };

  for (const msg of records) {
    if (!isCompleteModelMessage(msg)) continue;
    const role = (msg.payload as { role?: string }).role;
    if (role === "assistant") {
      if (assistant.length > 0 && toolOutputs.size > 0) {
        flushTurn();
      }
      assistant.push(msg);
      const tp = msg.payload as Partial<ToolCallPayload>;
      if (tp.type === "tool_call" && typeof tp.tool_call_id === "string") {
        toolCallIds.push(tp.tool_call_id);
      }
      continue;
    }
    if (role === "user") {
      const outId = toolCallOutputId(msg);
      if (outId !== null) {
        if (assistant.length > 0 && toolCallIds.includes(outId)) {
          toolOutputs.set(outId, msg);
          if (toolOutputs.size === toolCallIds.length) {
            flushTurn();
          }
          continue;
        }
        // Orphan tool_call_output outside any open carried turn: ignore.
        continue;
      }
      if (assistant.length > 0) {
        flushTurn();
      }
      if (!isSyntheticTurnRecord(msg)) {
        userInputs.push(msg);
      }
    }
  }

  if (assistant.length > 0) {
    flushTurn();
  }

  return { carriedTurns, trailingUserInputs: userInputs };
}

/**
 * Extracts the exact indices of pre-open carried `model_msg` records on a shard (sitting after the
 * shard opening and before the first `task_begin` or `request_begin`, belonging to complete carried
 * turns) so multi-shard readers can suppress duplicates only when earlier shards carry their source.
 */
export function findPreOpenCarriedRecordIndices(
  messages: readonly AmspRecord[],
  sessionId?: string,
): Set<number> {
  const result = new Set<number>();
  let checkedOpening = false;
  const candidateEntries: { index: number; msg: AmspRecord }[] = [];

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    if (!isMainRecord(msg)) continue;
    if (isSessionMeta(msg)) continue;
    if (isEventMessage(msg)) {
      const t = (msg.payload as { type?: string }).type;
      if (t === "task_begin" || t === "request_begin" || t === "compaction_begin") break;
      continue;
    }
    if (!isCompleteModelMessage(msg)) continue;
    const role = (msg.payload as { role?: string }).role;
    if (!checkedOpening && role === "user" && toolCallOutputId(msg) === null) {
      checkedOpening = true;
      const cand = isConversationalOpeningCandidate(msg, sessionId);
      if (cand.isOpening) continue;
    }
    candidateEntries.push({ index: i, msg });
  }

  if (candidateEntries.length === 0) return result;
  const parsed = parseCarriedTurnsFromRecords(
    candidateEntries.map((e) => e.msg),
    { shardFilename: "" },
  );
  const carriedRecords = new Set<AmspRecord>(flattenCarriedTurnsToRecords(parsed.carriedTurns));
  for (const entry of candidateEntries) {
    if (carriedRecords.has(entry.msg)) {
      result.add(entry.index);
    }
  }
  return result;
}

export interface ShardMaterializationOptions {
  /** Basename of this shard (`<sid>_001.jsonl`). */
  shardFilename: string;
  /** Expected session ID when known (falls back to `session_meta.payload.session_id`). */
  sessionId?: string;
  /**
   * Whether the unanswered input the opening names was sent as it reads there (the closed file's
   * `ridesOnPlain`); false where that isn't known.
   */
  carriedPlain?: boolean;
  /** Optional exclusive record index to stop replaying at (e.g. a closing `compaction_begin`). */
  stopBeforeIndex?: number;
}

export interface CommittedClosingCompaction {
  reason: CompactionReason;
  mode: CompactionMode;
  openingRecord: AmspRecord | null;
  carriedTurns: CanonicalTurn[];
  errorCode?: ErrorCode;
  errorMessage?: string;
}

export interface MaterializedShard {
  meta: SessionMetaMessage | null;
  activeModel: { provider: string; modelId: string } | null;
  /** Extracted shard-head opening record (with `[Carried user request]` stripped), or `null`. */
  priorOpening: AmspRecord | null;
  /** True only when `priorOpening` (or a `[Carried user request]`-only wrapper) carried `sender: "harness"`. */
  priorOpeningTrusted: boolean;
  /** Raw shard-head opening record before `[Carried user request]` extraction, for UI rendering. */
  rawOpeningRecord: AmspRecord | null;
  /** Reversibly decoded human/user items extracted from `[Carried user request]` at shard head. */
  carriedUserInputs: AmspRecord[];
  /** Carried pre-open `model_msg` turns recorded at the head of this rotated shard (do NOT increment `sessionTurns`). */
  carriedTurns: CanonicalTurn[];
  /** Committed live tool-closed turns on this shard (outside compaction spans). */
  committedTurns: CanonicalTurn[];
  /** All committed turns on this shard, including committed in-band compaction rounds for open-shard replay. */
  replayTurns: CanonicalTurn[];
  /**
   * By `replayTurns` index, the input a turn was sent where it reads otherwise than `userInputs`
   * (a `[turn_aborted]` or `[turn_retried]` block). It holds `priorOpening` too where that went
   * with the turn's request.
   */
  sentInputs: (AmspRecord[] | undefined)[];
  /** Thinking recorded before this index may stand behind input the file can't tell the form of. */
  unsettledUntil: number;
  /** Whether the unanswered input this file leaves goes on without a block of a failed request. */
  ridesOnPlain: boolean;
  /** Remaining non-`tool_call_output` user inputs after the last committed request. */
  pendingUserInputs: AmspRecord[];
  /** Count of committed live ordinary turns on this shard (`0` until a live request completes). */
  sessionTurns: number;
  /** Latest positive `token_usage.request.total` from a completed ordinary main-session request. */
  lastOrdinaryRequestTotal: number;
  /** Latest cumulative `token_usage.session` on this shard (zero if none). */
  sessionTokens: TokenCounts;
  /** Display messages for Web/CLI replay. */
  renderMessages: AmspRecord[];
  /** Committed closing compaction span (`compaction_end(status: "completed")`), when this shard closed via compaction. */
  closingCompaction?: CommittedClosingCompaction;
  /** Derived dual circuit-breaker counters across this shard's compaction events. */
  consecutiveSummarizeFailures: number;
  consecutiveFatalRotations: number;
  /** Unclosed `compaction_begin` at the end of the shard, if any. */
  danglingCompaction?: {
    reason: CompactionReason;
    mode: CompactionMode;
    timestamp?: string;
  };
}

/**
 * Materializes a single shard's records into pre-open carried turns, live committed canonical turns,
 * `priorOpening`, `carriedUserInputs`, closing-span committed opening/carried turns, dual
 * circuit-breaker counters, and pending user inputs.
 */
export function materializeShard(
  messages: readonly AmspRecord[],
  opts: ShardMaterializationOptions,
): MaterializedShard {
  const limit =
    opts.stopBeforeIndex !== undefined
      ? Math.min(opts.stopBeforeIndex, messages.length)
      : messages.length;

  let meta: SessionMetaMessage | null = null;
  let activeModel: { provider: string; modelId: string } | null = null;
  for (let i = 0; i < limit; i++) {
    const m = messages[i]!;
    if (!isMainRecord(m)) continue;
    if (isSessionMeta(m)) {
      meta = m;
      activeModel = { provider: m.payload.provider, modelId: m.payload.model_id };
      break;
    }
  }
  const effectiveSessionId = opts.sessionId ?? meta?.payload.session_id;

  let priorOpening: AmspRecord | null = null;
  let priorOpeningTrusted = false;
  let rawOpeningRecord: AmspRecord | null = null;
  let carriedUserInputs: AmspRecord[] = [];
  let checkedFirstUserText = false;

  // Pre-open carried records sit after `session_meta` + optional opening, BEFORE the first
  // `task_begin`, `request_begin`, or `compaction_begin`.
  let inPreOpenHeader = true;
  const preOpenRecords: AmspRecord[] = [];
  let carriedTurns: CanonicalTurn[] = [];
  let preOpenFinalized = false;

  interface RawCommittedTurn {
    model?: { provider: string; modelId: string };
    inCompaction: boolean;
    userInputs: AmspRecord[];
    assistant: AmspRecord[];
    toolCallIds: string[];
    toolOutputs: Map<string, AmspRecord>;
    abortedAfter: boolean;
    /** How its request was sent, and which process sent it. */
    sent: SentInput;
    process: number;
  }

  const rawTurns: RawCommittedTurn[] = [];
  const allCommittedCallIds = new Set<string>();
  const isolatedCallIds = new Set<string>();

  const recordToolOutputForTurn = (callId: string, item: AmspRecord, overwrite: boolean): void => {
    for (let k = rawTurns.length - 1; k >= 0; k--) {
      const rt = rawTurns[k]!;
      if (rt.toolCallIds.includes(callId)) {
        if (overwrite || !rt.toolOutputs.has(callId)) {
          rt.toolOutputs.set(callId, item);
        }
        return;
      }
    }
  };

  let pending: AmspRecord[] = [];
  let snapshot: AmspRecord[] = [];
  // How many of the snapshot's first records the context was owed before a compaction's request.
  let owed = 0;
  let outputs: AmspRecord[] = [];
  let inRequest = false;
  let currentRequestIsolated = false;
  let currentRequestTokenTotal = 0;
  let lastRequestWasOrdinaryCompleted = false;

  let inCompaction = false;
  let compactionPending: AmspRecord[] = [];
  let closingSpanTrailingRecords: AmspRecord[] = [];
  let danglingBegin: AmspRecord<CompactionBeginPayload> | null = null;
  let closingCompaction: CommittedClosingCompaction | undefined;

  let consecutiveSummarizeFailures = 0;
  let consecutiveFatalRotations = 0;

  let sessionTurns = 0;
  let lastOrdinaryRequestTotal = 0;
  let sessionTokens: TokenCounts = emptyTokenCounts();
  const renderMessages: AmspRecord[] = [];

  // What each request was sent. A process writes its toolset once, behind its first input: a
  // further one on the file is a restart, which starts from the plain input.
  const sentInput = new SentInputReplay();
  let requestInput: SentInput = { records: [], known: true };
  let compactionRetried = false;
  const processStarts: number[] = [];
  const plainInput = (): AmspRecord[] => [
    ...(rawTurns.length === 0 && carriedTurns.length === 0 && priorOpening ? [priorOpening] : []),
    ...(rawTurns.length === 0 ? carriedUserInputs : []),
    ...pending.filter((item) => toolCallOutputId(item) === null),
  ];

  const finalizePreOpen = (): void => {
    if (preOpenFinalized) return;
    preOpenFinalized = true;
    parsePreOpen();
    // An opening names the input that rode on, not the form it had after a failed request.
    sentInput.restart(plainInput(), carriedUserInputs.length === 0 || opts.carriedPlain === true);
  };

  const parsePreOpen = (): void => {
    inPreOpenHeader = false;
    if (preOpenRecords.length === 0) return;
    const parsed = parseCarriedTurnsFromRecords(preOpenRecords, {
      shardFilename: opts.shardFilename,
      ...(activeModel !== null ? { model: { ...activeModel } } : {}),
    });
    carriedTurns = parsed.carriedTurns;
    if (parsed.trailingUserInputs.length > 0) {
      pending = [...parsed.trailingUserInputs, ...pending];
    }
  };

  const dropUncommittedRound = (): void => {
    if (!currentRequestIsolated) {
      if (inCompaction) {
        // The compaction's own prompts are dropped with it; what it had folded in is owed still.
        const kept = snapshot.filter((m, i) => i < owed || toolCallOutputId(m) !== null);
        pending = [...kept, ...pending];
      } else {
        pending = [...snapshot, ...pending];
      }
    }
    snapshot = [];
    outputs = [];
    inRequest = false;
    currentRequestIsolated = false;
    currentRequestTokenTotal = 0;
    lastRequestWasOrdinaryCompleted = false;
  };

  for (let i = 0; i < limit; i++) {
    const msg = messages[i]!;
    if (!isMainRecord(msg)) {
      if (isCompleteModelMessage(msg) || isSessionMeta(msg)) {
        renderMessages.push(msg);
      }
      continue;
    }

    if (isSessionMeta(msg)) {
      meta = msg;
      activeModel = { provider: msg.payload.provider, modelId: msg.payload.model_id };
      continue;
    }

    if (isEventMessage(msg)) {
      const p = msg.payload;
      if (p.type === "task_begin") {
        finalizePreOpen();
        continue;
      }
      if (p.type === "approval_decision") {
        sentInput.decide((p as { tool_call_id: string }).tool_call_id);
        continue;
      }
      if (p.type === "tool_list_ready") {
        processStarts.push(i);
        if (preOpenFinalized && processStarts.length > 1) {
          if (inRequest) dropUncommittedRound();
          sentInput.restart(plainInput());
        }
        continue;
      }
      if (p.type === "session_update") {
        const u = p as SessionUpdatePayload;
        if (typeof u.provider === "string" && typeof u.model_id === "string") {
          activeModel = { provider: u.provider, modelId: u.model_id };
          consecutiveSummarizeFailures = 0;
          consecutiveFatalRotations = 0;
        }
        renderMessages.push(msg);
        continue;
      }
      if (p.type === "token_usage") {
        const tu = p as TokenUsagePayload;
        if (tu.session) sessionTokens = tu.session;
        if (!inCompaction && !currentRequestIsolated && (tu.request?.total ?? 0) > 0) {
          if (inRequest) {
            currentRequestTokenTotal = tu.request.total;
          } else if (lastRequestWasOrdinaryCompleted) {
            lastOrdinaryRequestTotal = tu.request.total;
          }
        }
        continue;
      }
      if (p.type === "compaction_begin") {
        finalizePreOpen();
        if (inRequest) dropUncommittedRound();
        lastRequestWasOrdinaryCompleted = false;
        inCompaction = true;
        compactionRetried = false;
        sentInput.beginSpan();
        compactionPending = [];
        closingSpanTrailingRecords = [];
        danglingBegin = msg as AmspRecord<CompactionBeginPayload>;
        const cbState = { consecutiveSummarizeFailures, consecutiveFatalRotations };
        applyCircuitBreakerTransition(cbState, {
          kind: "compaction_begin",
          reason: danglingBegin.payload.reason,
        });
        consecutiveSummarizeFailures = cbState.consecutiveSummarizeFailures;
        consecutiveFatalRotations = cbState.consecutiveFatalRotations;
        continue;
      }
      if (p.type === "compaction_end") {
        const ce = p as CompactionEndPayload;
        if (inRequest) dropUncommittedRound();
        lastRequestWasOrdinaryCompleted = false;
        const cbState = { consecutiveSummarizeFailures, consecutiveFatalRotations };
        applyCircuitBreakerTransition(cbState, {
          kind: "compaction_end",
          reason: ce.reason,
          mode: ce.mode,
          status: ce.status,
          ...(ce.attempt !== undefined ? { attempt: ce.attempt } : {}),
          ...(ce.error_code !== undefined ? { errorCode: ce.error_code } : {}),
        });
        consecutiveSummarizeFailures = cbState.consecutiveSummarizeFailures;
        consecutiveFatalRotations = cbState.consecutiveFatalRotations;
        if (ce.status === "completed") {
          // Parse durable committed opening + carried turns written right before compaction_end.
          let openingRecord: AmspRecord | null = null;
          let carriedSlice = closingSpanTrailingRecords;
          if (carriedSlice.length > 0) {
            const first = carriedSlice[0]!;
            const cand = isConversationalOpeningCandidate(first, effectiveSessionId);
            if (cand.isOpening && cand.trusted) {
              openingRecord = first;
              carriedSlice = carriedSlice.slice(1);
            }
          }
          const parsedCarried = parseCarriedTurnsFromRecords(carriedSlice, {
            shardFilename: opts.shardFilename,
            ...(activeModel !== null ? { model: { ...activeModel } } : {}),
          });
          closingCompaction = {
            reason: ce.reason,
            mode: ce.mode,
            openingRecord,
            carriedTurns: parsedCarried.carriedTurns,
            ...(ce.error_code !== undefined ? { errorCode: ce.error_code } : {}),
            ...(ce.error_message !== undefined ? { errorMessage: ce.error_message } : {}),
          };
        }
        compactionPending = [];
        closingSpanTrailingRecords = [];
        inCompaction = false;
        danglingBegin = null;
        continue;
      }
      if (p.type === "abort") {
        renderMessages.push(msg);
        if (!inCompaction) sentInput.abort((p as { error_code?: string }).error_code);
        if (rawTurns.length > 0 && !inRequest) {
          rawTurns[rawTurns.length - 1]!.abortedAfter = true;
        }
        continue;
      }
      if (isRequestBegin(msg)) {
        finalizePreOpen();
        if (inRequest) dropUncommittedRound();
        inRequest = true;
        currentRequestIsolated = msg.payload.isolated === true;
        currentRequestTokenTotal = 0;
        lastRequestWasOrdinaryCompleted = false;

        if (inCompaction) {
          // A new compaction request clears any earlier trailing candidate records.
          closingSpanTrailingRecords = [];
        }

        if (currentRequestIsolated) {
          snapshot = compactionPending;
          compactionPending = [];
        } else if (inCompaction) {
          owed = pending.length;
          const prompt = compactionPending.filter((item) => toolCallOutputId(item) === null);
          requestInput = sentInput.beginCompaction(prompt);
          if (compactionRetried) requestInput.known = false;
          snapshot = [...pending, ...compactionPending];
          pending = [];
          compactionPending = [];
        } else {
          requestInput = sentInput.begin();
          snapshot = pending;
          pending = [];
        }
        continue;
      }
      if (isRequestEnd(msg)) {
        if (!inRequest) continue;
        if (msg.payload.status === "completed") {
          if (currentRequestIsolated) {
            for (const out of outputs) {
              const tp = out.payload as Partial<ToolCallPayload>;
              if (tp.type === "tool_call" && tp.tool_call_id) {
                isolatedCallIds.add(tp.tool_call_id);
              }
            }
          } else {
            const nonToolInputs: AmspRecord[] = [];
            for (const item of snapshot) {
              const outId = toolCallOutputId(item);
              if (outId !== null) {
                if (allCommittedCallIds.has(outId)) {
                  recordToolOutputForTurn(outId, item, true);
                }
              } else if (!isSyntheticTurnRecord(item)) {
                nonToolInputs.push(item);
              }
            }
            const turnCallIds: string[] = [];
            const committedAssistant: AmspRecord[] = [];
            for (const out of outputs) {
              if (isInterruptedToolCall(out)) continue;
              committedAssistant.push(out);
              const tp = out.payload as Partial<ToolCallPayload>;
              if (tp.type === "tool_call" && tp.tool_call_id) {
                turnCallIds.push(tp.tool_call_id);
                allCommittedCallIds.add(tp.tool_call_id);
              }
            }
            rawTurns.push({
              ...(activeModel !== null ? { model: { ...activeModel } } : {}),
              inCompaction,
              userInputs: nonToolInputs,
              assistant: committedAssistant,
              toolCallIds: turnCallIds,
              toolOutputs: new Map(),
              abortedAfter: false,
              sent: requestInput,
              process: processStarts.length,
            });
            sentInput.commit();
            if (!inCompaction) {
              sessionTurns += 1;
              lastRequestWasOrdinaryCompleted = true;
              if (currentRequestTokenTotal > 0) {
                lastOrdinaryRequestTotal = currentRequestTokenTotal;
              }
            } else {
              lastRequestWasOrdinaryCompleted = false;
            }
          }
          snapshot = [];
          outputs = [];
          inRequest = false;
          currentRequestIsolated = false;
          currentRequestTokenTotal = 0;
        } else {
          if (inCompaction) compactionRetried ||= !currentRequestIsolated;
          else if (!currentRequestIsolated) sentInput.fail(msg.payload, outputs);
          const code = msg.payload.error_code;
          const imagesRefused = code === "image_rejected";
          if (
            !currentRequestIsolated &&
            (imagesRefused || (!inCompaction && refusedAsSent(code)))
          ) {
            snapshot = imagesRefused ? replaceInputImages(snapshot) : withoutAttachments(snapshot);
            for (const item of snapshot) {
              const outId = toolCallOutputId(item);
              if (outId !== null && allCommittedCallIds.has(outId)) {
                recordToolOutputForTurn(outId, item, true);
              }
            }
          }
          dropUncommittedRound();
        }
        continue;
      }
      continue;
    }

    if (isCompleteModelMessage(msg)) {
      const role = (msg.payload as { role?: string }).role;

      // Inside a compaction span, when not inside an active request, capture any committed
      // opening + carried turn records written immediately before `compaction_end(completed)`.
      if (inCompaction && !inRequest) {
        const outId = toolCallOutputId(msg);
        if (outId !== null && isolatedCallIds.has(outId)) {
          continue;
        }
        if (closingSpanTrailingRecords.length > 0) {
          closingSpanTrailingRecords.push(msg);
          continue;
        }
        if (role === "user" && outId === null) {
          const cand = isConversationalOpeningCandidate(msg, effectiveSessionId);
          if (cand.isOpening && cand.trusted) {
            closingSpanTrailingRecords.push(msg);
            continue;
          }
        }
        renderMessages.push(msg);
        if (role === "user") {
          if (outId !== null && allCommittedCallIds.has(outId)) {
            recordToolOutputForTurn(outId, msg, false);
          }
          compactionPending.push(msg);
        }
        continue;
      }

      if (inCompaction && inRequest) {
        if (!currentRequestIsolated) {
          renderMessages.push(msg);
        }
        if (role === "assistant") {
          outputs.push(msg);
        }
        continue;
      }

      renderMessages.push(msg);

      if (inPreOpenHeader) {
        if (role === "user" && toolCallOutputId(msg) === null && !checkedFirstUserText) {
          checkedFirstUserText = true;
          const cand = isConversationalOpeningCandidate(msg, effectiveSessionId);
          if (cand.isOpening) {
            rawOpeningRecord = msg;
            priorOpeningTrusted = cand.trusted;
            if (cand.trusted) {
              priorOpening = wireOpening(msg);
              carriedUserInputs = carriedRecordsOf(
                extractCarriedUserRequest(cand.text).carriedItems,
              );
            } else {
              priorOpening = msg;
            }
            continue;
          }
        }
        preOpenRecords.push(msg);
        continue;
      }

      if (role === "user") {
        const outId = toolCallOutputId(msg);
        if (outId !== null) {
          if (isolatedCallIds.has(outId)) continue;
          if (allCommittedCallIds.has(outId)) {
            recordToolOutputForTurn(outId, msg, false);
          }
          sentInput.output(msg);
          pending.push(msg);
          continue;
        }
        sentInput.add(msg);
        pending.push(msg);
      } else if (inRequest) {
        outputs.push(msg);
      }
    }
  }

  finalizePreOpen();
  if (inRequest) dropUncommittedRound();

  const remainingUserInputs: AmspRecord[] = [];
  for (const item of pending) {
    const outId = toolCallOutputId(item);
    if (outId !== null) {
      if (allCommittedCallIds.has(outId)) {
        recordToolOutputForTurn(outId, item, false);
      }
    } else {
      remainingUserInputs.push(item);
    }
  }
  // Pair any tool outputs that landed inside an abandoned compaction span without resending
  // uncommitted compaction prompts/reminders as carry-over user text.
  for (const item of compactionPending) {
    const outId = toolCallOutputId(item);
    if (outId !== null && allCommittedCallIds.has(outId)) {
      recordToolOutputForTurn(outId, item, false);
    }
  }

  const buildTurns = (source: typeof rawTurns): CanonicalTurn[] =>
    source.map((raw, idx) => {
      const userInputs =
        idx === 0 && carriedUserInputs.length > 0
          ? [...carriedUserInputs, ...raw.userInputs]
          : [...raw.userInputs];
      // The order the live engine sends a turn's outputs in: those the tools wrote, in call
      // order (tools finish in any order), then the placeholders of the calls that have none.
      const persistedOutputs: AmspRecord[] = [];
      const placeholders: AmspRecord[] = [];
      for (const callId of raw.toolCallIds) {
        const persisted = raw.toolOutputs.get(callId);
        if (persisted !== undefined) {
          persistedOutputs.push(persisted);
          continue;
        }
        const placeholderText = raw.abortedAfter
          ? USER_ABORT_TOOL_PLACEHOLDER
          : PROCESS_EXIT_TOOL_PLACEHOLDER;
        placeholders.push(
          toolCallOutput({ toolCallId: callId, output: placeholderText, status: "aborted" }),
        );
      }
      const toolOutputs = [...persistedOutputs, ...placeholders];
      return {
        shardFilename: opts.shardFilename,
        ordinal: idx,
        ...(raw.model !== undefined ? { model: raw.model } : {}),
        startsNewReadEpoch: idx === 0 || isHumanReadEpochBoundary(userInputs),
        userInputs,
        assistant: [...raw.assistant],
        toolOutputs,
      };
    });

  // Only ordinary (non-compaction) live turns belong to `committedTurns`; `replayTurns` preserves
  // committed in-band compaction rounds too so an abandoned compaction replays cleanly.
  const committedTurns = buildTurns(rawTurns.filter((r) => !r.inCompaction));
  const replayTurns = buildTurns(rawTurns);

  // A turn reads as it was sent only where thinking was written behind it before the next restart.
  // Without any there is nothing to keep valid, and releases before this one went on from the plain
  // input: what was written after that restart stands behind it.
  let unsettledUntil = 0;
  const sentInputs = rawTurns.map(({ sent, process }, i) => {
    const plain = [
      ...(i === 0 && carriedTurns.length === 0 && priorOpening ? [priorOpening] : []),
      ...replayTurns[i]!.userInputs,
    ];
    if (
      sent.known &&
      sent.records.length === plain.length &&
      sent.records.every((record, j) => record === plain[j])
    ) {
      return undefined;
    }
    const thoughtBehind = rawTurns
      .slice(i)
      .some((turn) => turn.process === process && turn.assistant.some(isThinking));
    if (!thoughtBehind) return undefined;
    if (sent.known) return sent.records;
    unsettledUntil = Math.max(unsettledUntil, processStarts[process] ?? messages.length);
    return undefined;
  });

  return {
    meta,
    activeModel,
    priorOpening,
    priorOpeningTrusted,
    rawOpeningRecord,
    carriedUserInputs: replayTurns.length === 0 ? carriedUserInputs : [],
    carriedTurns,
    committedTurns,
    replayTurns,
    sentInputs,
    unsettledUntil,
    ridesOnPlain: sentInput.ridesOnPlain(closingCompaction !== undefined),
    pendingUserInputs: remainingUserInputs,
    sessionTurns,
    lastOrdinaryRequestTotal,
    sessionTokens,
    renderMessages,
    ...(closingCompaction !== undefined ? { closingCompaction } : {}),
    consecutiveSummarizeFailures,
    consecutiveFatalRotations,
    ...(danglingBegin !== null
      ? {
          danglingCompaction: {
            reason: danglingBegin.payload.reason,
            mode: danglingBegin.payload.mode,
            ...(danglingBegin.timestamp !== undefined
              ? { timestamp: danglingBegin.timestamp }
              : {}),
          },
        }
      : {}),
  };
}

export interface AssembleHistoryOptions {
  /** Shard-head opening (`null` when empty, e.g. `discard`). */
  priorOpening: AmspRecord | null;
  /** Carried human inputs when `localTurns.length === 0`. */
  carriedUserInputs?: readonly AmspRecord[];
  /** Carried turns (`R >= 0`). */
  retainedTurns?: readonly CanonicalTurn[];
  /** Live canonical turns on the active shard (`L >= 0`). */
  localTurns: readonly CanonicalTurn[];
  /** Remaining non-tool user inputs / synthetic residuals pending for the next turn. */
  pendingUserInputs?: readonly AmspRecord[];
}

/**
 * Joins `priorOpening`, `retainedTurns` (`R`), `localTurns` (`L`), `carriedUserInputs`, and
 * `pendingUserInputs` into `(history, carryOver)`:
 * - Non-empty `history` ALWAYS starts on `role: "user"` and ALWAYS ends on `role: "assistant"`.
 * - Every non-final turn keeps its `toolOutputs` in `history` ahead of the next turn.
 * - The overall final turn's `toolOutputs` ALWAYS moves to the head of `carryOver`.
 */
export function assembleHistoryAndCarryOver(opts: AssembleHistoryOptions): {
  history: AmspRecord[];
  carryOver: AmspRecord[];
} {
  const retained = opts.retainedTurns ?? [];
  const local = opts.localTurns;
  const carried = local.length === 0 ? (opts.carriedUserInputs ?? []) : [];
  const pending = opts.pendingUserInputs ?? [];
  const allTurns: CanonicalTurn[] = [...retained, ...local];

  if (allTurns.length === 0) {
    const carryOver: AmspRecord[] = [
      ...(opts.priorOpening !== null ? [opts.priorOpening] : []),
      ...carried,
      ...pending,
    ];
    return { history: [], carryOver };
  }

  const history: AmspRecord[] = [];
  for (let i = 0; i < allTurns.length; i++) {
    const turn = allTurns[i]!;
    const userBatch: AmspRecord[] = [];
    if (i === 0 && opts.priorOpening !== null) {
      userBatch.push(opts.priorOpening);
    }
    if (i > 0) {
      userBatch.push(...allTurns[i - 1]!.toolOutputs);
    }
    userBatch.push(...turn.userInputs);
    if (userBatch.length === 0) {
      userBatch.push(userText(CONTEXT_CONTINUED_BRIDGE, "harness"));
    }
    history.push(...userBatch, ...turn.assistant);
  }

  const finalToolOutputs = allTurns[allTurns.length - 1]!.toolOutputs;
  const carryOver: AmspRecord[] = [...finalToolOutputs, ...carried, ...pending];
  return { history, carryOver };
}

/** Clones a `CanonicalTurn`'s arrays while preserving unmodified `AmspRecord` identity & timestamps. */
export function cloneCanonicalTurn(turn: CanonicalTurn): CanonicalTurn {
  return {
    ...turn,
    ...(turn.model !== undefined ? { model: { ...turn.model } } : {}),
    userInputs: [...turn.userInputs],
    assistant: [...turn.assistant],
    toolOutputs: [...turn.toolOutputs],
  };
}

/**
 * Shared dual circuit-breaker state transition used identically by live compaction execution
 * and Trace replay (`materializeTraceShard` / `foldCircuitBreakerEvents`).
 *
 * - `model_switch`, `policy_change`, and `compaction_begin(reason: "manual")` reset both counters.
 * - `compaction_end(status: "completed")` resets `consecutiveFatalRotations`. For automatic
 *   `summarize` spans that actually attempted summarization (`(attempt ?? 0) > 0`), `errorCode`
 *   increments `consecutiveSummarizeFailures` while a clean summary resets it. Zero-attempt
 *   completions (ordinary refusal handoffs, zero-LLM pruning skips, circuit-broken fallbacks)
 *   leave `consecutiveSummarizeFailures` unchanged.
 * - `compaction_end(status: "fatal")` on automatic reasons increments `consecutiveFatalRotations`
 *   independently.
 */
export function applyCircuitBreakerTransition(
  state: Pick<
    CompactionRuntimeState,
    "consecutiveSummarizeFailures" | "consecutiveFatalRotations" | "lastSummarizeErrorCode"
  >,
  event:
    | { kind: "model_switch" }
    | { kind: "policy_change" }
    | { kind: "compaction_begin"; reason: CompactionReason }
    | {
        kind: "compaction_end";
        reason: CompactionReason;
        mode: CompactionMode;
        status: StopReason;
        attempt?: number;
        errorCode?: ErrorCode;
      },
): void {
  if (event.kind === "model_switch" || event.kind === "policy_change") {
    state.consecutiveSummarizeFailures = 0;
    state.consecutiveFatalRotations = 0;
    delete state.lastSummarizeErrorCode;
    return;
  }
  if (event.kind === "compaction_begin") {
    if (event.reason === "manual") {
      state.consecutiveSummarizeFailures = 0;
      state.consecutiveFatalRotations = 0;
      delete state.lastSummarizeErrorCode;
    }
    return;
  }
  if (event.status === "completed") {
    state.consecutiveFatalRotations = 0;
    if (event.reason !== "manual" && event.mode === "summarize" && (event.attempt ?? 0) > 0) {
      if (event.errorCode !== undefined) {
        state.consecutiveSummarizeFailures += 1;
        state.lastSummarizeErrorCode = event.errorCode;
      } else {
        state.consecutiveSummarizeFailures = 0;
        delete state.lastSummarizeErrorCode;
      }
    }
  } else if (event.status === "fatal" && event.reason !== "manual") {
    state.consecutiveFatalRotations += 1;
  }
}

/**
 * Folds dual circuit-breaker counters (`consecutiveSummarizeFailures`,
 * `consecutiveFatalRotations`) across an ordered list of Trace shards (oldest -> latest)
 * so restarts preserve breaker state across rotated shards. `before` is what both counters stood
 * at ahead of the oldest: a counter that is still infinite after an infinite one depends on it.
 */
export function foldCircuitBreakerEvents(
  shards: readonly (readonly AmspRecord[])[],
  before = 0,
): {
  consecutiveSummarizeFailures: number;
  consecutiveFatalRotations: number;
} {
  const state: Pick<
    CompactionRuntimeState,
    "consecutiveSummarizeFailures" | "consecutiveFatalRotations" | "lastSummarizeErrorCode"
  > = {
    consecutiveSummarizeFailures: before,
    consecutiveFatalRotations: before,
  };
  for (const records of shards) {
    for (const msg of records) {
      if (!isMainRecord(msg) || !isEventMessage(msg)) continue;
      const p = msg.payload as { type?: string };
      if (p.type === "session_update") {
        const su = p as SessionUpdatePayload;
        if (typeof su.provider === "string" && typeof su.model_id === "string") {
          applyCircuitBreakerTransition(state, { kind: "model_switch" });
        }
        continue;
      }
      if (p.type === "compaction_begin") {
        const cb = p as CompactionBeginPayload;
        applyCircuitBreakerTransition(state, { kind: "compaction_begin", reason: cb.reason });
        continue;
      }
      if (p.type === "compaction_end") {
        const ce = p as CompactionEndPayload;
        applyCircuitBreakerTransition(state, {
          kind: "compaction_end",
          reason: ce.reason,
          mode: ce.mode,
          status: ce.status,
          ...(ce.attempt !== undefined ? { attempt: ce.attempt } : {}),
          ...(ce.error_code !== undefined ? { errorCode: ce.error_code } : {}),
        });
      }
    }
  }
  return {
    consecutiveSummarizeFailures: state.consecutiveSummarizeFailures,
    consecutiveFatalRotations: state.consecutiveFatalRotations,
  };
}

/**
 * Canonical turn materialization over a Trace shard and the four-case history/carryOver join.
 *
 * Shared by live rotation, cold-cache `pre_turn`, `resumeTrace`, and context breakdown so live and
 * replayed model prefixes stay identical.
 */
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
  CompactionMode,
  CompactionReason,
  CompleteModelMessage,
  RequestBeginPayload,
  RequestEndPayload,
  SessionMetaMessage,
  SessionUpdatePayload,
  TokenCounts,
  TokenUsagePayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import { isInterruptedToolCall } from "../../interfaces/llm.js";
import { replaceInputImages } from "../rejected-images.js";
import type { CanonicalTurn, TurnSource } from "./types.js";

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

export interface ShardMaterializationOptions {
  /** Defining source (`"local"` on the active shard, or numeric predecessor shard index). */
  source: TurnSource;
  /** Basename of this shard (`<sid>_001.jsonl`). */
  shardFilename: string;
  /** Expected session ID when known (falls back to `session_meta.payload.session_id`). */
  sessionId?: string;
  /** Optional exclusive record index to stop replaying at (e.g. a closing `compaction_begin`). */
  stopBeforeIndex?: number;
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
  /** Committed tool-closed turns on this shard. */
  committedTurns: CanonicalTurn[];
  /** Remaining non-`tool_call_output` user inputs after the last committed request. */
  pendingUserInputs: AmspRecord[];
  /** Cumulative `masked_slots` persisted on non-isolated `request_begin` records in this shard. */
  maskedSlots: string[];
  /** Cumulative `stripped_image_slots` persisted on non-isolated `request_begin` records in this shard. */
  strippedImageSlots: string[];
  /** Count of committed ordinary turns (outside compaction spans). */
  sessionTurns: number;
  /** Latest positive `token_usage.request.total` from a completed ordinary main-session request. */
  lastOrdinaryRequestTotal: number;
  /** Latest cumulative `token_usage.session` on this shard (zero if none). */
  sessionTokens: TokenCounts;
  /** Display messages for Web/CLI replay. */
  renderMessages: AmspRecord[];
  /** Unclosed `compaction_begin` at the end of the shard, if any. */
  danglingCompaction?: {
    reason: CompactionReason;
    mode: CompactionMode;
    timestamp?: string;
  };
}

/**
 * Materializes a single shard's records into canonical turns, `priorOpening`, `carriedUserInputs`,
 * open-shard `request_begin` mask slots, and pending user inputs.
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
  let sawFirstRequestBegin = false;
  let checkedFirstUserText = false;

  interface RawCommittedTurn {
    model?: { provider: string; modelId: string };
    inCompaction: boolean;
    userInputs: AmspRecord[];
    assistant: AmspRecord[];
    toolCallIds: string[];
    toolOutputs: Map<string, AmspRecord>;
    abortedAfter: boolean;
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
  let outputs: AmspRecord[] = [];
  let inRequest = false;
  let currentRequestIsolated = false;
  let currentRequestTokenTotal = 0;
  let lastRequestWasOrdinaryCompleted = false;

  let inCompaction = false;
  let compactionPending: AmspRecord[] = [];
  let danglingBegin: AmspRecord<CompactionBeginPayload> | null = null;

  const maskedSlots: string[] = [];
  const strippedImageSlots: string[] = [];
  const seenMasked = new Set<string>();
  const seenStripped = new Set<string>();

  let sessionTurns = 0;
  let lastOrdinaryRequestTotal = 0;
  let sessionTokens: TokenCounts = emptyTokenCounts();
  const renderMessages: AmspRecord[] = [];

  const dropUncommittedRound = (): void => {
    if (!currentRequestIsolated) {
      if (inCompaction) {
        const keepTools = snapshot.filter((m) => toolCallOutputId(m) !== null);
        pending = [...keepTools, ...pending];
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
      if (p.type === "session_update") {
        const u = p as SessionUpdatePayload;
        if (typeof u.provider === "string" && typeof u.model_id === "string") {
          activeModel = { provider: u.provider, modelId: u.model_id };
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
        if (inRequest) dropUncommittedRound();
        lastRequestWasOrdinaryCompleted = false;
        inCompaction = true;
        compactionPending = [];
        danglingBegin = msg as AmspRecord<CompactionBeginPayload>;
        continue;
      }
      if (p.type === "compaction_end") {
        if (inRequest) dropUncommittedRound();
        lastRequestWasOrdinaryCompleted = false;
        // Discard any unused compaction prompt/reminder left in compactionPending.
        compactionPending = [];
        inCompaction = false;
        danglingBegin = null;
        continue;
      }
      if (p.type === "abort") {
        renderMessages.push(msg);
        if (rawTurns.length > 0 && !inRequest) {
          rawTurns[rawTurns.length - 1]!.abortedAfter = true;
        }
        continue;
      }
      if (isRequestBegin(msg)) {
        if (inRequest) dropUncommittedRound();
        sawFirstRequestBegin = true;
        inRequest = true;
        currentRequestIsolated = msg.payload.isolated === true;
        currentRequestTokenTotal = 0;
        lastRequestWasOrdinaryCompleted = false;

        if (!currentRequestIsolated) {
          for (const slot of msg.payload.masked_slots ?? []) {
            if (!seenMasked.has(slot)) {
              seenMasked.add(slot);
              maskedSlots.push(slot);
            }
          }
          for (const slot of msg.payload.stripped_image_slots ?? []) {
            if (!seenStripped.has(slot)) {
              seenStripped.add(slot);
              strippedImageSlots.push(slot);
            }
          }
        }

        if (currentRequestIsolated) {
          // Isolated compaction attempt consumes only from compactionPending, leaving main `pending` untouched.
          snapshot = compactionPending;
          compactionPending = [];
        } else if (inCompaction) {
          snapshot = [...pending, ...compactionPending];
          pending = [];
          compactionPending = [];
        } else {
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
            // Record any eligible tool_call_output carried in snapshot before filtering userInputs.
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
            });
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
          if (!currentRequestIsolated && msg.payload.error_code === "image_rejected") {
            snapshot = replaceInputImages(snapshot);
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
      renderMessages.push(msg);
      const role = (msg.payload as { role?: string }).role;
      if (role === "user") {
        const outId = toolCallOutputId(msg);
        if (outId !== null) {
          if (isolatedCallIds.has(outId)) {
            continue;
          }
          if (allCommittedCallIds.has(outId)) {
            recordToolOutputForTurn(outId, msg, false);
          }
          if (inCompaction) compactionPending.push(msg);
          else pending.push(msg);
          continue;
        }

        // Check shard-head engine opening on the very first non-tool user message before request_begin.
        if (!sawFirstRequestBegin && !inCompaction && !checkedFirstUserText) {
          checkedFirstUserText = true;
          const cand = isConversationalOpeningCandidate(msg, effectiveSessionId);
          if (cand.isOpening) {
            rawOpeningRecord = msg;
            priorOpeningTrusted = cand.trusted;
            if (cand.trusted) {
              const { openingWithoutCarried, carriedItems } = extractCarriedUserRequest(cand.text);
              priorOpening =
                carriedItems.length === 0
                  ? msg
                  : openingWithoutCarried !== ""
                    ? userText(openingWithoutCarried, "harness")
                    : null;
              carriedUserInputs = carriedItems.map((it) =>
                it.sender !== undefined ? userText(it.text, it.sender) : userText(it.text),
              );
            } else {
              priorOpening = msg;
            }
            continue;
          }
        }

        if (inCompaction) {
          compactionPending.push(msg);
        } else {
          pending.push(msg);
        }
      } else if (inRequest) {
        outputs.push(msg);
      }
    }
  }

  if (inRequest) dropUncommittedRound();

  // Also scan remaining `pending` for any tool_call_output answering a committed tool_call.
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

  // Build tool-closed canonical turns T_0, T_1, ...
  const committedTurns: CanonicalTurn[] = rawTurns.map((raw, idx) => {
    const userInputs =
      idx === 0 && carriedUserInputs.length > 0
        ? [...carriedUserInputs, ...raw.userInputs]
        : [...raw.userInputs];
    const toolOutputs: AmspRecord[] = raw.toolCallIds.map((callId) => {
      const persisted = raw.toolOutputs.get(callId);
      if (persisted !== undefined) return persisted;
      const placeholderText = raw.abortedAfter
        ? USER_ABORT_TOOL_PLACEHOLDER
        : PROCESS_EXIT_TOOL_PLACEHOLDER;
      return toolCallOutput({
        toolCallId: callId,
        output: placeholderText,
        status: "aborted",
      }) as CompleteModelMessage;
    });
    return {
      source: opts.source,
      shardFilename: opts.shardFilename,
      ordinal: idx,
      ...(raw.model !== undefined ? { model: raw.model } : {}),
      startsNewReadEpoch: idx === 0 || isHumanReadEpochBoundary(userInputs),
      userInputs,
      assistant: [...raw.assistant],
      toolOutputs,
    };
  });

  return {
    meta,
    activeModel,
    priorOpening,
    priorOpeningTrusted,
    rawOpeningRecord,
    carriedUserInputs: committedTurns.length === 0 ? carriedUserInputs : [],
    committedTurns,
    pendingUserInputs: remainingUserInputs,
    maskedSlots,
    strippedImageSlots,
    sessionTurns,
    lastOrdinaryRequestTotal,
    sessionTokens,
    renderMessages,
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
  /** Carried human inputs when `localTurns.length === 0` (`[]` once `T_0` commits, since `T_0.userInputs` already leads with them). */
  carriedUserInputs?: readonly AmspRecord[];
  /** Retained cross-shard canonical turns (`R >= 0`). */
  retainedTurns?: readonly CanonicalTurn[];
  /** Local canonical turns on the active shard (`L >= 0`). */
  localTurns: readonly CanonicalTurn[];
  /** Remaining non-tool user inputs / synthetic residuals pending for the next turn. */
  pendingUserInputs?: readonly AmspRecord[];
}

/**
 * Joins `priorOpening`, `retainedTurns` (`R`), `localTurns` (`L`), `carriedUserInputs`, and
 * `pendingUserInputs` into `(history, carryOver)` across all four `(R, L)` combinations:
 *
 * - Non-empty `history` ALWAYS starts on `role: "user"` and ALWAYS ends on `role: "assistant"`.
 * - Every non-final turn keeps its `toolOutputs` in `history` ahead of the next turn (inserting a
 *   `[context continued]` user bridge only if two `assistant` turns would ever touch with zero
 *   intervening `user` records).
 * - The overall final turn's `toolOutputs` ALWAYS moves to the head of `carryOver`.
 * - Every item appears at most once across `[...history, ...carryOver]`.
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
      // Guarantee `history` starts on `user` and two `assistant` blocks never touch.
      userBatch.push(userText(CONTEXT_CONTINUED_BRIDGE, "harness"));
    }
    history.push(...userBatch, ...turn.assistant);
  }

  const finalToolOutputs = allTurns[allTurns.length - 1]!.toolOutputs;
  const carryOver: AmspRecord[] = [...finalToolOutputs, ...carried, ...pending];
  return { history, carryOver };
}

/** Clones a `CanonicalTurn`'s arrays so element replacement during masking/trimming never mutates caller snapshots while preserving unmodified `AmspRecord` identity. */
export function cloneCanonicalTurn(turn: CanonicalTurn): CanonicalTurn {
  return {
    ...turn,
    ...(turn.model !== undefined ? { model: { ...turn.model } } : {}),
    userInputs: [...turn.userInputs],
    assistant: [...turn.assistant],
    toolOutputs: [...turn.toolOutputs],
  };
}

/**
 * Shared runtime data structures for the configurable compaction pipeline, canonical turn
 * materialization, provenance-bound cross-shard slice pointers, and atomic sidecar checkpoints.
 */
import type { AmspRecord, ErrorCode, TokenCounts } from "@prismshadow/amsp/records";
import type { ToolDefinition } from "../../interfaces/index.js";
import type { LLMInterface } from "../../interfaces/llm.js";

/** Shard-qualified origin of a canonical turn: `"local"` on the active shard or a predecessor's numeric shard index. */
export type TurnSource = "local" | number;

/**
 * One tool-closed canonical turn `T_k = (user_inputs, assistant, tool_outputs)`.
 * Every boundary between `T_{k-1}` and `T_k` is a closed tool boundary.
 */
export interface CanonicalTurn {
  /** `"local"` when defined on the current shard, or the predecessor's numeric shard index (`>= 1`). */
  source: TurnSource;
  /** Basename of the Trace shard holding the raw turn records (e.g. `<sid>_001.jsonl`). */
  shardFilename: string;
  /** 0-based turn ordinal within its defining shard. */
  ordinal: number;
  /** Model identity active when this turn committed, when recorded in the shard timeline. */
  model?: { provider: string; modelId: string };
  /** True when a human prompt or Task boundary starts a fresh `read_file` deduplication epoch on this turn. */
  startsNewReadEpoch: boolean;
  /** Non-`tool_call_output` `role: "user"` items sent on this turn. */
  userInputs: AmspRecord[];
  /** Committed `role: "assistant"` items produced on this turn. */
  assistant: AmspRecord[];
  /** Paired `tool_call_output` items answering `assistant`'s `tool_call`s in declaration order. */
  toolOutputs: AmspRecord[];
}

/** Parsed segment of a `Retained context slice:` trailer line. */
export interface RetainedSliceSegment {
  sessionId: string;
  shardIndex: number;
  shardFilename: string;
  startTurn: number;
  endTurn: number;
  totalTurns: number;
  maskedSlots: string[];
  strippedImageSlots: string[];
}

/** Confined restoration policy snapshot supplied by the host or SDK Session. */
export interface RestorationPolicy {
  /** True when the Session denies all tool/file access (e.g. `"deny-all"` / `"Denied All"`). */
  denyAll?: boolean;
  /** True when file-read capability is disabled for this Session. */
  readDisabled?: boolean;
  /** Persisted and SDK-configured masked paths enforced during `restore_state` even on open-network presets. */
  maskPaths?: readonly string[];
  /** Protected secret-store or state file paths whose canonical path and `(dev, ino)` identity are excluded. */
  protectedPaths?: readonly string[];
}

/** Parameters for building an isolated compaction client (`summarize.model` or `overflow_trim_head`). */
export interface IsolatedCompactionClientRequest {
  /** Target auxiliary model, or `undefined` to build an isolated client on the Session's active model. */
  model?: { provider: string; modelId: string };
  /** Tools exposed to the isolated compaction client (`[]` when `maxRounds === 0`). */
  tools: ToolDefinition[];
}

/** Constructed isolated compaction client and its target capabilities. */
export interface IsolatedCompactionClientHandle {
  llm: LLMInterface;
  provider: string;
  modelId: string;
  vision?: boolean;
  contextWindow?: number;
}

/** Persisted circuit-breaker and `no_reclaim` state for a Session. */
export interface CompactionRuntimeState {
  consecutiveSummarizeFailures: number;
  lastSummarizeErrorCode?: ErrorCode;
  consecutiveFatalRotations: number;
  noReclaimArmed: boolean;
  noReclaimFloor?: number;
  configDigest?: string;
}

/** On-disk JSON shape of `<sessionId>.compaction-state.json`. */
export interface PersistedCompactionStateFile {
  version: 1;
  sessionId: string;
  consecutive_summarize_failures: number;
  last_summarize_error_code?: ErrorCode;
  consecutive_fatal_rotations: number;
  no_reclaim_armed: boolean;
  no_reclaim_floor?: number;
  config_digest?: string;
  updated_at: string;
}

/**
 * One versioned entry inside `<sessionId>_<shardIndex>.closure.json`.
 * Entries are keyed to the closing `compaction_begin` timestamp or a subsequent deferred
 * `session_update` switch candidate so candidate staging never overwrites the prior committed entry.
 */
export interface ClosureCheckpointEntry {
  /** Monotonic entry version within this shard's closure file (1, 2, …). */
  entryVersion: number;
  /** `"compaction"` for the initial shard closure, `"session_update"` for a deferred switch candidate. */
  commitKind: "compaction" | "session_update";
  /** Timestamp of the `compaction_begin` record that opened this closure. */
  compactionBeginTimestamp?: string;
  /** Closed-vocabulary closure mode (`"discard"` or `"summarize"`). */
  mode: "discard" | "summarize";
  /** True only when this closure was initiated by an explicit model switch (`switchModel`). */
  isModelSwitch?: boolean;
  /** Target model when this closure or deferred switch changes models. */
  targetModel?: { provider: string; modelId: string };
  /** Assembled `sender: "harness"` opening `model_msg` (absent on `discard` when carried human input is empty). */
  openingMessage?: AmspRecord;
  /** Human/non-tool user inputs already pending at closure time (before post-`compaction_end` writes). */
  pendingInputsAtClosure: AmspRecord[];
  /** Transient synthetic `[turn_aborted]` / `[turn_retried]` records kept until `T_0` commits. */
  syntheticResiduals: AmspRecord[];
  /** Cumulative `sessionTokens` baseline carried into the successor shard. */
  sessionTokens: TokenCounts;
  /** Circuit-breaker and `no_reclaim` state as of this closure commit. */
  compactionState: CompactionRuntimeState;
  /** Degraded error code stamped on `compaction_end`, when applicable. */
  errorCode?: ErrorCode;
  /** Degraded error message stamped on `compaction_end`, when applicable. */
  errorMessage?: string;
  createdAt: string;
}

/** On-disk JSON shape of `<sessionId>_<shardIndex>.closure.json`. */
export interface PersistedClosureCheckpointFile {
  version: 1;
  sessionId: string;
  closingShardIndex: number;
  entries: ClosureCheckpointEntry[];
}

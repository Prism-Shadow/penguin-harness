/**
 * Shared runtime data structures for the fixed 4-stage session compaction pipeline (PRFC-0046),
 * canonical turn materialization, confined working-state restoration, and dual circuit breaker.
 */
import type { AmspRecord, ErrorCode } from "@prismshadow/amsp/records";
import type { ToolDefinition } from "../../interfaces/index.js";
import type { LLMInterface } from "../../interfaces/llm.js";

/**
 * One tool-closed canonical turn `T_k = (user_inputs, assistant, tool_outputs)`.
 * Every boundary between `T_{k-1}` and `T_k` is a closed tool boundary.
 */
export interface CanonicalTurn {
  /** Basename of the Trace shard holding the raw turn records (e.g. `<sid>_001.jsonl`). */
  shardFilename: string;
  /** 0-based turn ordinal within its defining sequence. */
  ordinal: number;
  /** Model identity active when this turn committed, when known and verified. */
  model?: { provider: string; modelId: string };
  /**
   * False when this turn was replayed as a carried pre-open turn from a standalone shard without
   * verified origin metadata; cross-model wire projection then strips unverified foreign `fidelity`
   * and opaque reasoning blocks.
   */
  originVerified?: boolean;
  /** True when a human prompt or Task boundary starts a fresh `read_file` deduplication epoch on this turn. */
  startsNewReadEpoch: boolean;
  /** Non-`tool_call_output` `role: "user"` items sent on this turn. */
  userInputs: AmspRecord[];
  /** Committed `role: "assistant"` items produced on this turn. */
  assistant: AmspRecord[];
  /** Paired `tool_call_output` items answering `assistant`'s `tool_call`s in declaration order. */
  toolOutputs: AmspRecord[];
}

/** Confined restoration policy snapshot supplied by the host or SDK Session. */
export interface RestorationPolicy {
  /** True when the Session denies all tool/file access (e.g. `"deny-all"` / `"Denied All"`). */
  denyAll?: boolean;
  /** True when file-read capability is disabled for this Session. */
  readDisabled?: boolean;
  /**
   * True when the Session requires interactive approval before file reads (e.g. `"always-ask"`),
   * suppressing unattended disk re-reads during `restore_state`.
   */
  interactiveApproval?: boolean;
  /**
   * True when the Session runs under `"read-only"` approval mode, where only tools explicitly
   * marked read-only (`permission === "r"`) may execute unattended without approval.
   */
  readOnlyApproval?: boolean;
  /**
   * Explicit unattended-read authorization for callers without a live `EnvironmentInterface`
   * (such as side-effect-free dry-run preview). Defaults to `false` (fail closed) when absent.
   */
  unattendedReadAllowed?: boolean;
  /** Persisted and SDK-configured masked paths enforced during `restore_state` even on open-network presets. */
  maskPaths?: readonly string[];
  /** Protected secret-store or state file paths whose canonical path and `(dev, ino)` identity are excluded. */
  protectedPaths?: readonly string[];
}

/** Parameters for building an isolated compaction client (`summarize_model` or overflow retry). */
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

/** Runtime dual circuit-breaker and `no_reclaim` state for a Session. */
export interface CompactionRuntimeState {
  consecutiveSummarizeFailures: number;
  lastSummarizeErrorCode?: ErrorCode;
  consecutiveFatalRotations: number;
  noReclaimArmed: boolean;
  noReclaimFloor?: number;
  configDigest?: string;
}

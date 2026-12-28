/**
 * Two-layer flat session compaction policy schema, strict write-time validation,
 * lenient read-time parsing, and per-field provenance resolution (PRFC-0046).
 *
 * Precedence: Agent override (`agent_state/system_config.yaml` `compaction`)
 *           > Project default (`.project_config.toml` `[compaction]`)
 *           > Built-in model-aware defaults (PRFC-0045 + PRFC-0046).
 */
import { createHash } from "node:crypto";
import type { CompactionMode } from "@prismshadow/amsp/records";
import { resolveCompactionThreshold } from "../llm/context-limits.js";
import type { ResolvedCompactionThreshold } from "../llm/context-limits.js";
import {
  COMPACTION_SCRATCHPAD_PLACEHOLDER,
  DEFAULT_COMPACTION_HANDOFF_NOTE,
  DEFAULT_COMPACTION_MAX_ROUNDS,
  DEFAULT_COMPACTION_PROMPT,
  DEFAULT_COMPACTION_REMINDER,
} from "./default-config.js";
import type { ModelRef } from "./project-config.js";

export { DEFAULT_COMPACTION_HANDOFF_NOTE } from "./default-config.js";

// ---------------------------------------------------------------------------
// Built-in defaults & engine constants
// ---------------------------------------------------------------------------

export const DEFAULT_COMPACTION_MODE: CompactionMode = "summarize";
export const DEFAULT_COMPACTION_MAX_SESSION_TURNS = -1;
export const DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES = 3;
export const DEFAULT_PRUNE_TOOL_OUTPUTS_ENABLED = true;
export const DEFAULT_PRUNE_PROTECT_RECENT_TOKENS = 40_000;
export const DEFAULT_PRUNE_STRIP_OLD_IMAGES = false;
export const DEFAULT_PRUNE_MIN_OUTPUT_TOKENS = 200;
export const DEFAULT_POST_PRUNE_BUDGET_RATIO = 0.75;
export const DEFAULT_RETAIN_TOKENS = 0;
export const DEFAULT_RESTORE_RECENT_FILES = true;
export const DEFAULT_RESTORE_SCRATCHPAD_PLAN = true;
export const DEFAULT_RESTORE_BACKGROUND_TASKS = true;

// Engine-owned working-state restoration caps (internal defaults).
export const DEFAULT_RESTORE_RECENT_FILES_MAX_FILES = 5;
export const DEFAULT_RESTORE_RECENT_FILES_MAX_TOKENS_PER_FILE = 5000;
export const DEFAULT_RESTORE_RECENT_FILES_MAX_TOTAL_TOKENS = 25000;
export const DEFAULT_RESTORE_SCRATCHPAD_MAX_PLAN_TOKENS = 4000;
export const DEFAULT_RESTORE_SCRATCHPAD_MAX_FILES = 20;

/** What the note below starts with, and is told by. */
export const ZERO_LLM_NOTE_LEAD =
  "Earlier tool outputs were pruned to reclaim context budget without calling a summarization model.";

/**
 * Default continuity prose for zero-LLM compactions (such as Stage-1 pruning skipping Stage 2):
 * carries no error wording so neither the model nor the user sees a false failure notice.
 */
export const DEFAULT_ZERO_LLM_HANDOFF_NOTE = `${ZERO_LLM_NOTE_LEAD} Full unpruned outputs remain available in the Trace file below.

Trace file (JSONL, one record per line): {{TRACE_PATH}}
Hand-off files written earlier, if any, are under ${COMPACTION_SCRATCHPAD_PLACEHOLDER}/handoff/.

Continue the task from the current state. Consent does not carry over: anything that requires user approval must be requested again.`;

// ---------------------------------------------------------------------------
// Raw two-layer configuration types
// ---------------------------------------------------------------------------

/** `max_context_length` value stored in Project `[compaction]` or Agent `compaction`. */
export type CompactionMaxContextLength = number | "auto";

/** Object form of `prune_tool_outputs`. */
export interface PruneToolOutputsObjectConfig {
  enabled?: boolean;
  protect_recent_tokens?: number;
  strip_old_images?: boolean;
}

/** Boolean shorthand or object form of `prune_tool_outputs`. */
export type PruneToolOutputsConfig = boolean | PruneToolOutputsObjectConfig;

/** Object form of `restore_state`. */
export interface RestoreStateObjectConfig {
  recent_files?: boolean;
  scratchpad_plan?: boolean;
  background_tasks?: boolean;
}

/** Boolean shorthand or object form of `restore_state`. */
export type RestoreStateConfig = boolean | RestoreStateObjectConfig;

/**
 * Shared flat compaction policy layer stored in `.project_config.toml` `[compaction]`
 * and inherited/overridden per field by `agent_state/system_config.yaml` `compaction`.
 */
export interface CompactionPolicyLayer {
  mode?: CompactionMode;
  max_context_length?: CompactionMaxContextLength;
  post_turn_ratio?: number;
  max_session_turns?: number;
  max_consecutive_failures?: number;
  prune_tool_outputs?: PruneToolOutputsConfig;
  retain_tokens?: number;
  summarize_model?: ModelRef;
  restore_state?: RestoreStateConfig;
}

/**
 * Agent-level compaction config stored in `agent_state/system_config.yaml` `compaction`.
 * Extends the shared flat policy vocabulary with optional Agent-specific prompt/handoff overrides.
 */
export interface AgentCompactionConfig extends CompactionPolicyLayer {
  prompt?: string;
  max_rounds?: number;
  reminder?: string;
  handoff_note?: string;
}

// ---------------------------------------------------------------------------
// Resolved policy & per-field provenance
// ---------------------------------------------------------------------------

export type CompactionProvenance = "default" | "project" | "agent";

export interface ResolvedPruneToolOutputs {
  enabled: boolean;
  protectRecentTokens: number;
  stripOldImages: boolean;
}

export interface ResolvedRestoreState {
  recentFiles: boolean;
  scratchpadPlan: boolean;
  backgroundTasks: boolean;
}

export interface CompactionPolicyProvenance {
  mode: CompactionProvenance;
  max_context_length: CompactionProvenance;
  post_turn_ratio: CompactionProvenance;
  max_session_turns: CompactionProvenance;
  max_consecutive_failures: CompactionProvenance;
  prune_tool_outputs: {
    enabled: CompactionProvenance;
    protect_recent_tokens: CompactionProvenance;
    strip_old_images: CompactionProvenance;
  };
  retain_tokens: CompactionProvenance;
  summarize_model: CompactionProvenance;
  restore_state: {
    recent_files: CompactionProvenance;
    scratchpad_plan: CompactionProvenance;
    background_tasks: CompactionProvenance;
  };
  prompt: CompactionProvenance;
  max_rounds: CompactionProvenance;
  reminder: CompactionProvenance;
  handoff_note: CompactionProvenance;
}

export interface ResolvedCompactionPolicy {
  mode: CompactionMode;
  /** Raw resolved `max_context_length` (`"auto"`, positive integer, or `-1`). */
  maxContextLengthSetting: CompactionMaxContextLength;
  /** Resolved threshold details (mode, integer trigger, window). */
  threshold: ResolvedCompactionThreshold;
  /** Effective hard context token threshold (`> 0` enabled, `-1` disabled). */
  maxContextLength: number;
  /** Optional post-turn soft trigger ratio in `[0.5, 1.0)`. */
  postTurnRatio?: number;
  /** Effective post-turn soft trigger in tokens (`max(1, floor(threshold * postTurnRatio))`), if enabled. */
  postTurnThreshold?: number;
  /** Session cumulative turn threshold (`> 0` enabled, `-1` unlimited). */
  maxSessionTurns: number;
  /** Consecutive failure ceiling for the dual circuit breaker (`>= 1`, default `3`). */
  maxConsecutiveFailures: number;
  /** Deterministic pre-summary tool-output pruning settings. */
  pruneToolOutputs: ResolvedPruneToolOutputs;
  /** Verbatim recent-turn retention token budget (`>= 0`, default `0`). */
  retainTokens: number;
  /** Optional auxiliary summarization model `(provider, model_id)`. */
  summarizeModel?: ModelRef;
  /** Confined working-state restoration toggles. */
  restoreState: ResolvedRestoreState;
  /** Effective summarization prompt (with `{{SCRATCHPAD_DIR}}` substituted when provided). */
  prompt: string;
  /** Effective max tool rounds for in-band summarization (`>= 0`, default `8`). */
  maxRounds: number;
  /** Effective reminder sent after each compaction tool round. */
  reminder: string;
  /** Effective hand-off note used when summarization fails or is skipped by the circuit breaker. */
  handoffNote: string;
  /** Per-field & sub-field layer provenance (`default` | `project` | `agent`). */
  provenance: CompactionPolicyProvenance;
  /** Non-fatal lenient parse warnings surfaced during read. */
  warnings: string[];
  /** Deterministic SHA-256 digest of the resolved policy (triggers circuit-breaker reset on change). */
  configDigest: string;
}

// ---------------------------------------------------------------------------
// Strict write-time validation
// ---------------------------------------------------------------------------

export class CompactionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CompactionConfigError";
  }
}

const SHARED_KEYS = new Set([
  "mode",
  "max_context_length",
  "post_turn_ratio",
  "max_session_turns",
  "max_consecutive_failures",
  "prune_tool_outputs",
  "retain_tokens",
  "summarize_model",
  "restore_state",
]);

const AGENT_EXTRA_KEYS = new Set(["prompt", "max_rounds", "reminder", "handoff_note"]);
const AGENT_KEYS = new Set([...SHARED_KEYS, ...AGENT_EXTRA_KEYS]);
const PRUNE_KEYS = new Set(["enabled", "protect_recent_tokens", "strip_old_images"]);
const RESTORE_KEYS = new Set(["recent_files", "scratchpad_plan", "background_tasks"]);
const MODEL_REF_KEYS = new Set(["provider", "model_id"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertNoUnknownKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  prefix: string,
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new CompactionConfigError(`${prefix} contains unknown key "${key}".`);
    }
  }
}

export interface ValidateCompactionWriteOptions {
  scope: "project" | "agent";
}

/**
 * Strictly validates a compaction policy object before writing to `.project_config.toml` or
 * `agent_state/system_config.yaml`. Rejects unknown keys, invalid types, and out-of-range scalars
 * with {@link CompactionConfigError}.
 */
export function validateCompactionPolicyWrite(
  raw: unknown,
  opts: ValidateCompactionWriteOptions,
): AgentCompactionConfig {
  if (!isPlainObject(raw)) {
    throw new CompactionConfigError("compaction must be a mapping/object.");
  }
  const allowed = opts.scope === "agent" ? AGENT_KEYS : SHARED_KEYS;
  assertNoUnknownKeys(raw, allowed, "compaction");

  const out: AgentCompactionConfig = {};

  if (raw.mode !== undefined) {
    if (raw.mode !== "summarize" && raw.mode !== "discard") {
      throw new CompactionConfigError('compaction.mode must be "summarize" or "discard".');
    }
    out.mode = raw.mode;
  }

  if (raw.max_context_length !== undefined) {
    if (raw.max_context_length === "auto") {
      out.max_context_length = "auto";
    } else if (
      typeof raw.max_context_length === "number" &&
      Number.isInteger(raw.max_context_length) &&
      (raw.max_context_length >= 1 || raw.max_context_length === -1)
    ) {
      out.max_context_length = raw.max_context_length;
    } else {
      throw new CompactionConfigError(
        'compaction.max_context_length must be "auto", a positive integer, or -1.',
      );
    }
  }

  if (raw.post_turn_ratio !== undefined) {
    if (
      typeof raw.post_turn_ratio !== "number" ||
      !Number.isFinite(raw.post_turn_ratio) ||
      raw.post_turn_ratio < 0.5 ||
      raw.post_turn_ratio >= 1.0
    ) {
      throw new CompactionConfigError(
        "compaction.post_turn_ratio must be a finite number in [0.5, 1.0).",
      );
    }
    out.post_turn_ratio = raw.post_turn_ratio;
  }

  if (raw.max_session_turns !== undefined) {
    if (
      typeof raw.max_session_turns !== "number" ||
      !Number.isInteger(raw.max_session_turns) ||
      (raw.max_session_turns < 1 && raw.max_session_turns !== -1)
    ) {
      throw new CompactionConfigError(
        "compaction.max_session_turns must be a positive integer or -1.",
      );
    }
    out.max_session_turns = raw.max_session_turns;
  }

  if (raw.max_consecutive_failures !== undefined) {
    if (
      typeof raw.max_consecutive_failures !== "number" ||
      !Number.isInteger(raw.max_consecutive_failures) ||
      raw.max_consecutive_failures < 1
    ) {
      throw new CompactionConfigError(
        "compaction.max_consecutive_failures must be an integer >= 1.",
      );
    }
    out.max_consecutive_failures = raw.max_consecutive_failures;
  }

  if (raw.prune_tool_outputs !== undefined) {
    if (typeof raw.prune_tool_outputs === "boolean") {
      out.prune_tool_outputs = raw.prune_tool_outputs;
    } else if (isPlainObject(raw.prune_tool_outputs)) {
      assertNoUnknownKeys(raw.prune_tool_outputs, PRUNE_KEYS, "compaction.prune_tool_outputs");
      const p: PruneToolOutputsObjectConfig = {};
      if (raw.prune_tool_outputs.enabled !== undefined) {
        if (typeof raw.prune_tool_outputs.enabled !== "boolean") {
          throw new CompactionConfigError(
            "compaction.prune_tool_outputs.enabled must be a boolean.",
          );
        }
        p.enabled = raw.prune_tool_outputs.enabled;
      }
      if (raw.prune_tool_outputs.protect_recent_tokens !== undefined) {
        const v = raw.prune_tool_outputs.protect_recent_tokens;
        if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
          throw new CompactionConfigError(
            "compaction.prune_tool_outputs.protect_recent_tokens must be an integer >= 0.",
          );
        }
        p.protect_recent_tokens = v;
      }
      if (raw.prune_tool_outputs.strip_old_images !== undefined) {
        if (typeof raw.prune_tool_outputs.strip_old_images !== "boolean") {
          throw new CompactionConfigError(
            "compaction.prune_tool_outputs.strip_old_images must be a boolean.",
          );
        }
        p.strip_old_images = raw.prune_tool_outputs.strip_old_images;
      }
      if (Object.keys(p).length > 0) out.prune_tool_outputs = p;
    } else {
      throw new CompactionConfigError(
        "compaction.prune_tool_outputs must be a boolean or an object.",
      );
    }
  }

  if (raw.retain_tokens !== undefined) {
    if (
      typeof raw.retain_tokens !== "number" ||
      !Number.isInteger(raw.retain_tokens) ||
      raw.retain_tokens < 0
    ) {
      throw new CompactionConfigError("compaction.retain_tokens must be an integer >= 0.");
    }
    out.retain_tokens = raw.retain_tokens;
  }

  if (raw.summarize_model !== undefined) {
    if (!isPlainObject(raw.summarize_model)) {
      throw new CompactionConfigError(
        "compaction.summarize_model must be a { provider, model_id } object.",
      );
    }
    assertNoUnknownKeys(raw.summarize_model, MODEL_REF_KEYS, "compaction.summarize_model");
    const provider = raw.summarize_model.provider;
    const modelId = raw.summarize_model.model_id;
    if (
      typeof provider !== "string" ||
      provider.trim() === "" ||
      typeof modelId !== "string" ||
      modelId.trim() === ""
    ) {
      throw new CompactionConfigError(
        "compaction.summarize_model requires both non-empty string provider and model_id.",
      );
    }
    out.summarize_model = { provider: provider.trim(), model_id: modelId.trim() };
  }

  if (raw.restore_state !== undefined) {
    if (typeof raw.restore_state === "boolean") {
      out.restore_state = raw.restore_state;
    } else if (isPlainObject(raw.restore_state)) {
      assertNoUnknownKeys(raw.restore_state, RESTORE_KEYS, "compaction.restore_state");
      const r: RestoreStateObjectConfig = {};
      for (const k of ["recent_files", "scratchpad_plan", "background_tasks"] as const) {
        if (raw.restore_state[k] !== undefined) {
          if (typeof raw.restore_state[k] !== "boolean") {
            throw new CompactionConfigError(`compaction.restore_state.${k} must be a boolean.`);
          }
          r[k] = raw.restore_state[k] as boolean;
        }
      }
      if (Object.keys(r).length > 0) out.restore_state = r;
    } else {
      throw new CompactionConfigError("compaction.restore_state must be a boolean or an object.");
    }
  }

  if (opts.scope === "agent") {
    if (raw.prompt !== undefined) {
      if (typeof raw.prompt !== "string") {
        throw new CompactionConfigError("compaction.prompt must be a string.");
      }
      out.prompt = raw.prompt;
    }
    if (raw.max_rounds !== undefined) {
      if (
        typeof raw.max_rounds !== "number" ||
        !Number.isInteger(raw.max_rounds) ||
        raw.max_rounds < 0
      ) {
        throw new CompactionConfigError("compaction.max_rounds must be an integer >= 0.");
      }
      out.max_rounds = raw.max_rounds;
    }
    if (raw.reminder !== undefined) {
      if (typeof raw.reminder !== "string") {
        throw new CompactionConfigError("compaction.reminder must be a string.");
      }
      out.reminder = raw.reminder;
    }
    if (raw.handoff_note !== undefined) {
      if (typeof raw.handoff_note !== "string") {
        throw new CompactionConfigError("compaction.handoff_note must be a string.");
      }
      out.handoff_note = raw.handoff_note;
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Lenient read-time parser (runtime loaders, `show`, `--dry-run`)
// ---------------------------------------------------------------------------

export interface LenientParseResult {
  layer: AgentCompactionConfig;
  warnings: string[];
}

/**
 * Leniently parses a compaction block from disk (Project `.project_config.toml` or Agent
 * `system_config.yaml`). Never throws on unknown/deprecated keys or invalid field values:
 * unknown keys are ignored with a surfaced warning, legacy `<= 0` integers for
 * `max_context_length` and `max_session_turns` are preserved as disabled (`-1`), and invalid
 * scalar types or out-of-range values are safely dropped with a warning.
 */
export function parseCompactionPolicyLenient(
  raw: unknown,
  opts: { scope: "project" | "agent" },
): LenientParseResult {
  const warnings: string[] = [];
  const label = opts.scope === "project" ? "[compaction]" : "agent compaction";
  if (raw === undefined || raw === null) {
    return { layer: {}, warnings };
  }
  if (!isPlainObject(raw)) {
    warnings.push(`${label}: ignored non-object value.`);
    return { layer: {}, warnings };
  }

  const allowed = opts.scope === "agent" ? AGENT_KEYS : SHARED_KEYS;
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) {
      warnings.push(`${label}: ignored unknown key "${key}".`);
    }
  }

  const layer: AgentCompactionConfig = {};

  if (raw.mode !== undefined) {
    if (raw.mode === "summarize" || raw.mode === "discard") {
      layer.mode = raw.mode;
    } else {
      warnings.push(`${label}.mode: ignored invalid value (expected "summarize" or "discard").`);
    }
  }

  if (raw.max_context_length !== undefined) {
    if (raw.max_context_length === "auto") {
      layer.max_context_length = "auto";
    } else if (
      typeof raw.max_context_length === "number" &&
      Number.isFinite(raw.max_context_length) &&
      Number.isInteger(raw.max_context_length)
    ) {
      // Preserve any legacy on-disk integer <= 0 as disabled (-1).
      layer.max_context_length = raw.max_context_length <= 0 ? -1 : raw.max_context_length;
    } else {
      warnings.push(
        `${label}.max_context_length: ignored invalid value (expected integer or "auto").`,
      );
    }
  }

  if (raw.post_turn_ratio !== undefined) {
    if (
      typeof raw.post_turn_ratio === "number" &&
      Number.isFinite(raw.post_turn_ratio) &&
      raw.post_turn_ratio >= 0.5 &&
      raw.post_turn_ratio < 1.0
    ) {
      layer.post_turn_ratio = raw.post_turn_ratio;
    } else {
      warnings.push(
        `${label}.post_turn_ratio: ignored out-of-range or invalid value (expected finite number in [0.5, 1.0)).`,
      );
    }
  }

  if (raw.max_session_turns !== undefined) {
    if (
      typeof raw.max_session_turns === "number" &&
      Number.isFinite(raw.max_session_turns) &&
      Number.isInteger(raw.max_session_turns)
    ) {
      layer.max_session_turns = raw.max_session_turns <= 0 ? -1 : raw.max_session_turns;
    } else {
      warnings.push(`${label}.max_session_turns: ignored invalid value (expected integer).`);
    }
  }

  if (raw.max_consecutive_failures !== undefined) {
    if (
      typeof raw.max_consecutive_failures === "number" &&
      Number.isInteger(raw.max_consecutive_failures) &&
      raw.max_consecutive_failures >= 1
    ) {
      layer.max_consecutive_failures = raw.max_consecutive_failures;
    } else {
      warnings.push(
        `${label}.max_consecutive_failures: ignored invalid value (expected integer >= 1).`,
      );
    }
  }

  if (raw.prune_tool_outputs !== undefined) {
    if (typeof raw.prune_tool_outputs === "boolean") {
      layer.prune_tool_outputs = raw.prune_tool_outputs;
    } else if (isPlainObject(raw.prune_tool_outputs)) {
      for (const k of Object.keys(raw.prune_tool_outputs)) {
        if (!PRUNE_KEYS.has(k)) {
          warnings.push(`${label}.prune_tool_outputs: ignored unknown key "${k}".`);
        }
      }
      const p: PruneToolOutputsObjectConfig = {};
      if (raw.prune_tool_outputs.enabled !== undefined) {
        if (typeof raw.prune_tool_outputs.enabled === "boolean") {
          p.enabled = raw.prune_tool_outputs.enabled;
        } else {
          warnings.push(`${label}.prune_tool_outputs.enabled: ignored non-boolean value.`);
        }
      }
      if (raw.prune_tool_outputs.protect_recent_tokens !== undefined) {
        const v = raw.prune_tool_outputs.protect_recent_tokens;
        if (typeof v === "number" && Number.isInteger(v) && v >= 0) {
          p.protect_recent_tokens = v;
        } else {
          warnings.push(
            `${label}.prune_tool_outputs.protect_recent_tokens: ignored invalid value (expected integer >= 0).`,
          );
        }
      }
      if (raw.prune_tool_outputs.strip_old_images !== undefined) {
        if (typeof raw.prune_tool_outputs.strip_old_images === "boolean") {
          p.strip_old_images = raw.prune_tool_outputs.strip_old_images;
        } else {
          warnings.push(`${label}.prune_tool_outputs.strip_old_images: ignored non-boolean value.`);
        }
      }
      if (Object.keys(p).length > 0) layer.prune_tool_outputs = p;
    } else {
      warnings.push(
        `${label}.prune_tool_outputs: ignored invalid value (expected boolean or object).`,
      );
    }
  }

  if (raw.retain_tokens !== undefined) {
    if (
      typeof raw.retain_tokens === "number" &&
      Number.isInteger(raw.retain_tokens) &&
      raw.retain_tokens >= 0
    ) {
      layer.retain_tokens = raw.retain_tokens;
    } else {
      warnings.push(`${label}.retain_tokens: ignored invalid value (expected integer >= 0).`);
    }
  }

  if (raw.summarize_model !== undefined) {
    if (isPlainObject(raw.summarize_model)) {
      for (const k of Object.keys(raw.summarize_model)) {
        if (!MODEL_REF_KEYS.has(k)) {
          warnings.push(`${label}.summarize_model: ignored unknown key "${k}".`);
        }
      }
      const provider = raw.summarize_model.provider;
      const modelId = raw.summarize_model.model_id;
      if (
        typeof provider === "string" &&
        provider.trim() !== "" &&
        typeof modelId === "string" &&
        modelId.trim() !== ""
      ) {
        layer.summarize_model = { provider: provider.trim(), model_id: modelId.trim() };
      } else {
        warnings.push(
          `${label}.summarize_model: ignored incomplete pair (requires non-empty provider and model_id).`,
        );
      }
    } else {
      warnings.push(`${label}.summarize_model: ignored non-object value.`);
    }
  }

  if (raw.restore_state !== undefined) {
    if (typeof raw.restore_state === "boolean") {
      layer.restore_state = raw.restore_state;
    } else if (isPlainObject(raw.restore_state)) {
      for (const k of Object.keys(raw.restore_state)) {
        if (!RESTORE_KEYS.has(k)) {
          warnings.push(`${label}.restore_state: ignored unknown key "${k}".`);
        }
      }
      const r: RestoreStateObjectConfig = {};
      for (const k of ["recent_files", "scratchpad_plan", "background_tasks"] as const) {
        if (raw.restore_state[k] !== undefined) {
          if (typeof raw.restore_state[k] === "boolean") {
            r[k] = raw.restore_state[k] as boolean;
          } else {
            warnings.push(`${label}.restore_state.${k}: ignored non-boolean value.`);
          }
        }
      }
      if (Object.keys(r).length > 0) layer.restore_state = r;
    } else {
      warnings.push(`${label}.restore_state: ignored invalid value.`);
    }
  }

  if (opts.scope === "agent") {
    if (raw.prompt !== undefined) {
      if (typeof raw.prompt === "string") layer.prompt = raw.prompt;
      else warnings.push(`${label}.prompt: ignored non-string value.`);
    }
    if (raw.max_rounds !== undefined) {
      if (
        typeof raw.max_rounds === "number" &&
        Number.isInteger(raw.max_rounds) &&
        raw.max_rounds >= 0
      ) {
        layer.max_rounds = raw.max_rounds;
      } else {
        warnings.push(`${label}.max_rounds: ignored invalid value (expected integer >= 0).`);
      }
    }
    if (raw.reminder !== undefined) {
      if (typeof raw.reminder === "string") layer.reminder = raw.reminder;
      else warnings.push(`${label}.reminder: ignored non-string value.`);
    }
    if (raw.handoff_note !== undefined) {
      if (typeof raw.handoff_note === "string") layer.handoff_note = raw.handoff_note;
      else warnings.push(`${label}.handoff_note: ignored non-string value.`);
    }
  }

  return { layer, warnings };
}

// ---------------------------------------------------------------------------
// Boolean shorthand normalization & two-layer resolution
// ---------------------------------------------------------------------------

function normalizePruneLayer(
  value: PruneToolOutputsConfig | undefined,
): PruneToolOutputsObjectConfig {
  if (value === undefined) return {};
  if (typeof value === "boolean") return { enabled: value };
  return value;
}

function normalizeRestoreLayer(value: RestoreStateConfig | undefined): RestoreStateObjectConfig {
  if (value === undefined) return {};
  if (typeof value === "boolean") {
    return { recent_files: value, scratchpad_plan: value, background_tasks: value };
  }
  return value;
}

function pickField<T>(
  agentVal: T | undefined,
  projectVal: T | undefined,
  defaultVal: T,
): { value: T; provenance: CompactionProvenance } {
  if (agentVal !== undefined) return { value: agentVal, provenance: "agent" };
  if (projectVal !== undefined) return { value: projectVal, provenance: "project" };
  return { value: defaultVal, provenance: "default" };
}

function substituteScratchpad(text: string, scratchpadDir?: string): string {
  if (!scratchpadDir) return text;
  return text.split(COMPACTION_SCRATCHPAD_PLACEHOLDER).join(scratchpadDir);
}

export interface ResolveCompactionPolicyOptions {
  /** Raw or parsed Project `[compaction]` table (`.project_config.toml`). */
  project?: unknown;
  /** Raw or parsed Agent `compaction` mapping (`agent_state/system_config.yaml`). */
  agent?: unknown;
  /** Active model entry's `context_window` (optional). */
  contextWindow?: unknown;
  /** Optional Session scratchpad path for substituting `{{SCRATCHPAD_DIR}}` in prompt templates. */
  scratchpadDir?: string;
}

/**
 * Resolves the effective two-layer compaction policy (`Agent > Project > Built-in defaults`)
 * per field and sub-field, computing provenance, model-aware thresholds, warnings, and digest.
 */
export function resolveCompactionPolicy(
  opts: ResolveCompactionPolicyOptions = {},
): ResolvedCompactionPolicy {
  const projParsed = parseCompactionPolicyLenient(opts.project, { scope: "project" });
  const agentParsed = parseCompactionPolicyLenient(opts.agent, { scope: "agent" });
  const p = projParsed.layer;
  const a = agentParsed.layer;
  const warnings = [...projParsed.warnings, ...agentParsed.warnings];

  const modePick = pickField(a.mode, p.mode, DEFAULT_COMPACTION_MODE);
  const maxCtxPick = pickField<CompactionMaxContextLength>(
    a.max_context_length,
    p.max_context_length,
    "auto",
  );
  const postTurnPick = pickField<number | undefined>(
    a.post_turn_ratio,
    p.post_turn_ratio,
    undefined,
  );
  const maxTurnsPick = pickField(
    a.max_session_turns,
    p.max_session_turns,
    DEFAULT_COMPACTION_MAX_SESSION_TURNS,
  );
  const maxFailPick = pickField(
    a.max_consecutive_failures,
    p.max_consecutive_failures,
    DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES,
  );

  const projPrune = normalizePruneLayer(p.prune_tool_outputs);
  const agentPrune = normalizePruneLayer(a.prune_tool_outputs);
  const pruneEnabledPick = pickField(
    agentPrune.enabled,
    projPrune.enabled,
    DEFAULT_PRUNE_TOOL_OUTPUTS_ENABLED,
  );
  const pruneProtectPick = pickField(
    agentPrune.protect_recent_tokens,
    projPrune.protect_recent_tokens,
    DEFAULT_PRUNE_PROTECT_RECENT_TOKENS,
  );
  const pruneStripPick = pickField(
    agentPrune.strip_old_images,
    projPrune.strip_old_images,
    DEFAULT_PRUNE_STRIP_OLD_IMAGES,
  );

  const retainPick = pickField(a.retain_tokens, p.retain_tokens, DEFAULT_RETAIN_TOKENS);
  const summarizeModelPick = pickField<ModelRef | undefined>(
    a.summarize_model,
    p.summarize_model,
    undefined,
  );

  const projRestore = normalizeRestoreLayer(p.restore_state);
  const agentRestore = normalizeRestoreLayer(a.restore_state);
  const restoreFilesPick = pickField(
    agentRestore.recent_files,
    projRestore.recent_files,
    DEFAULT_RESTORE_RECENT_FILES,
  );
  const restorePlanPick = pickField(
    agentRestore.scratchpad_plan,
    projRestore.scratchpad_plan,
    DEFAULT_RESTORE_SCRATCHPAD_PLAN,
  );
  const restoreTasksPick = pickField(
    agentRestore.background_tasks,
    projRestore.background_tasks,
    DEFAULT_RESTORE_BACKGROUND_TASKS,
  );

  const promptPick = pickField(a.prompt, undefined, DEFAULT_COMPACTION_PROMPT);
  const maxRoundsPick = pickField(a.max_rounds, undefined, DEFAULT_COMPACTION_MAX_ROUNDS);
  const reminderPick = pickField(a.reminder, undefined, DEFAULT_COMPACTION_REMINDER);
  const handoffPick = pickField(a.handoff_note, undefined, DEFAULT_COMPACTION_HANDOFF_NOTE);

  const threshold = resolveCompactionThreshold(maxCtxPick.value, opts.contextWindow);

  // The engine's form of the same number: `-1` when disabled.
  const maxContextLength = threshold.threshold ?? -1;

  const postTurnThreshold =
    postTurnPick.value !== undefined && threshold.threshold !== null
      ? Math.max(1, Math.floor(threshold.threshold * postTurnPick.value))
      : undefined;

  const prompt = substituteScratchpad(promptPick.value, opts.scratchpadDir);
  const reminder = substituteScratchpad(reminderPick.value, opts.scratchpadDir);
  const handoffNote = substituteScratchpad(handoffPick.value, opts.scratchpadDir);

  const digestMaterial = {
    mode: modePick.value,
    maxContextLengthSetting: maxCtxPick.value,
    threshold: maxContextLength,
    postTurnRatio: postTurnPick.value ?? null,
    maxSessionTurns: maxTurnsPick.value,
    maxConsecutiveFailures: maxFailPick.value,
    pruneToolOutputs: {
      enabled: pruneEnabledPick.value,
      protectRecentTokens: pruneProtectPick.value,
      stripOldImages: pruneStripPick.value,
    },
    retainTokens: retainPick.value,
    summarizeModel: summarizeModelPick.value ?? null,
    restoreState: {
      recentFiles: restoreFilesPick.value,
      scratchpadPlan: restorePlanPick.value,
      backgroundTasks: restoreTasksPick.value,
    },
    prompt,
    maxRounds: maxRoundsPick.value,
    reminder,
    handoffNote,
  };
  const configDigest = createHash("sha256")
    .update(JSON.stringify(digestMaterial), "utf8")
    .digest("hex");

  return {
    mode: modePick.value,
    maxContextLengthSetting: maxCtxPick.value,
    threshold,
    maxContextLength,
    ...(postTurnPick.value !== undefined ? { postTurnRatio: postTurnPick.value } : {}),
    ...(postTurnThreshold !== undefined ? { postTurnThreshold } : {}),
    maxSessionTurns: maxTurnsPick.value,
    maxConsecutiveFailures: maxFailPick.value,
    pruneToolOutputs: {
      enabled: pruneEnabledPick.value,
      protectRecentTokens: pruneProtectPick.value,
      stripOldImages: pruneStripPick.value,
    },
    retainTokens: retainPick.value,
    ...(summarizeModelPick.value !== undefined ? { summarizeModel: summarizeModelPick.value } : {}),
    restoreState: {
      recentFiles: restoreFilesPick.value,
      scratchpadPlan: restorePlanPick.value,
      backgroundTasks: restoreTasksPick.value,
    },
    prompt,
    maxRounds: maxRoundsPick.value,
    reminder,
    handoffNote,
    provenance: {
      mode: modePick.provenance,
      max_context_length: maxCtxPick.provenance,
      post_turn_ratio: postTurnPick.provenance,
      max_session_turns: maxTurnsPick.provenance,
      max_consecutive_failures: maxFailPick.provenance,
      prune_tool_outputs: {
        enabled: pruneEnabledPick.provenance,
        protect_recent_tokens: pruneProtectPick.provenance,
        strip_old_images: pruneStripPick.provenance,
      },
      retain_tokens: retainPick.provenance,
      summarize_model: summarizeModelPick.provenance,
      restore_state: {
        recent_files: restoreFilesPick.provenance,
        scratchpad_plan: restorePlanPick.provenance,
        background_tasks: restoreTasksPick.provenance,
      },
      prompt: promptPick.provenance,
      max_rounds: maxRoundsPick.provenance,
      reminder: reminderPick.provenance,
      handoff_note: handoffPick.provenance,
    },
    warnings,
    configDigest,
  };
}

// ---------------------------------------------------------------------------
// Patch helper for `penguin config compaction set` & HTTP PUT endpoints
// ---------------------------------------------------------------------------

export interface CompactionPolicyPatch {
  mode?: CompactionMode | null;
  max_context_length?: CompactionMaxContextLength | null;
  post_turn_ratio?: number | null;
  max_session_turns?: number | null;
  max_consecutive_failures?: number | null;
  prune_tool_outputs?:
    | boolean
    | {
        enabled?: boolean | null;
        protect_recent_tokens?: number | null;
        strip_old_images?: boolean | null;
      }
    | null;
  retain_tokens?: number | null;
  summarize_model?: ModelRef | null;
  restore_state?:
    | boolean
    | {
        recent_files?: boolean | null;
        scratchpad_plan?: boolean | null;
        background_tasks?: boolean | null;
      }
    | null;
  prompt?: string | null;
  max_rounds?: number | null;
  reminder?: string | null;
  handoff_note?: string | null;
}

/**
 * Merges a partial patch (with `null` deleting individual fields or sub-fields) onto an existing
 * compaction layer and validates the resulting layer strictly.
 */
export function applyCompactionPolicyPatch(
  existing: unknown,
  patch: CompactionPolicyPatch,
  opts: ValidateCompactionWriteOptions,
): AgentCompactionConfig {
  if (!isPlainObject(patch)) {
    throw new CompactionConfigError("compaction patch must be a mapping/object.");
  }
  const allowed = opts.scope === "agent" ? AGENT_KEYS : SHARED_KEYS;
  assertNoUnknownKeys(patch, allowed, "compaction");

  const base = parseCompactionPolicyLenient(existing, { scope: opts.scope }).layer;
  const next: Record<string, unknown> = { ...base };

  const setOrDelete = (key: string, value: unknown): void => {
    if (value === undefined) return;
    if (value === null) delete next[key];
    else next[key] = value;
  };

  setOrDelete("mode", patch.mode);
  setOrDelete("max_context_length", patch.max_context_length);
  setOrDelete("post_turn_ratio", patch.post_turn_ratio);
  setOrDelete("max_session_turns", patch.max_session_turns);
  setOrDelete("max_consecutive_failures", patch.max_consecutive_failures);
  setOrDelete("retain_tokens", patch.retain_tokens);
  setOrDelete("summarize_model", patch.summarize_model);

  if (patch.prune_tool_outputs !== undefined) {
    if (patch.prune_tool_outputs === null) {
      delete next.prune_tool_outputs;
    } else if (typeof patch.prune_tool_outputs === "boolean") {
      next.prune_tool_outputs = patch.prune_tool_outputs;
    } else if (isPlainObject(patch.prune_tool_outputs)) {
      assertNoUnknownKeys(patch.prune_tool_outputs, PRUNE_KEYS, "compaction.prune_tool_outputs");
      const merged: Record<string, unknown> = { ...normalizePruneLayer(base.prune_tool_outputs) };
      for (const [k, v] of Object.entries(patch.prune_tool_outputs)) {
        if (v === undefined) continue;
        if (v === null) delete merged[k];
        else merged[k] = v;
      }
      if (Object.keys(merged).length === 0) delete next.prune_tool_outputs;
      else next.prune_tool_outputs = merged;
    } else {
      next.prune_tool_outputs = patch.prune_tool_outputs;
    }
  }

  if (patch.restore_state !== undefined) {
    if (patch.restore_state === null) {
      delete next.restore_state;
    } else if (typeof patch.restore_state === "boolean") {
      next.restore_state = patch.restore_state;
    } else if (isPlainObject(patch.restore_state)) {
      assertNoUnknownKeys(patch.restore_state, RESTORE_KEYS, "compaction.restore_state");
      const merged: Record<string, unknown> = { ...normalizeRestoreLayer(base.restore_state) };
      for (const [k, v] of Object.entries(patch.restore_state)) {
        if (v === undefined) continue;
        if (v === null) delete merged[k];
        else merged[k] = v;
      }
      if (Object.keys(merged).length === 0) delete next.restore_state;
      else next.restore_state = merged;
    } else {
      next.restore_state = patch.restore_state;
    }
  }

  if (opts.scope === "agent") {
    setOrDelete("prompt", patch.prompt);
    setOrDelete("max_rounds", patch.max_rounds);
    setOrDelete("reminder", patch.reminder);
    setOrDelete("handoff_note", patch.handoff_note);
  } else {
    for (const extraKey of AGENT_EXTRA_KEYS) {
      if ((patch as Record<string, unknown>)[extraKey] !== undefined) {
        throw new CompactionConfigError(
          `compaction.${extraKey} is only supported on Agent-level compaction overrides.`,
        );
      }
    }
  }

  return validateCompactionPolicyWrite(next, opts);
}

/**
 * Formats a YAML or TOML syntax error safely without interpolating parser source excerpts
 * that may contain API keys or MCP credentials. Emits only the filename, a fixed syntax-error
 * message, and numeric line/column coordinates when available.
 */
export function formatSafeConfigSyntaxWarning(filename: string, err: unknown): string {
  const rec = err as {
    linePos?: { line?: unknown; col?: unknown }[];
    line?: unknown;
    col?: unknown;
    column?: unknown;
  };
  let line: number | undefined;
  let col: number | undefined;
  if (Array.isArray(rec?.linePos) && rec.linePos.length > 0) {
    const first = rec.linePos[0];
    if (typeof first?.line === "number" && Number.isFinite(first.line)) line = first.line;
    if (typeof first?.col === "number" && Number.isFinite(first.col)) col = first.col;
  } else {
    if (typeof rec?.line === "number" && Number.isFinite(rec.line)) line = rec.line;
    if (typeof rec?.col === "number" && Number.isFinite(rec.col)) col = rec.col;
    else if (typeof rec?.column === "number" && Number.isFinite(rec.column)) col = rec.column;
  }
  const loc =
    line !== undefined
      ? col !== undefined
        ? ` at line ${line}, column ${col}`
        : ` at line ${line}`
      : "";
  return `Failed to parse ${filename}: syntax error${loc}.`;
}

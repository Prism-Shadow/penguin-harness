/**
 * Compaction pipeline configuration schema, static validator, and compiler.
 *
 * Compiles both flat `compaction` configs and ordered `steps` pipelines into one normalized
 * `CompiledCompactionPipeline`, enforcing stage ordering, numeric bounds, and mutual-exclusion
 * invariants before a config is saved or live-reloaded.
 */
import { createHash } from "node:crypto";
import type { CompactionMode } from "@prismshadow/amsp/records";
import { DEFAULT_MAX_CONTEXT_LENGTH, effectiveMaxContextLength } from "../llm/context-limits.js";
import {
  COMPACTION_SCRATCHPAD_PLACEHOLDER,
  DEFAULT_COMPACTION_HANDOFF_NOTE,
  DEFAULT_COMPACTION_MAX_ROUNDS,
  DEFAULT_COMPACTION_PROMPT,
  DEFAULT_COMPACTION_REMINDER,
} from "./default-config.js";
import type { CompactionConfig } from "./default-config.js";

export { DEFAULT_COMPACTION_HANDOFF_NOTE } from "./default-config.js";
export const DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES = 3;
export const DEFAULT_MASK_MIN_OUTPUT_TOKENS = 200;
export const DEFAULT_RESTORE_RECENT_FILES_MAX_FILES = 5;
export const DEFAULT_RESTORE_RECENT_FILES_MAX_TOKENS_PER_FILE = 5000;
export const DEFAULT_RESTORE_RECENT_FILES_MAX_TOTAL_TOKENS = 25000;
export const DEFAULT_RESTORE_SCRATCHPAD_MAX_PLAN_TOKENS = 4000;
export const DEFAULT_RESTORE_SCRATCHPAD_MAX_FILES = 20;

/**
 * Default continuity prose for intentional zero-LLM compactions (when `summarize` is omitted or
 * skipped on an empty automatic evicted prefix): carries no error wording so neither the model nor
 * the user sees a false failure notice.
 */
export const DEFAULT_ZERO_LLM_HANDOFF_NOTE = `Earlier turns were compacted by the configured zero-LLM pipeline. Turns not retained directly in your active window remain available in the Trace file below.

The user's messages, oldest first:
{{USER_MESSAGES}}

The last completed turn:
{{LAST_TURN}}

Trace file (JSONL, one record per line): {{TRACE_PATH}}
Hand-off files written earlier, if any, are under ${COMPACTION_SCRATCHPAD_PLACEHOLDER}/handoff/.

Continue the task from the current state. Consent does not carry over: anything that requires user approval must be requested again.`;

// ---------------------------------------------------------------------------
// Raw YAML / config types
// ---------------------------------------------------------------------------

export interface MaskObservationsConfig {
  keep_recent_calls?: number;
  keep_recent_tokens?: number;
  min_output_tokens?: number;
  dedupe_file_reads?: boolean;
  strip_images?: boolean;
}

export interface PreTurnMaskObservationsConfig extends MaskObservationsConfig {
  idle_minutes: number;
  min_savings_tokens: number;
}

export interface PreTurnCompactionConfig {
  mask_observations: PreTurnMaskObservationsConfig;
}

export interface KeepTailConfig {
  turns?: number;
  max_tokens?: number;
}

export interface SummarizeModelRefConfig {
  provider: string;
  model_id: string;
}

export interface SummarizeStepConfig {
  model?: SummarizeModelRefConfig;
  prompt?: string;
  max_rounds?: number;
  reminder?: string;
  strip_analysis?: boolean;
  overflow_trim_head?: boolean;
}

export interface RestoreStateRecentFilesConfig {
  max_files?: number;
  max_tokens_per_file?: number;
  max_total_tokens?: number;
}

export interface RestoreStateScratchpadFilesConfig {
  max_plan_tokens?: number;
  max_files?: number;
}

export interface RestoreStateConfig {
  recent_user_messages_tokens?: number;
  recent_files?: boolean | RestoreStateRecentFilesConfig;
  scratchpad_files?: boolean | RestoreStateScratchpadFilesConfig;
  running_background_tasks?: boolean;
}

export interface HandoffFallbackConfig {
  mode: "handoff_note" | "discard";
  template?: string;
}

export type CompactionStepEntry =
  | { mask_observations: MaskObservationsConfig }
  | { keep_tail: KeepTailConfig }
  | { summarize: SummarizeStepConfig }
  | { restore_state: RestoreStateConfig }
  | { handoff_fallback: HandoffFallbackConfig };

export type CompactionStepKind =
  "mask_observations" | "keep_tail" | "summarize" | "restore_state" | "handoff_fallback";

// ---------------------------------------------------------------------------
// Compiled pipeline types
// ---------------------------------------------------------------------------

export interface CompiledMaskObservations {
  keepRecentCalls?: number;
  keepRecentTokens?: number;
  minOutputTokens: number;
  dedupeFileReads: boolean;
  stripImages: boolean;
}

export interface CompiledPreTurnMaskObservations extends CompiledMaskObservations {
  idleMinutes: number;
  minSavingsTokens: number;
}

export interface CompiledMaskObservationsStep extends CompiledMaskObservations {
  kind: "mask_observations";
}

export interface CompiledKeepTailStep {
  kind: "keep_tail";
  turns?: number;
  maxTokens?: number;
}

export interface CompiledSummarizeStep {
  kind: "summarize";
  model?: { provider: string; modelId: string };
  prompt: string;
  maxRounds: number;
  reminder: string;
  stripAnalysis: boolean;
  overflowTrimHead: boolean;
}

export interface CompiledRestoreRecentFiles {
  maxFiles: number;
  maxTokensPerFile: number;
  maxTotalTokens: number;
}

export interface CompiledRestoreScratchpadFiles {
  maxPlanTokens: number;
  maxFiles: number;
}

export interface CompiledRestoreStateStep {
  kind: "restore_state";
  recentUserMessagesTokens?: number;
  recentFiles?: CompiledRestoreRecentFiles;
  scratchpadFiles?: CompiledRestoreScratchpadFiles;
  runningBackgroundTasks: boolean;
}

export type CompiledHandoffFallbackStep =
  | { kind: "handoff_fallback"; mode: "discard" }
  | { kind: "handoff_fallback"; mode: "handoff_note"; template?: string };

export type CompiledCompactionStep =
  | CompiledMaskObservationsStep
  | CompiledKeepTailStep
  | CompiledSummarizeStep
  | CompiledRestoreStateStep
  | CompiledHandoffFallbackStep;

export interface CompiledCompactionPipeline {
  /** Effective context token threshold (>0 enabled, -1 disabled). */
  maxContextLength: number;
  /** Raw configured `max_context_length` before window clamping, if any. */
  configuredMaxContextLength?: number;
  /** Session cumulative request threshold (>0 enabled, <=0 disabled). */
  maxSessionTurns: number;
  /** Optional post-turn soft ratio in [0.50, 1.0]. */
  postTurnRatio?: number;
  /** Consecutive automatic failure ceiling before tripping the circuit breaker (default 3). */
  maxConsecutiveFailures: number;
  /** Optional cold-cache pre-turn observation masking config. */
  preTurnMaskObservations?: CompiledPreTurnMaskObservations;
  /** Closed-vocabulary AMSP compaction mode ("discard" for sole-step discard, else "summarize"). */
  mode: CompactionMode;
  /** Ordered compiled pipeline steps (always ending with a `handoff_fallback` step). */
  steps: readonly CompiledCompactionStep[];
  /** Legacy/effective flat accessors preserved for existing callers and prompt rendering. */
  prompt: string;
  maxRounds: number;
  reminder: string;
  handoffNote: string;
  /** Deterministic SHA-256 digest of the accepted compaction configuration. */
  configDigest: string;
}

// ---------------------------------------------------------------------------
// Static validation
// ---------------------------------------------------------------------------

export class CompactionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CompactionConfigError";
  }
}

export interface ValidateCompactionOptions {
  /**
   * Enforce strict save-time bounds on `max_context_length` and `max_session_turns` (`> 0` or
   * `-1`). Disk reload leaves legacy `<= 0` integers accepted as disabled.
   */
  strictSave?: boolean;
}

const TOP_LEVEL_KEYS = new Set([
  "max_context_length",
  "max_session_turns",
  "post_turn_ratio",
  "max_consecutive_failures",
  "mode",
  "prompt",
  "max_rounds",
  "reminder",
  "handoff_note",
  "pre_turn",
  "steps",
]);

const MASK_KEYS = new Set([
  "keep_recent_calls",
  "keep_recent_tokens",
  "min_output_tokens",
  "dedupe_file_reads",
  "strip_images",
]);

const PRE_TURN_MASK_KEYS = new Set([...MASK_KEYS, "idle_minutes", "min_savings_tokens"]);
const KEEP_TAIL_KEYS = new Set(["turns", "max_tokens"]);
const SUMMARIZE_KEYS = new Set([
  "model",
  "prompt",
  "max_rounds",
  "reminder",
  "strip_analysis",
  "overflow_trim_head",
]);
const SUMMARIZE_MODEL_KEYS = new Set(["provider", "model_id"]);
const RESTORE_STATE_KEYS = new Set([
  "recent_user_messages_tokens",
  "recent_files",
  "scratchpad_files",
  "running_background_tasks",
]);
const RECENT_FILES_KEYS = new Set(["max_files", "max_tokens_per_file", "max_total_tokens"]);
const SCRATCHPAD_FILES_KEYS = new Set(["max_plan_tokens", "max_files"]);
const HANDOFF_FALLBACK_KEYS = new Set(["mode", "template"]);

const STEP_STAGE: Record<CompactionStepKind, number> = {
  mask_observations: 1,
  keep_tail: 1,
  summarize: 2,
  restore_state: 3,
  handoff_fallback: 4,
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function unknownKeyOf(obj: Record<string, unknown>, allowed: ReadonlySet<string>): string | null {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) return key;
  }
  return null;
}

function isIntAtLeast(value: unknown, min: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min;
}

function validateMaskFields(
  obj: Record<string, unknown>,
  prefix: string,
  allowed: ReadonlySet<string>,
): string | null {
  const unknown = unknownKeyOf(obj, allowed);
  if (unknown !== null) return `${prefix} contains unknown key "${unknown}".`;
  if (obj.keep_recent_calls !== undefined && !isIntAtLeast(obj.keep_recent_calls, 0)) {
    return `${prefix}.keep_recent_calls must be an integer >= 0.`;
  }
  if (obj.keep_recent_tokens !== undefined && !isIntAtLeast(obj.keep_recent_tokens, 0)) {
    return `${prefix}.keep_recent_tokens must be an integer >= 0.`;
  }
  if (obj.min_output_tokens !== undefined && !isIntAtLeast(obj.min_output_tokens, 1)) {
    return `${prefix}.min_output_tokens must be an integer >= 1.`;
  }
  if (obj.dedupe_file_reads !== undefined && typeof obj.dedupe_file_reads !== "boolean") {
    return `${prefix}.dedupe_file_reads must be a boolean.`;
  }
  if (obj.strip_images !== undefined && typeof obj.strip_images !== "boolean") {
    return `${prefix}.strip_images must be a boolean.`;
  }
  return null;
}

/**
 * Validates a `compaction` config section, returning `null` when valid or a human-readable
 * validation failure reason when invalid.
 */
export function validateCompactionConfig(
  raw: unknown,
  options: ValidateCompactionOptions = {},
): string | null {
  if (raw === undefined) return null;
  if (!isPlainObject(raw)) return "compaction must be an object.";

  const unknownTop = unknownKeyOf(raw, TOP_LEVEL_KEYS);
  if (unknownTop !== null) {
    return `compaction contains unknown key "${unknownTop}".`;
  }

  if (raw.max_context_length !== undefined) {
    if (typeof raw.max_context_length !== "number" || !Number.isInteger(raw.max_context_length)) {
      return "compaction.max_context_length must be an integer.";
    }
    if (options.strictSave && raw.max_context_length <= 0 && raw.max_context_length !== -1) {
      return "compaction.max_context_length must be a positive integer or -1.";
    }
  }

  if (raw.max_session_turns !== undefined) {
    if (typeof raw.max_session_turns !== "number" || !Number.isInteger(raw.max_session_turns)) {
      return "compaction.max_session_turns must be an integer.";
    }
    if (options.strictSave && raw.max_session_turns <= 0 && raw.max_session_turns !== -1) {
      return "compaction.max_session_turns must be a positive integer or -1.";
    }
  }

  if (raw.post_turn_ratio !== undefined) {
    if (
      typeof raw.post_turn_ratio !== "number" ||
      !Number.isFinite(raw.post_turn_ratio) ||
      raw.post_turn_ratio < 0.5 ||
      raw.post_turn_ratio > 1.0
    ) {
      return "compaction.post_turn_ratio must be a finite number in [0.50, 1.0].";
    }
  }

  if (
    raw.max_consecutive_failures !== undefined &&
    !isIntAtLeast(raw.max_consecutive_failures, 1)
  ) {
    return "compaction.max_consecutive_failures must be an integer >= 1.";
  }

  if (raw.mode !== undefined && raw.mode !== "summarize" && raw.mode !== "discard") {
    return 'compaction.mode must be "summarize" or "discard".';
  }

  if (raw.prompt !== undefined && typeof raw.prompt !== "string") {
    return "compaction.prompt must be a string.";
  }
  if (raw.max_rounds !== undefined && !isIntAtLeast(raw.max_rounds, 0)) {
    return "compaction.max_rounds must be an integer >= 0.";
  }
  if (raw.reminder !== undefined && typeof raw.reminder !== "string") {
    return "compaction.reminder must be a string.";
  }
  if (raw.handoff_note !== undefined && typeof raw.handoff_note !== "string") {
    return "compaction.handoff_note must be a string.";
  }

  if (raw.pre_turn !== undefined) {
    if (!isPlainObject(raw.pre_turn)) {
      return "compaction.pre_turn must be an object.";
    }
    const keys = Object.keys(raw.pre_turn);
    if (keys.length !== 1 || keys[0] !== "mask_observations") {
      const bad = keys.find((k) => k !== "mask_observations");
      return bad !== undefined
        ? `compaction.pre_turn contains unsupported key "${bad}" (only mask_observations is permitted).`
        : "compaction.pre_turn must configure mask_observations.";
    }
    const mask = raw.pre_turn.mask_observations;
    if (!isPlainObject(mask)) {
      return "compaction.pre_turn.mask_observations must be an object.";
    }
    const maskErr = validateMaskFields(
      mask,
      "compaction.pre_turn.mask_observations",
      PRE_TURN_MASK_KEYS,
    );
    if (maskErr !== null) return maskErr;
    if (
      typeof mask.idle_minutes !== "number" ||
      !Number.isFinite(mask.idle_minutes) ||
      mask.idle_minutes < 5
    ) {
      return "compaction.pre_turn.mask_observations.idle_minutes must be a finite number >= 5.";
    }
    if (!isIntAtLeast(mask.min_savings_tokens, 1)) {
      return "compaction.pre_turn.mask_observations.min_savings_tokens must be an integer >= 1.";
    }
  }

  if (raw.steps !== undefined) {
    if (!Array.isArray(raw.steps) || raw.steps.length === 0) {
      return "compaction.steps must be a non-empty array.";
    }
    const seen = new Set<CompactionStepKind>();
    let prevStage = 0;
    let hasDiscardFallback = false;

    for (let i = 0; i < raw.steps.length; i++) {
      const entry = raw.steps[i];
      if (!isPlainObject(entry)) {
        return `compaction.steps[${i}] must be a single-key object.`;
      }
      const keys = Object.keys(entry);
      if (keys.length !== 1) {
        return `compaction.steps[${i}] must have exactly one step key.`;
      }
      const kind = keys[0]! as CompactionStepKind;
      if (!(kind in STEP_STAGE)) {
        return `compaction.steps[${i}] has unknown step "${kind}".`;
      }
      if (seen.has(kind)) {
        return `compaction.steps contains duplicate "${kind}" step.`;
      }
      const stage = STEP_STAGE[kind];
      if (stage < prevStage) {
        return `compaction.steps[${i}] ("${kind}") violates stage order.`;
      }
      seen.add(kind);
      prevStage = stage;

      const body = entry[kind];
      const label = `compaction.steps[${i}].${kind}`;
      if (!isPlainObject(body)) {
        return `${label} must be an object.`;
      }

      if (kind === "mask_observations") {
        const err = validateMaskFields(body, label, MASK_KEYS);
        if (err !== null) return err;
      } else if (kind === "keep_tail") {
        const unknown = unknownKeyOf(body, KEEP_TAIL_KEYS);
        if (unknown !== null) return `${label} contains unknown key "${unknown}".`;
        if (body.turns === undefined && body.max_tokens === undefined) {
          return `${label} requires at least one of turns or max_tokens.`;
        }
        if (body.turns !== undefined && !isIntAtLeast(body.turns, 1)) {
          return `${label}.turns must be an integer >= 1.`;
        }
        if (body.max_tokens !== undefined && !isIntAtLeast(body.max_tokens, 1)) {
          return `${label}.max_tokens must be an integer >= 1.`;
        }
      } else if (kind === "summarize") {
        const unknown = unknownKeyOf(body, SUMMARIZE_KEYS);
        if (unknown !== null) return `${label} contains unknown key "${unknown}".`;
        if (body.max_rounds !== undefined && !isIntAtLeast(body.max_rounds, 0)) {
          return `${label}.max_rounds must be an integer >= 0.`;
        }
        if (body.strip_analysis !== undefined && typeof body.strip_analysis !== "boolean") {
          return `${label}.strip_analysis must be a boolean.`;
        }
        if (body.overflow_trim_head !== undefined && typeof body.overflow_trim_head !== "boolean") {
          return `${label}.overflow_trim_head must be a boolean.`;
        }
        if (body.prompt !== undefined && typeof body.prompt !== "string") {
          return `${label}.prompt must be a string.`;
        }
        if (body.reminder !== undefined && typeof body.reminder !== "string") {
          return `${label}.reminder must be a string.`;
        }
        if (body.model !== undefined) {
          if (!isPlainObject(body.model)) {
            return `${label}.model must be an object with provider and model_id.`;
          }
          const unknownModel = unknownKeyOf(body.model, SUMMARIZE_MODEL_KEYS);
          if (unknownModel !== null) {
            return `${label}.model contains unknown key "${unknownModel}".`;
          }
          if (typeof body.model.provider !== "string" || body.model.provider.trim().length === 0) {
            return `${label}.model.provider must be a non-empty string.`;
          }
          if (typeof body.model.model_id !== "string" || body.model.model_id.trim().length === 0) {
            return `${label}.model.model_id must be a non-empty string.`;
          }
        }
      } else if (kind === "restore_state") {
        const unknown = unknownKeyOf(body, RESTORE_STATE_KEYS);
        if (unknown !== null) return `${label} contains unknown key "${unknown}".`;
        if (
          body.recent_user_messages_tokens !== undefined &&
          !isIntAtLeast(body.recent_user_messages_tokens, 1)
        ) {
          return `${label}.recent_user_messages_tokens must be an integer >= 1.`;
        }
        if (body.recent_files !== undefined && typeof body.recent_files !== "boolean") {
          if (!isPlainObject(body.recent_files)) {
            return `${label}.recent_files must be a boolean or an object.`;
          }
          const unknownRf = unknownKeyOf(body.recent_files, RECENT_FILES_KEYS);
          if (unknownRf !== null) {
            return `${label}.recent_files contains unknown key "${unknownRf}".`;
          }
          if (
            body.recent_files.max_files !== undefined &&
            !isIntAtLeast(body.recent_files.max_files, 1)
          ) {
            return `${label}.recent_files.max_files must be an integer >= 1.`;
          }
          if (
            body.recent_files.max_tokens_per_file !== undefined &&
            !isIntAtLeast(body.recent_files.max_tokens_per_file, 1)
          ) {
            return `${label}.recent_files.max_tokens_per_file must be an integer >= 1.`;
          }
          if (
            body.recent_files.max_total_tokens !== undefined &&
            !isIntAtLeast(body.recent_files.max_total_tokens, 1)
          ) {
            return `${label}.recent_files.max_total_tokens must be an integer >= 1.`;
          }
        }
        if (body.scratchpad_files !== undefined && typeof body.scratchpad_files !== "boolean") {
          if (!isPlainObject(body.scratchpad_files)) {
            return `${label}.scratchpad_files must be a boolean or an object.`;
          }
          const unknownSp = unknownKeyOf(body.scratchpad_files, SCRATCHPAD_FILES_KEYS);
          if (unknownSp !== null) {
            return `${label}.scratchpad_files contains unknown key "${unknownSp}".`;
          }
          if (
            body.scratchpad_files.max_plan_tokens !== undefined &&
            !isIntAtLeast(body.scratchpad_files.max_plan_tokens, 1)
          ) {
            return `${label}.scratchpad_files.max_plan_tokens must be an integer >= 1.`;
          }
          if (
            body.scratchpad_files.max_files !== undefined &&
            !isIntAtLeast(body.scratchpad_files.max_files, 1)
          ) {
            return `${label}.scratchpad_files.max_files must be an integer >= 1.`;
          }
        }
        if (
          body.running_background_tasks !== undefined &&
          typeof body.running_background_tasks !== "boolean"
        ) {
          return `${label}.running_background_tasks must be a boolean.`;
        }
      } else if (kind === "handoff_fallback") {
        const unknown = unknownKeyOf(body, HANDOFF_FALLBACK_KEYS);
        if (unknown !== null) return `${label} contains unknown key "${unknown}".`;
        if (body.mode !== "handoff_note" && body.mode !== "discard") {
          return `${label}.mode must be "handoff_note" or "discard".`;
        }
        if (body.template !== undefined && typeof body.template !== "string") {
          return `${label}.template must be a string.`;
        }
        if (body.mode === "discard") {
          if (body.template !== undefined) {
            return `${label}.template is not supported when mode is "discard".`;
          }
          hasDiscardFallback = true;
        }
      }
    }

    if (hasDiscardFallback && raw.steps.length > 1) {
      return 'handoff_fallback with mode "discard" must be the sole entry in compaction.steps.';
    }
    if (raw.mode === "discard" && !hasDiscardFallback) {
      return 'compaction.mode "discard" conflicts with non-discard compaction.steps.';
    }
    if (raw.mode === "summarize" && hasDiscardFallback) {
      return 'compaction.mode "summarize" conflicts with discard compaction.steps.';
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Digest & compilation
// ---------------------------------------------------------------------------

function canonicalizeValue(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalizeValue(v)).join(",")}]`;
  }
  if (isPlainObject(value)) {
    const entries = Object.keys(value)
      .sort()
      .filter((k) => value[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalizeValue(value[k])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function computeCompactionConfigDigest(raw: CompactionConfig | undefined): string {
  return createHash("sha256")
    .update(canonicalizeValue(raw ?? {}), "utf8")
    .digest("hex");
}

function compileMaskConfig(cfg: MaskObservationsConfig): CompiledMaskObservations {
  return {
    ...(cfg.keep_recent_calls !== undefined ? { keepRecentCalls: cfg.keep_recent_calls } : {}),
    ...(cfg.keep_recent_tokens !== undefined ? { keepRecentTokens: cfg.keep_recent_tokens } : {}),
    minOutputTokens: cfg.min_output_tokens ?? DEFAULT_MASK_MIN_OUTPUT_TOKENS,
    dedupeFileReads: cfg.dedupe_file_reads ?? false,
    stripImages: cfg.strip_images ?? false,
  };
}

function compileRestoreRecentFiles(
  cfg: boolean | RestoreStateRecentFilesConfig | undefined,
): CompiledRestoreRecentFiles | undefined {
  if (cfg === undefined || cfg === false) return undefined;
  const opts = cfg === true ? {} : cfg;
  return {
    maxFiles: opts.max_files ?? DEFAULT_RESTORE_RECENT_FILES_MAX_FILES,
    maxTokensPerFile: opts.max_tokens_per_file ?? DEFAULT_RESTORE_RECENT_FILES_MAX_TOKENS_PER_FILE,
    maxTotalTokens: opts.max_total_tokens ?? DEFAULT_RESTORE_RECENT_FILES_MAX_TOTAL_TOKENS,
  };
}

function compileRestoreScratchpadFiles(
  cfg: boolean | RestoreStateScratchpadFilesConfig | undefined,
): CompiledRestoreScratchpadFiles | undefined {
  if (cfg === undefined || cfg === false) return undefined;
  const opts = cfg === true ? {} : cfg;
  return {
    maxPlanTokens: opts.max_plan_tokens ?? DEFAULT_RESTORE_SCRATCHPAD_MAX_PLAN_TOKENS,
    maxFiles: opts.max_files ?? DEFAULT_RESTORE_SCRATCHPAD_MAX_FILES,
  };
}

export interface CompileCompactionOptions {
  /** Active model's context window (tokens), used to clamp `max_context_length`. */
  contextWindow?: number;
  /** Optional scratchpad-substituted prompt override. */
  renderScratchpad?: (text: string) => string;
}

/**
 * Validates and compiles a `CompactionConfig` into a normalized `CompiledCompactionPipeline`.
 * Throws {@link CompactionConfigError} when `raw` fails static validation.
 */
export function compileCompactionPipeline(
  raw: CompactionConfig | undefined,
  options: CompileCompactionOptions = {},
): CompiledCompactionPipeline {
  const err = validateCompactionConfig(raw);
  if (err !== null) throw new CompactionConfigError(err);

  const sub = options.renderScratchpad ?? ((s: string) => s);
  const maxContextLength = effectiveMaxContextLength(
    raw?.max_context_length ?? DEFAULT_MAX_CONTEXT_LENGTH,
    options.contextWindow,
  );
  const maxSessionTurns = raw?.max_session_turns ?? -1;
  const maxConsecutiveFailures =
    raw?.max_consecutive_failures ?? DEFAULT_COMPACTION_MAX_CONSECUTIVE_FAILURES;

  let preTurnMaskObservations: CompiledPreTurnMaskObservations | undefined;
  if (raw?.pre_turn?.mask_observations !== undefined) {
    const m = raw.pre_turn.mask_observations;
    preTurnMaskObservations = {
      ...compileMaskConfig(m),
      idleMinutes: m.idle_minutes,
      minSavingsTokens: m.min_savings_tokens,
    };
  }

  const steps: CompiledCompactionStep[] = [];
  if (raw?.steps === undefined) {
    if (raw?.mode === "discard") {
      steps.push({ kind: "handoff_fallback", mode: "discard" });
    } else {
      const prompt = sub(raw?.prompt !== undefined ? raw.prompt : DEFAULT_COMPACTION_PROMPT);
      const maxRounds =
        raw?.max_rounds !== undefined ? raw.max_rounds : DEFAULT_COMPACTION_MAX_ROUNDS;
      const reminder = sub(
        raw?.reminder !== undefined ? raw.reminder : DEFAULT_COMPACTION_REMINDER,
      );
      const handoffTemplate = sub(
        raw?.handoff_note !== undefined ? raw.handoff_note : DEFAULT_COMPACTION_HANDOFF_NOTE,
      );
      steps.push({
        kind: "summarize",
        prompt,
        maxRounds,
        reminder,
        stripAnalysis: false,
        overflowTrimHead: false,
      });
      steps.push({
        kind: "handoff_fallback",
        mode: "handoff_note",
        template: handoffTemplate,
      });
    }
  } else {
    let hasFallback = false;
    for (const entry of raw.steps) {
      if ("mask_observations" in entry) {
        steps.push({
          kind: "mask_observations",
          ...compileMaskConfig(entry.mask_observations),
        });
      } else if ("keep_tail" in entry) {
        const kt = entry.keep_tail;
        steps.push({
          kind: "keep_tail",
          ...(kt.turns !== undefined ? { turns: kt.turns } : {}),
          ...(kt.max_tokens !== undefined ? { maxTokens: kt.max_tokens } : {}),
        });
      } else if ("summarize" in entry) {
        const s = entry.summarize;
        const promptRaw =
          s.prompt !== undefined
            ? s.prompt
            : raw.prompt !== undefined
              ? raw.prompt
              : DEFAULT_COMPACTION_PROMPT;
        const reminderRaw =
          s.reminder !== undefined
            ? s.reminder
            : raw.reminder !== undefined
              ? raw.reminder
              : DEFAULT_COMPACTION_REMINDER;
        const maxRounds =
          s.max_rounds !== undefined
            ? s.max_rounds
            : s.model !== undefined
              ? 0
              : raw.max_rounds !== undefined
                ? raw.max_rounds
                : DEFAULT_COMPACTION_MAX_ROUNDS;
        steps.push({
          kind: "summarize",
          ...(s.model !== undefined
            ? { model: { provider: s.model.provider.trim(), modelId: s.model.model_id.trim() } }
            : {}),
          prompt: sub(promptRaw),
          maxRounds,
          reminder: sub(reminderRaw),
          stripAnalysis: s.strip_analysis ?? false,
          overflowTrimHead: s.overflow_trim_head ?? false,
        });
      } else if ("restore_state" in entry) {
        const rs = entry.restore_state;
        const recentFiles = compileRestoreRecentFiles(rs.recent_files);
        const scratchpadFiles = compileRestoreScratchpadFiles(rs.scratchpad_files);
        steps.push({
          kind: "restore_state",
          ...(rs.recent_user_messages_tokens !== undefined
            ? { recentUserMessagesTokens: rs.recent_user_messages_tokens }
            : {}),
          ...(recentFiles !== undefined ? { recentFiles } : {}),
          ...(scratchpadFiles !== undefined ? { scratchpadFiles } : {}),
          runningBackgroundTasks: rs.running_background_tasks ?? false,
        });
      } else if ("handoff_fallback" in entry) {
        hasFallback = true;
        const hf = entry.handoff_fallback;
        if (hf.mode === "discard") {
          steps.push({ kind: "handoff_fallback", mode: "discard" });
        } else {
          const tplRaw = hf.template !== undefined ? hf.template : raw.handoff_note;
          steps.push({
            kind: "handoff_fallback",
            mode: "handoff_note",
            ...(tplRaw !== undefined ? { template: sub(tplRaw) } : {}),
          });
        }
      }
    }
    if (!hasFallback) {
      steps.push({
        kind: "handoff_fallback",
        mode: "handoff_note",
        ...(raw.handoff_note !== undefined ? { template: sub(raw.handoff_note) } : {}),
      });
    }
  }

  const isDiscard =
    steps.length === 1 && steps[0]!.kind === "handoff_fallback" && steps[0]!.mode === "discard";
  const summarizeStep = steps.find((s): s is CompiledSummarizeStep => s.kind === "summarize");
  const fallbackStep = steps.find(
    (s): s is Extract<CompiledHandoffFallbackStep, { mode: "handoff_note" }> =>
      s.kind === "handoff_fallback" && s.mode === "handoff_note",
  );

  const effectivePrompt =
    summarizeStep?.prompt ??
    sub(raw?.prompt !== undefined ? raw.prompt : DEFAULT_COMPACTION_PROMPT);
  const effectiveMaxRounds =
    summarizeStep?.maxRounds ??
    (raw?.max_rounds !== undefined ? raw.max_rounds : DEFAULT_COMPACTION_MAX_ROUNDS);
  const effectiveReminder =
    summarizeStep?.reminder ??
    sub(raw?.reminder !== undefined ? raw.reminder : DEFAULT_COMPACTION_REMINDER);
  const effectiveHandoffNote =
    fallbackStep?.template ??
    sub(raw?.handoff_note !== undefined ? raw.handoff_note : DEFAULT_COMPACTION_HANDOFF_NOTE);

  const normalizedDigestSource = {
    maxContextLength,
    maxSessionTurns,
    ...(raw?.post_turn_ratio !== undefined ? { postTurnRatio: raw.post_turn_ratio } : {}),
    maxConsecutiveFailures,
    ...(preTurnMaskObservations !== undefined ? { preTurnMaskObservations } : {}),
    steps,
  };

  return {
    maxContextLength,
    ...(raw?.max_context_length !== undefined
      ? { configuredMaxContextLength: raw.max_context_length }
      : {}),
    maxSessionTurns,
    ...(raw?.post_turn_ratio !== undefined ? { postTurnRatio: raw.post_turn_ratio } : {}),
    maxConsecutiveFailures,
    ...(preTurnMaskObservations !== undefined ? { preTurnMaskObservations } : {}),
    mode: isDiscard ? "discard" : "summarize",
    steps,
    prompt: effectivePrompt,
    maxRounds: effectiveMaxRounds,
    reminder: effectiveReminder,
    handoffNote: effectiveHandoffNote,
    configDigest: createHash("sha256")
      .update(canonicalizeValue(normalizedDigestSource), "utf8")
      .digest("hex"),
  };
}

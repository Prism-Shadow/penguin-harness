/**
 * Switch-mode resolution and target context budget checks for in-session model switching
 * (PRFC-0043).
 *
 * Pure arithmetic shared by `Session.switchModel`, `Agent.resumeSession` (legacy trailing
 * `session_update` ceiling check), and any host pre-check.
 */
import type { AmspRecord, ToolDefinition } from "@prismshadow/amsp/records";
import {
  MIN_OUTPUT_TOKENS,
  OUTPUT_SAFETY_MARGIN,
  approximateMessagesTokens,
  approximateTokens,
  effectiveMaxContextLength,
  resolveContextWindow,
} from "./context-limits.js";

/** Policy for handling active context during an in-session model switch. */
export type ModelSwitchMode = "auto" | "preserve" | "compact";

export const MODEL_SWITCH_MODES: readonly ModelSwitchMode[] = ["auto", "preserve", "compact"];

export function isModelSwitchMode(value: unknown): value is ModelSwitchMode {
  return value === "auto" || value === "preserve" || value === "compact";
}

/**
 * Usable context ceiling when context-size compaction is disabled (`max_context_length <= 0`):
 * `window − OUTPUT_SAFETY_MARGIN − MIN_OUTPUT_TOKENS` when a usable window (`>= 4096`) is
 * declared, or `undefined` when no usable window is declared (unbounded).
 */
export function usableTargetContextCeiling(contextWindow: unknown): number | undefined {
  const window = resolveContextWindow(contextWindow);
  if (window === undefined) return undefined;
  return Math.max(1, window - OUTPUT_SAFETY_MARGIN - MIN_OUTPUT_TOKENS);
}

/**
 * Computes the token ceiling below which `"preserve"` and `"auto"` keep active turns in place:
 * - When context-size compaction is enabled (`maxContextLength > 0`), returns the target's
 *   effective compaction threshold (`effectiveMaxContextLength`).
 * - When context-size compaction is disabled (`maxContextLength === undefined || <= 0`), returns
 *   the target's usable context ceiling (`window − OUTPUT_SAFETY_MARGIN − MIN_OUTPUT_TOKENS`), or
 *   `undefined` when the target declares no usable context window.
 */
export function computeTargetSwitchBudget(opts: {
  maxContextLength?: number | undefined;
  contextWindow?: unknown;
}): number | undefined {
  const { maxContextLength, contextWindow } = opts;
  if (typeof maxContextLength === "number" && maxContextLength > 0) {
    return effectiveMaxContextLength(maxContextLength, contextWindow);
  }
  return usableTargetContextCeiling(contextWindow);
}

/**
 * Estimates the target model's context token footprint before committing a switch:
 * `max(validLastRequestTotal, approx(systemPrompt) + approx(tools) + approx(history) + approx(carryOver))`.
 */
export function estimateTargetSwitchTokens(opts: {
  lastRequestTotal?: number | undefined;
  systemPrompt?: string | undefined;
  tools?: readonly ToolDefinition[] | undefined;
  projectedHistory: readonly AmspRecord[];
  projectedCarryOver: readonly AmspRecord[];
}): number {
  const reported =
    typeof opts.lastRequestTotal === "number" &&
    Number.isFinite(opts.lastRequestTotal) &&
    opts.lastRequestTotal > 0
      ? opts.lastRequestTotal
      : 0;
  const promptTokens = approximateTokens(opts.systemPrompt ?? "");
  const toolTokens =
    opts.tools && opts.tools.length > 0 ? approximateTokens(JSON.stringify(opts.tools)) : 0;
  const historyTokens = approximateMessagesTokens([...opts.projectedHistory]);
  const carryTokens = approximateMessagesTokens([...opts.projectedCarryOver]);
  return Math.max(reported, promptTokens + toolTokens + historyTokens + carryTokens);
}

export type SwitchModeDecision =
  | { action: "preserve" }
  | { action: "compact" }
  | {
      action: "refuse";
      reason: "context_exceeds_target" | "unsupported_preserve";
      message: string;
    };

/**
 * Resolves `mode` (`"auto"` | `"preserve"` | `"compact"`) against history-seeding availability
 * and the target budget.
 */
export function resolveSwitchModeDecision(opts: {
  mode: ModelSwitchMode;
  estimatedTokens: number;
  budget: number | undefined;
  supportsHistorySeeding: boolean;
  hasCommittedTurns: boolean;
  targetLabel: string;
}): SwitchModeDecision {
  const { mode, estimatedTokens, budget, supportsHistorySeeding, hasCommittedTurns, targetLabel } =
    opts;
  if (mode === "compact") return { action: "compact" };

  if (hasCommittedTurns && !supportsHistorySeeding) {
    if (mode === "preserve") {
      return {
        action: "refuse",
        reason: "unsupported_preserve",
        message: `Model ${targetLabel} does not support lossless history seeding; switch with mode "compact" instead.`,
      };
    }
    return { action: "compact" };
  }

  if (budget !== undefined && estimatedTokens >= budget) {
    if (mode === "preserve") {
      return {
        action: "refuse",
        reason: "context_exceeds_target",
        message:
          `Current context (~${estimatedTokens} tokens) meets or exceeds ${targetLabel}'s ` +
          `target budget (${budget} tokens); compact first or switch with mode "compact".`,
      };
    }
    return { action: "compact" };
  }

  return { action: "preserve" };
}

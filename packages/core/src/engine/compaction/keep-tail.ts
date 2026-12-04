/**
 * Tool-closed canonical turn partitioning for `retain_tokens` (Stage 1 upfront tail fitting).
 */
import { cloneCanonicalTurn } from "./canonical-turns.js";
import { approximateCanonicalTurnTokens } from "./mask-observations.js";
import type { CanonicalTurn } from "./types.js";

export interface RetainTailPartitionOptions {
  /** Configured `retain_tokens` budget (`>= 0`). */
  retainTokens: number;
  /** Upfront token ceiling leaving room for opening prose and fixed base tokens. */
  upfrontTokenCeiling?: number;
  /** True when triggered by manual `/compact`. */
  isManualCompact?: boolean;
  /** True when Stage 2 summarization will run. */
  hasSummarize?: boolean;
}

export interface RetainTailPartitionResult {
  evictedPrefix: CanonicalTurn[];
  retainedTail: CanonicalTurn[];
  retainedTokens: number;
}

/**
 * Partitions `turns` into `(evictedPrefix, retainedTail)` along closed canonical turn boundaries.
 * Selects the newest whole turns fitting within `min(retainTokens, upfrontTokenCeiling)`.
 * On manual `/compact` over short histories, always evicts at least the oldest turn so `/compact`
 * makes progress.
 */
export function partitionRetainedTail(
  turns: readonly CanonicalTurn[],
  options: RetainTailPartitionOptions,
): RetainTailPartitionResult {
  if (turns.length === 0 || options.retainTokens <= 0) {
    return {
      evictedPrefix: turns.map(cloneCanonicalTurn),
      retainedTail: [],
      retainedTokens: 0,
    };
  }

  let effectiveMaxTokens = options.retainTokens;
  if (options.upfrontTokenCeiling !== undefined) {
    effectiveMaxTokens = Math.min(effectiveMaxTokens, Math.max(0, options.upfrontTokenCeiling));
  }

  let startIdx = turns.length;
  let usedTokens = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const turnTokens = approximateCanonicalTurnTokens(turns[i]!);
    if (usedTokens + turnTokens > effectiveMaxTokens) break;
    usedTokens += turnTokens;
    startIdx = i;
  }

  // Manual `/compact` short-conversation progress rule: evict at least the oldest turn.
  if (options.isManualCompact && startIdx === 0 && turns.length >= 1) {
    if (turns.length >= 2) {
      usedTokens = Math.max(0, usedTokens - approximateCanonicalTurnTokens(turns[0]!));
      startIdx = 1;
    } else if (options.hasSummarize) {
      usedTokens = 0;
      startIdx = 1;
    }
  }

  return {
    evictedPrefix: turns.slice(0, startIdx).map(cloneCanonicalTurn),
    retainedTail: turns.slice(startIdx).map(cloneCanonicalTurn),
    retainedTokens: usedTokens,
  };
}

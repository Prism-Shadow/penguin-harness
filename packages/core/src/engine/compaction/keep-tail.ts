/**
 * Tool-closed canonical turn partitioning (`keep_tail`) and cross-shard slice segment builder.
 */
import type { CompiledKeepTailStep } from "../../state/compaction-config.js";
import { cloneCanonicalTurn } from "./canonical-turns.js";
import { approximateCanonicalTurnTokens, qualifyLocalSlotKeys } from "./mask-observations.js";
import {
  formatShardFilename,
  MAX_RETAINED_SLICE_SEGMENTS,
  parseQualifiedSlotKey,
} from "./slice-pointer.js";
import type { CanonicalTurn, RetainedSliceSegment } from "./types.js";

export interface KeepTailPartitionOptions {
  /** Closing shard's 1-based numeric index (used to count shard segments when `"local"` turns join predecessor turns). */
  closingShardIndex: number;
  /** Upfront token ceiling leaving room for opening prose (`summarize` or `handoff_note`). */
  upfrontTokenCeiling?: number;
  /** True when triggered by manual `/compact`. */
  isManualCompact?: boolean;
  /** True when the pipeline includes a `summarize` step. */
  hasSummarizeStep?: boolean;
}

export interface KeepTailPartitionResult {
  evictedPrefix: CanonicalTurn[];
  retainedTail: CanonicalTurn[];
}

function countDistinctSegments(turns: readonly CanonicalTurn[], closingShardIndex: number): number {
  let segments = 0;
  let lastShard = -1;
  for (const t of turns) {
    const shard = t.source === "local" ? closingShardIndex : t.source;
    if (shard !== lastShard) {
      segments += 1;
      lastShard = shard;
    }
  }
  return segments;
}

/**
 * Partitions `turns` into `(evictedPrefix, retainedTail)` along closed canonical turn boundaries.
 */
export function partitionKeepTail(
  turns: readonly CanonicalTurn[],
  config: CompiledKeepTailStep,
  options: KeepTailPartitionOptions,
): KeepTailPartitionResult {
  if (turns.length === 0) {
    return { evictedPrefix: [], retainedTail: [] };
  }

  const totalCommittedTokens = turns.reduce((sum, t) => sum + approximateCanonicalTurnTokens(t), 0);

  let effectiveMaxTokens = config.maxTokens ?? Number.POSITIVE_INFINITY;
  if (options.upfrontTokenCeiling !== undefined) {
    effectiveMaxTokens = Math.min(effectiveMaxTokens, options.upfrontTokenCeiling);
  }

  let maxTurnCount = config.turns ?? Number.POSITIVE_INFINITY;

  // Manual `/compact` short-conversation progress rule:
  // When `keep_tail` would otherwise retain every turn (`evictedPrefix` empty), force progress.
  const walkFromTail = (turnLimit: number, tokenLimit: number): number => {
    let startIdx = turns.length;
    let usedTokens = 0;
    let count = 0;
    for (let i = turns.length - 1; i >= 0; i--) {
      if (count + 1 > turnLimit) break;
      const turnTokens = approximateCanonicalTurnTokens(turns[i]!);
      if (usedTokens + turnTokens > tokenLimit) break;
      const candidateSlice = turns.slice(i);
      if (
        countDistinctSegments(candidateSlice, options.closingShardIndex) >
        MAX_RETAINED_SLICE_SEGMENTS
      ) {
        break;
      }
      usedTokens += turnTokens;
      count += 1;
      startIdx = i;
    }
    return startIdx;
  };

  let cutIndex = walkFromTail(maxTurnCount, effectiveMaxTokens);

  if (options.isManualCompact && cutIndex === 0) {
    if (turns.length >= 2) {
      if (!options.hasSummarizeStep) {
        const halfCap = Math.min(effectiveMaxTokens, Math.floor(0.5 * totalCommittedTokens));
        cutIndex = Math.max(1, walkFromTail(Math.min(maxTurnCount, turns.length - 1), halfCap));
      } else {
        cutIndex = 1;
      }
    } else if (turns.length === 1 && options.hasSummarizeStep) {
      cutIndex = 1;
    }
  }

  return {
    evictedPrefix: turns.slice(0, cutIndex).map(cloneCanonicalTurn),
    retainedTail: turns.slice(cutIndex).map(cloneCanonicalTurn),
  };
}

/**
 * Builds `<= 4` flattened `RetainedSliceSegment` descriptors for `retainedTail`, translating any
 * `"local"` turns on the closing shard to `closingShardIndex`.
 */
export function buildRetainedSliceSegments(
  retainedTail: readonly CanonicalTurn[],
  sessionId: string,
  closingShardIndex: number,
  shardTotalTurns: ReadonlyMap<number, number>,
  allMaskedSlots: readonly string[],
  allStrippedImageSlots: readonly string[],
): RetainedSliceSegment[] {
  if (retainedTail.length === 0) return [];

  const qualifiedMasks = qualifyLocalSlotKeys(allMaskedSlots, closingShardIndex);
  const qualifiedStrips = qualifyLocalSlotKeys(allStrippedImageSlots, closingShardIndex);

  const masksByShard = new Map<number, { slot: string; turn: number }[]>();
  for (const slot of qualifiedMasks) {
    const p = parseQualifiedSlotKey(slot);
    if (!p || typeof p.source !== "number") continue;
    const list = masksByShard.get(p.source) ?? [];
    list.push({ slot, turn: p.turn });
    masksByShard.set(p.source, list);
  }

  const stripsByShard = new Map<number, { slot: string; turn: number }[]>();
  for (const slot of qualifiedStrips) {
    const p = parseQualifiedSlotKey(slot);
    if (!p || typeof p.source !== "number") continue;
    const list = stripsByShard.get(p.source) ?? [];
    list.push({ slot, turn: p.turn });
    stripsByShard.set(p.source, list);
  }

  const segments: RetainedSliceSegment[] = [];
  let i = 0;
  while (i < retainedTail.length) {
    const first = retainedTail[i]!;
    const shardIndex = first.source === "local" ? closingShardIndex : first.source;
    const startTurn = first.ordinal;
    let endTurn = first.ordinal;
    let j = i + 1;
    while (j < retainedTail.length) {
      const next = retainedTail[j]!;
      const nextShard = next.source === "local" ? closingShardIndex : next.source;
      if (nextShard !== shardIndex) break;
      endTurn = next.ordinal;
      j += 1;
    }
    const totalTurns = shardTotalTurns.get(shardIndex) ?? endTurn + 1;
    const shardFilename =
      first.source === "local"
        ? formatShardFilename(sessionId, closingShardIndex)
        : first.shardFilename;
    const segMasks = (masksByShard.get(shardIndex) ?? [])
      .filter((e) => e.turn >= startTurn && e.turn <= endTurn)
      .map((e) => e.slot);
    const segStrips = (stripsByShard.get(shardIndex) ?? [])
      .filter((e) => e.turn >= startTurn && e.turn <= endTurn)
      .map((e) => e.slot);

    segments.push({
      sessionId,
      shardIndex,
      shardFilename,
      startTurn,
      endTurn,
      totalTurns,
      maskedSlots: segMasks,
      strippedImageSlots: segStrips,
    });
    i = j;
  }

  return segments.slice(-MAX_RETAINED_SLICE_SEGMENTS);
}

/** Promotes `"local"` turns of a closing shard into numeric `<closingShardIndex>` predecessor turns for the successor context's live memory. */
export function promoteLocalTurnsToShard(
  turns: readonly CanonicalTurn[],
  sessionId: string,
  closingShardIndex: number,
): CanonicalTurn[] {
  const shardFilename = formatShardFilename(sessionId, closingShardIndex);
  return turns.map((turn) => {
    if (turn.source !== "local") return cloneCanonicalTurn(turn);
    return {
      ...cloneCanonicalTurn(turn),
      source: closingShardIndex,
      shardFilename,
    };
  });
}

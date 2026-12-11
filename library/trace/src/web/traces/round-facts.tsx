/**
 * A round's four readings, always in this order: tool calls, cache hit rate, cost, duration.
 * They are all a round's line shows, as the kit's stat chips (an icon and a value, named by its
 * tooltip and for a screen reader); the navigator's rows repeat them bare, and name all four in
 * one sentence.
 */
import { StatChip } from "@prismshadow/penguin-kit";
import { CircleDollarSignIcon, ClockIcon, TargetIcon, WrenchIcon } from "lucide-react";
import type { TraceTaskStats } from "@prismshadow/penguin-server/api";
import {
  S,
  cacheHitRate,
  formatMoney,
  formatPercent,
  humanizeDuration,
  type Currency,
} from "@prismshadow/penguin-web/internal";
/** The three Token buckets a round's figures are drawn from (token_usage.request, summed). */
export interface Buckets {
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

/** A round's input = cache hit (cacheRead) + cache miss (cacheWrite). */
export const inputOf = (b: Buckets): number => b.cacheRead + b.cacheWrite;

/** Cache hit rate of the input: the shared formula (lib/format.ts); input 0 → null, shown as `—`. */
export const hitRateOf = (b: Buckets): number | null => cacheHitRate(b.cacheRead, b.cacheWrite);

/**
 * A round's duration: from its first request_begin to its last message, both from the server. A
 * round with no request has an empty start and reads 0.
 */
export function roundDurationMs(st: TraceTaskStats): number {
  const startMs = Date.parse(st.startTs);
  const endMs = Date.parse(st.endTs);
  return Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, endMs - startMs) : 0;
}

/** The four readings of one round. */
export interface RoundFactValues {
  toolCalls: number;
  hitRate: number | null;
  /** USD; absent when the file's model has no price. */
  cost: number | undefined;
  durationMs: number;
}

export function roundFactsOf(st: TraceTaskStats, toolCalls: number): RoundFactValues {
  return {
    toolCalls,
    hitRate: hitRateOf(st.tokens),
    cost: st.cost,
    durationMs: roundDurationMs(st),
  };
}

/** The four readings as one sentence, each named: the hint of a line that shows them bare. */
export function roundFactsText(f: RoundFactValues, currency: Currency): string {
  return [
    `${S.traces.toolCalls} ${f.toolCalls}`,
    `${S.traces.hitRate} ${formatPercent(f.hitRate)}`,
    `${S.common.cost} ${formatMoney(f.cost ?? null, currency)}`,
    `${S.chat.statElapsed} ${humanizeDuration(f.durationMs)}`,
  ].join(" · ");
}

/**
 * The four readings bare (`3 · 88% · $0.0031 · 14.2s`): a navigator row's. Formatted as the head
 * formats them, so a row and the card it opens show the same figures.
 */
export function roundFactsShort(f: RoundFactValues, currency: Currency): string {
  return [
    String(f.toolCalls),
    formatPercent(f.hitRate),
    formatMoney(f.cost ?? null, currency),
    humanizeDuration(f.durationMs),
  ].join(" · ");
}

/**
 * A round's line of readings: four stat chips, wrapping under the round's title where the panel
 * is narrow rather than cutting the tail off.
 */
export function RoundFacts({ facts, currency }: { facts: RoundFactValues; currency: Currency }) {
  return (
    <span data-slot="facts" className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <StatChip label={S.traces.toolCalls}>
        <WrenchIcon />
        {facts.toolCalls}
      </StatChip>
      <StatChip label={S.traces.hitRate}>
        <TargetIcon />
        {formatPercent(facts.hitRate)}
      </StatChip>
      <StatChip label={`${S.common.cost}（${currency}）`}>
        <CircleDollarSignIcon />
        {formatMoney(facts.cost ?? null, currency)}
      </StatChip>
      <StatChip label={S.chat.statElapsed}>
        <ClockIcon />
        {humanizeDuration(facts.durationMs)}
      </StatChip>
    </span>
  );
}

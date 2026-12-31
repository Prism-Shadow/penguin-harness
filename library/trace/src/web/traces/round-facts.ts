/**
 * A round's facts from the analysis, and as one sentence: the name of the round's row in the
 * navigator, which shows only its number, its prompt and its time.
 */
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

/** The four readings as one sentence, each named. */
export function roundFactsText(f: RoundFactValues, currency: Currency): string {
  return [
    `${S.traces.toolCalls} ${f.toolCalls}`,
    `${S.traces.hitRate} ${formatPercent(f.hitRate)}`,
    `${S.common.cost} ${formatMoney(f.cost ?? null, currency)}`,
    `${S.chat.statElapsed} ${humanizeDuration(f.durationMs)}`,
  ].join(" · ");
}

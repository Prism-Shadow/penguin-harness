/**
 * A round's context reading and its exact figures. On the round's row the context ring and its
 * percentage are the last of the readings (a stat chip, like the four before it): the snapshot at
 * the round's last request, against the window. Opened, the round lists the exact figures first,
 * each once — input, cache hits with their rate, cache misses, output and output speed (the
 * round's throughput, summed over its requests, as the global summary sums them), then the
 * context usage the ring draws. The labels are the global summary's own.
 *
 * No token figure is printed on the row itself: the ring and its percentage are. A pure
 * compaction round has no snapshot: its ring is an empty track with a dash, and its list holds
 * the throughput alone (its TPS is how fast the summary was written, which is worth reading).
 */
import {
  Context,
  ContextRing,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  StatChip,
} from "@prismshadow/penguin-kit";
import {
  S,
  computeTps,
  formatPercent,
  formatTps,
  humanizeTokens,
} from "@prismshadow/penguin-web/internal";
import { hitRateOf, inputOf } from "./round-facts";
import type { Buckets } from "./round-facts";

export interface ReadingRow {
  label: string;
  value: string;
}

export interface RoundReadings {
  /** The list's rows, in order; the context usage last, and only with a snapshot. */
  rows: ReadingRow[];
  /** The snapshot's share of the window (0–1); null with no snapshot. */
  usage: number | null;
}

/** The snapshot's size: what the context held at the round's last request. */
const usedOf = (ctx: Buckets): number => ctx.cacheRead + ctx.cacheWrite + ctx.output;

/** What a round's readings list holds, from the analysis' figures for that round. */
export function roundReadingRows(
  tokens: Buckets,
  llmMs: number,
  ctx: Buckets | null | undefined,
  contextMax: number,
): RoundReadings {
  const rows: ReadingRow[] = [
    { label: S.chat.statInput, value: humanizeTokens(inputOf(tokens)) },
    {
      label: S.traces.cacheHit,
      value: `${humanizeTokens(tokens.cacheRead)} · ${formatPercent(hitRateOf(tokens))}`,
    },
    { label: S.traces.cacheMiss, value: humanizeTokens(tokens.cacheWrite) },
    { label: S.chat.statOutput, value: humanizeTokens(tokens.output) },
    { label: S.chat.statTps, value: formatTps(computeTps(tokens.output, llmMs)) },
  ];
  if (ctx === null || ctx === undefined) return { rows, usage: null };
  const used = usedOf(ctx);
  const usage = contextMax > 0 ? used / contextMax : null;
  rows.push({
    label: S.chat.contextUsage,
    value: `${humanizeTokens(used)} / ${humanizeTokens(contextMax)} · ${formatPercent(usage)}`,
  });
  return { rows, usage };
}

/**
 * The context reading on a round's row: the kit's ring (decorative) and the percentage as text,
 * a stat chip named "context usage" like the readings before it. Not a control: the row's toggle
 * holds it, and the exact figures are in the opened round. The percentage has the room '100%'
 * takes, so the chips line up down the rounds whatever each reads ('–', '2%', '100%').
 */
export function RoundContextChip({
  ctx,
  contextMax,
}: {
  ctx: Buckets | null | undefined;
  contextMax: number;
}) {
  const used = ctx ? usedOf(ctx) : undefined;
  const percent =
    used === undefined || !(contextMax > 0)
      ? "–"
      : `${Math.round(Math.min(1, used / contextMax) * 100)}%`;
  return (
    <StatChip data-slot="ring" label={S.chat.contextUsage}>
      <Context usedTokens={used} maxTokens={contextMax}>
        <ContextRing />
      </Context>
      <span className="min-w-[4.5ch] text-start">{percent}</span>
    </StatChip>
  );
}

/** An opened round's exact figures, before its timeline and its messages. */
export function RoundReadingsList({
  tokens,
  llmMs,
  ctx,
  contextMax,
}: {
  tokens: Buckets;
  llmMs: number;
  ctx: Buckets | null | undefined;
  contextMax: number;
}) {
  const readings = roundReadingRows(tokens, llmMs, ctx, contextMax);
  return (
    <section aria-label={S.traces.roundReadings} data-slot="round-readings">
      <DescriptionList size="sm">
        {readings.rows.map((r) => (
          <DescriptionListItem key={r.label}>
            <DescriptionListTerm>{r.label}</DescriptionListTerm>
            <DescriptionListDetails className="tabular-nums">{r.value}</DescriptionListDetails>
          </DescriptionListItem>
        ))}
      </DescriptionList>
    </section>
  );
}

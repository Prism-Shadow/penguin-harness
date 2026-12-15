/**
 * A round's readings on demand: the context ring at the end of a round's row is a button, and the
 * panel it opens lists the exact figures, each once — input, cache hits with their rate, cache
 * misses, output and output speed (the round's throughput, summed over its requests, as the
 * global summary sums them), then the context usage the ring draws (the snapshot at the round's
 * last request, against the window). The panel names the round, so its labels are the global
 * summary's own.
 *
 * No token figure is printed on the row itself: the ring and its percentage are, and the
 * figures are a click away. A pure compaction round has no snapshot: its ring is an empty track,
 * and its panel lists the throughput alone (its TPS is how fast the summary was
 * written, which is worth reading).
 */
import {
  Context,
  ContextContent,
  ContextTrigger,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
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
  /** The panel's rows, in order; the context usage last, and only with a snapshot. */
  rows: ReadingRow[];
  /** The snapshot's share of the window (0–1); null with no snapshot. */
  usage: number | null;
}

/** What a round's readings panel lists, from the analysis' figures for that round. */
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
  const used = ctx.cacheRead + ctx.cacheWrite + ctx.output;
  const usage = contextMax > 0 ? used / contextMax : null;
  rows.push({
    label: S.chat.contextUsage,
    value: `${humanizeTokens(used)} / ${humanizeTokens(contextMax)} · ${formatPercent(usage)}`,
  });
  return { rows, usage };
}

/**
 * The ring at the end of a round's row, as the button that opens the round's readings: the kit's
 * context ring, drawing the snapshot against the Session's window. The button is named by the
 * percentage, nothing more; the panel holds the figures. A round with no snapshot (a pure
 * compaction) draws the ring's empty track: nothing was measured, which is not a measured zero.
 */
export function ContextRingButton({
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
  const name =
    readings.usage === null
      ? S.traces.roundReadings
      : `${S.chat.contextUsage} ${formatPercent(readings.usage)}`;
  const used = ctx ? ctx.cacheRead + ctx.cacheWrite + ctx.output : undefined;
  return (
    <Context usedTokens={used} maxTokens={contextMax}>
      {/* The kit's trigger: the ring with its percentage beside it. A ring alone at 1% is an
          empty circle, which reads as something still loading. In a round's head the percentage
          has the room '100%' takes, so the ring and the chevron before it stand in one column
          down the rounds whatever each round reads ('–', '2%', '100%'). */}
      <ContextTrigger
        data-slot="ring"
        aria-label={name}
        className="shrink-0 [&_.pk-context-trigger-percent]:min-w-[4.5ch] [&_.pk-context-trigger-percent]:text-start"
      />
      <ContextContent aria-label={S.traces.roundReadings} side="bottom" align="end" className="p-3">
        <DescriptionList className="text-xs">
          {readings.rows.map((r) => (
            <DescriptionListItem key={r.label}>
              <DescriptionListTerm>{r.label}</DescriptionListTerm>
              <DescriptionListDetails className="tabular-nums">{r.value}</DescriptionListDetails>
            </DescriptionListItem>
          ))}
        </DescriptionList>
      </ContextContent>
    </Context>
  );
}

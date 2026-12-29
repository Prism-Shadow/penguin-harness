/**
 * The numbers of a round, or of a whole file, each with its name and each once: how full the
 * context was at the end, tool calls, input with its cache hits, output with its speed, cost and
 * time. A total that has parts holds them behind a "?". One form for both, so a round and the file
 * it adds up to are read the same way; a file of one round shows it once.
 */
import type { CSSProperties, ReactNode } from "react";
import { Stat, StatDescription, StatGroup, StatLabel, StatValue } from "@prismshadow/penguin-kit";
import type { TraceAnalysisResponse } from "@prismshadow/penguin-server/api";
import {
  CostPartsRows,
  ElapsedSplitRows,
  S,
  StatHint,
  TokenPartsRows,
  computeTps,
  formatAverage,
  formatMoney,
  formatPercent,
  formatTps,
  humanizeDuration,
  humanizeTokens,
  type Currency,
} from "@prismshadow/penguin-web/internal";
import { hitRateOf, inputOf } from "./round-facts";
import type { Buckets } from "./round-facts";

/** What the numbers are drawn from; every figure comes from the server's analysis of the whole file. */
export interface TraceFigures {
  /** The rounds they add up; absent for one round. */
  rounds?: number;
  toolCalls: number;
  tokens: Buckets;
  /** The model's writing time, without the wait for approvals. */
  llmMs: number;
  toolMs: number;
  elapsedMs: number;
  /** USD; absent when the file's model has no price. */
  cost: number | undefined;
  costParts?: TraceAnalysisResponse["costParts"];
  /** What the context held at the round's last request, against its window; absent for a file of several rounds and for a round that only compacted. */
  context?: { used: Buckets; max: number };
}

export interface Reading {
  label: string;
  value: string;
  detail?: string;
}

/** The readings in their order, as text; the "?" of a total is the component's. */
export function traceReadings(f: TraceFigures, currency: Currency) {
  const used = f.context && inputOf(f.context.used) + f.context.used.output;
  return {
    ...(f.rounds !== undefined && {
      rounds: { label: S.traces.tasksLabel, value: String(f.rounds) } as Reading,
    }),
    toolCalls: {
      label: S.traces.toolCalls,
      value: String(f.toolCalls),
      ...(f.rounds !== undefined && {
        detail: `${S.traces.avgToolCalls} ${formatAverage(f.toolCalls, f.rounds)}`,
      }),
    } as Reading,
    input: {
      label: S.chat.statInput,
      value: humanizeTokens(inputOf(f.tokens)),
      detail: `${S.traces.cacheHit} ${formatPercent(hitRateOf(f.tokens))}`,
    } as Reading,
    output: {
      label: S.chat.statOutput,
      value: humanizeTokens(f.tokens.output),
      detail: formatTps(computeTps(f.tokens.output, f.llmMs)),
    } as Reading,
    cost: { label: S.common.cost, value: formatMoney(f.cost ?? null, currency) } as Reading,
    elapsed: { label: S.chat.statElapsed, value: humanizeDuration(f.elapsedMs) } as Reading,
    ...(f.context !== undefined &&
      used !== undefined && {
        context: {
          label: S.chat.contextUsage,
          value: formatPercent(f.context.max > 0 ? used / f.context.max : null),
          detail: `${humanizeTokens(used)} / ${humanizeTokens(f.context.max)}`,
        } as Reading,
      }),
  };
}

function ReadingStat({ label, value, detail, hint }: Reading & { hint?: ReactNode }) {
  return (
    <Stat>
      {/* The "?" stands beside the label it explains, not in the tile's far corner. */}
      <StatLabel>
        {label}
        {hint !== undefined && <StatHint label={label}>{hint}</StatHint>}
      </StatLabel>
      <StatValue className="tabular-nums">{value}</StatValue>
      {detail !== undefined && <StatDescription className="tabular-nums">{detail}</StatDescription>}
    </Stat>
  );
}

export function TraceReadings({
  figures: f,
  currency,
}: {
  figures: TraceFigures;
  currency: Currency;
}) {
  const r = traceReadings(f, currency);
  return (
    <section
      aria-label={f.rounds === undefined ? S.traces.roundReadings : S.traces.globalSummary}
      data-slot="readings"
    >
      <StatGroup style={{ "--stat-min": "7.5rem" } as CSSProperties}>
        {r.rounds && <ReadingStat {...r.rounds} />}
        <ReadingStat
          {...r.elapsed}
          hint={
            f.llmMs > 0 || f.toolMs > 0 ? (
              <ElapsedSplitRows apiMs={f.llmMs} toolMs={f.toolMs} totalMs={f.elapsedMs} />
            ) : undefined
          }
        />
        <ReadingStat
          {...r.cost}
          hint={
            f.costParts !== undefined ? (
              <CostPartsRows parts={f.costParts} currency={currency} />
            ) : f.cost === undefined ? (
              S.traces.costUnknown
            ) : undefined
          }
        />
        <ReadingStat {...r.toolCalls} />
        <ReadingStat {...r.input} hint={<TokenPartsRows parts={f.tokens} />} />
        <ReadingStat {...r.output} />
        {r.context && <ReadingStat {...r.context} />}
      </StatGroup>
    </section>
  );
}

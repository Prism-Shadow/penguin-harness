/**
 * What the chosen range cost, large, and under it the figures that go with it. While no model that
 * ran has a price there is no cost to show, so the Tokens stand there instead; whichever it is, the
 * models that count toward no cost are named beside the way to give them a price.
 */
import type { ReactNode } from "react";
import type { ModelRefDto, UsageBucket, UsageSeriesPoint } from "@prismshadow/penguin-server/api";
import {
  Link,
  Stat,
  StatAction,
  StatDescription,
  StatLabel,
  StatUnit,
  StatValue,
} from "@prismshadow/penguin-kit";
import {
  S,
  formatMoney,
  humanizeTokens,
  rateSeries,
  type Currency,
} from "@prismshadow/penguin-web/internal";
import { modelPricePath } from "@prismshadow/penguin-library-model/web/connect-link";
import { Link as RouterLink } from "react-router";
import { formatRate } from "./chart-parts";

/**
 * How a range compares with the span before it: by cost where both have one, by Tokens otherwise.
 * Null when nothing was used before, which makes no comparison.
 */
export function comparedWithBefore(total: UsageBucket, before: UsageBucket): number | null {
  const byCost = total.cost !== null && before.cost !== null;
  const [now, then] = byCost ? [total.cost!, before.cost!] : [total.total, before.total];
  // The answer is a cost, so Tokens may not speak for it.
  if (total.cost !== null && !byCost) return null;
  return then > 0 ? now / then : null;
}

/** The comparison in words: about the same within a twentieth, "times" from double on. */
export function comparisonText(ratio: number, before: string): string {
  if (Math.abs(ratio - 1) < 0.05) return S.usage.asBefore(before);
  if (ratio >= 2) return S.usage.timesBefore(ratio.toFixed(ratio < 10 ? 1 : 0), before);
  const share = `${Math.max(1, Math.round(Math.abs(ratio - 1) * 100))}%`;
  return ratio > 1 ? S.usage.moreThanBefore(share, before) : S.usage.lessThanBefore(share, before);
}

/** The share of a range's requests that succeeded, in percent; null when there is nothing to rate. */
export function rangeRate(series: readonly UsageSeriesPoint[]): number | null {
  const sum = (pick: (p: UsageSeriesPoint) => number) => series.reduce((n, p) => n + pick(p), 0);
  return (
    rateSeries({
      completed: [sum((p) => p.completed)],
      denominator: [sum((p) => p.denominator)],
    })[0] ?? null
  );
}

export function CostAnswer({
  range,
  total,
  before,
  today,
  series,
  unpriced,
  currency,
  children,
}: {
  /** How long the chosen range is, in few words: the switches stand beside it. */
  range: string;
  total: UsageBucket;
  /** The span before the range, and what it is called; null while there is nothing to compare with. */
  before: { bucket: UsageBucket; name: string } | null;
  today: UsageBucket;
  series: readonly UsageSeriesPoint[];
  /** The models that ran in the range and have no price. */
  unpriced: readonly (ModelRefDto & { name: string })[];
  currency: Currency;
  /** The switches of what the chart shows. */
  children: ReactNode;
}) {
  const priced = total.cost !== null;
  const ratio = before === null ? null : comparedWithBefore(total, before.bucket);
  const figure = (label: string, value: ReactNode) => (
    <span key={label}>
      {label} {value}
    </span>
  );
  return (
    <Stat size="lg">
      <StatLabel>{range}</StatLabel>
      <StatValue className="tabular-nums">
        {priced ? formatMoney(total.cost, currency) : humanizeTokens(total.total)}
        {!priced && <StatUnit>{S.usage.tokens}</StatUnit>}
        {ratio !== null && <StatUnit>{comparisonText(ratio, before!.name)}</StatUnit>}
      </StatValue>
      <StatAction>{children}</StatAction>
      {unpriced.length > 0 && (
        <StatDescription>
          {(priced ? S.usage.unpricedLeftOut : S.usage.unpriced)(
            unpriced.length,
            unpriced[0]!.name,
          )}{" "}
          <Link
            render={<RouterLink to={modelPricePath(unpriced[0]!.provider, unpriced[0]!.modelId)} />}
          >
            {S.usage.setPrice}
          </Link>
        </StatDescription>
      )}
      <StatDescription className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
        {priced && figure(S.usage.tokens, humanizeTokens(total.total))}
        {figure(S.usage.requests, total.requests)}
        {figure(S.usage.successRate, formatRate(rangeRate(series)))}
        {today.cost !== null && figure(S.usage.todayCost, formatMoney(today.cost, currency))}
      </StatDescription>
    </Stat>
  );
}

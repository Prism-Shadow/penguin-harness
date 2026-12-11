/**
 * The finance page's two spend-against-budget pictures. Both take the budget's tone — quiet below
 * 80%, warning from 80%, destructive from 100% — and both leave the amounts to the text beside
 * them, carrying the full statement in the accessible name and the tooltip.
 *
 * `FinanceGauge` is the KPI row's ring (shared.tsx's RingMeter: the kit has no radial meter): one
 * arc from 12 o'clock, filled to the ratio and capped at a full circle when spend is over the
 * budget; without a budget the track stands alone. `SpendMeter` is the spend tree's bar, which
 * carries its own percent.
 */
import { cn } from "@prismshadow/penguin-kit";
import { formatPercent } from "@prismshadow/penguin-web/internal";

import { budgetTone, type BudgetTone } from "./finance-tree";
import { BUDGET_FILL, BUDGET_INK, Hint, RingMeter } from "./shared";

export function FinanceGauge({
  ratio,
  label,
  size = 64,
}: {
  /** cost / budget; absent without a budget. */
  ratio?: number;
  /** The full statement ("$6.20 / $10 · 62%"), for the tooltip and screen readers. */
  label: string;
  size?: number;
}) {
  return <RingMeter ratio={ratio} tone={budgetTone(ratio)} size={size} label={label} />;
}

/**
 * The share of the track a fill needs before the percent can sit inside it. The widest label,
 * "100%" at the small text rung with its padding, is about 38px, and the bar is 80px wide in the
 * one column that draws it — so half the track holds the label, and below that there is room for
 * it to stand past the fill's end without leaving the track.
 */
const PERCENT_INSIDE_MIN = 50;

/** The percent's ink while it sits on a fill: each fill's own foreground token. */
const ON_FILL: Record<BudgetTone, string> = {
  muted: "text-foreground",
  success: "text-primary-foreground",
  attention: "text-warning-foreground",
  danger: "text-destructive-foreground",
};

/**
 * Spend against a budget as a bar with its percent drawn on it: the percent rides inside the
 * fill once the fill is wide enough to hold it, in the fill's own foreground, and just past the
 * fill's end on the track when it is not, so the number is never printed on a colour it cannot
 * be read against. Without a budget there is no percent to draw and the track stands empty.
 */
export function SpendMeter({
  ratio,
  label,
}: {
  /** cost / budget; absent without a budget. */
  ratio?: number;
  /** The full statement ("$41.00 / $100.00 · 41%"), for the tooltip and screen readers. */
  label: string;
}) {
  const tone = budgetTone(ratio);
  const width = ratio === undefined ? 0 : Math.min(100, Math.max(0, ratio * 100));
  const inside = width >= PERCENT_INSIDE_MIN;
  return (
    <Hint label={label}>
      <span
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(width)}
        className="relative block h-4 w-full overflow-hidden rounded-full bg-muted"
      >
        <span
          aria-hidden
          className={cn("absolute inset-y-0 left-0 rounded-full", BUDGET_FILL[tone])}
          style={{ width: `${width}%` }}
        />
        {ratio !== undefined && (
          <span
            aria-hidden
            className={cn(
              "absolute inset-y-0 flex items-center text-xs font-medium tabular-nums",
              inside ? cn("pr-1.5", ON_FILL[tone]) : cn("pl-1.5", BUDGET_INK[tone]),
            )}
            style={inside ? { right: `${100 - width}%` } : { left: `${width}%` }}
          >
            {formatPercent(ratio)}
          </span>
        )}
      </span>
    </Hint>
  );
}

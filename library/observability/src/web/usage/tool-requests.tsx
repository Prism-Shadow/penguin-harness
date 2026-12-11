/**
 * The Cost Center's "Tool requests" section: the requests plugins made for their tools (an image,
 * a transcription, a search) over the selected range. It opens with its own overview — how many
 * there were and what they cost in all — followed by one ruled line per purpose. The summary cards
 * at the top keep these requests inside their Requests and Cost figures but no longer break them
 * out; this section is the one place that does.
 *
 * A purpose is `<package>:<operation>`. A purpose the dictionary knows is named in words (s2t →
 * "Speech recognition"); any other shows its operation id. The row's tooltip always carries the
 * raw purpose, so the id stays one hover away for debugging.
 */
import type { UsageToolRow } from "@prismshadow/penguin-server/api";
import { S, formatMoney } from "@prismshadow/penguin-web/internal";

/**
 * A purpose as a row names it: the operation in words where the dictionary has it (else its id),
 * and the package it came from without its npm scope.
 */
export function toolPurposeLabel(purpose: string): { operation: string; source: string } {
  const cut = purpose.lastIndexOf(":");
  const named = S.usage.toolPurposes[purpose];
  if (cut <= 0) return { operation: named ?? purpose, source: "" };
  const pkg = purpose.slice(0, cut);
  return {
    operation: named ?? purpose.slice(cut + 1),
    source: pkg.slice(pkg.lastIndexOf("/") + 1),
  };
}

/** The range's tool requests in all: their count, their cost (null when none is priced), and whether some ran unpriced. */
export function toolTotals(tools: readonly UsageToolRow[]): {
  requests: number;
  cost: number | null;
  hasUncosted: boolean;
} {
  let requests = 0;
  let cost: number | null = null;
  let hasUncosted = false;
  for (const t of tools) {
    requests += t.requests;
    if (t.cost !== null) cost = (cost ?? 0) + t.cost;
    if (t.hasUncosted) hasUncosted = true;
  }
  return { requests, cost, hasUncosted };
}

/** One figure of the overview: its name above, the number below. */
function OverviewFigure({ label, value, sup }: { label: string; value: string; sup?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-gray-500 dark:text-gray-400">
        {label}
        {sup && <sup className="ml-px">*</sup>}
      </div>
      <div className="truncate font-mono text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100">
        {value}
      </div>
    </div>
  );
}

/** The section's body: the overview, then the requests by purpose, costliest first. */
export function ToolRequests({
  tools,
  currency,
}: {
  tools: readonly UsageToolRow[];
  currency: "USD" | "CNY";
}) {
  const totals = toolTotals(tools);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-x-8 gap-y-2">
        <OverviewFigure label={S.usage.requests} value={String(totals.requests)} />
        <OverviewFigure
          label={S.common.cost}
          value={formatMoney(totals.cost, currency)}
          sup={totals.hasUncosted}
        />
      </div>
      {/* Fixed layout: the two figures keep their width and the purpose takes the rest of the row. */}
      <table className="w-full table-fixed text-sm">
        <colgroup>
          <col />
          <col className="w-28" />
          <col className="w-32" />
        </colgroup>
        <thead>
          <tr className="text-left text-xs text-gray-500 dark:text-gray-400">
            <th className="pb-1 font-normal">{S.usage.toolColumn}</th>
            <th className="pb-1 text-right font-normal">{S.usage.requests}</th>
            <th className="pb-1 text-right font-normal">{S.common.cost}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {tools.map((t) => {
            const { operation, source } = toolPurposeLabel(t.purpose);
            return (
              <tr key={t.purpose} data-tooltip={t.purpose}>
                <td className="truncate py-1.5 pr-3">
                  <span className="text-gray-900 dark:text-gray-100">{operation}</span>
                  {source && (
                    <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">{source}</span>
                  )}
                </td>
                <td className="py-1.5 text-right font-mono tabular-nums">{t.requests}</td>
                <td className="py-1.5 text-right font-mono tabular-nums">
                  {formatMoney(t.cost, currency)}
                  {t.hasUncosted && <sup className="ml-px">*</sup>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

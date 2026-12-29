/**
 * The Cost Center's "Tool requests" section: the requests plugins made for their tools (an image,
 * a transcription, a search) over the selected range. It opens with its own overview — how many
 * there were and what they cost in all — followed by one ruled line per purpose. The summary
 * readings at the top keep these requests inside their Requests and Cost figures but no longer
 * break them out; this section is the one place that does.
 *
 * A purpose is `<package>:<operation>`. A purpose the dictionary knows is named in words (s2t →
 * "Speech recognition"); any other shows its operation id. The row's tooltip always carries the
 * raw purpose, so the id stays one hover away for debugging.
 */
import type { UsageToolRow } from "@prismshadow/penguin-server/api";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Truncate,
} from "@prismshadow/penguin-kit";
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
      <div className="text-xs text-muted-foreground">
        {label}
        {sup && <sup className="ml-px">*</sup>}
      </div>
      <div className="truncate text-sm font-semibold tabular-nums text-foreground">{value}</div>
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
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <OverviewFigure label={S.usage.requests} value={String(totals.requests)} />
        <OverviewFigure
          label={S.common.cost}
          value={formatMoney(totals.cost, currency)}
          sup={totals.hasUncosted}
        />
      </div>
      {/* Fixed layout: the two figures keep their width and the purpose takes the rest of the row. */}
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead>{S.usage.toolColumn}</TableHead>
            <TableHead className="w-20 text-end sm:w-28">{S.usage.requests}</TableHead>
            <TableHead className="w-24 text-end sm:w-32">{S.common.cost}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {tools.map((t) => {
            const { operation, source } = toolPurposeLabel(t.purpose);
            return (
              <TableRow key={t.purpose} data-tooltip={t.purpose}>
                <TableCell>
                  <span className="flex min-w-0 items-baseline gap-2">
                    <Truncate className="max-w-full min-w-0 shrink-0 text-foreground">
                      {operation}
                    </Truncate>
                    {source && (
                      <span className="min-w-0 truncate text-xs text-muted-foreground">
                        {source}
                      </span>
                    )}
                  </span>
                </TableCell>
                <TableCell className="text-end tabular-nums">{t.requests}</TableCell>
                <TableCell className="text-end tabular-nums">
                  {formatMoney(t.cost, currency)}
                  {t.hasUncosted && <sup className="ml-px">*</sup>}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {totals.hasUncosted && (
        <p className="text-sm text-muted-foreground">{S.usage.uncostedNote}</p>
      )}
    </div>
  );
}

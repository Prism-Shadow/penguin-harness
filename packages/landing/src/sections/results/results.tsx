/**
 * What the same tasks cost, and how well they were done: two suites, each product on the model it
 * is usually paired with (lib/benchmark-data.ts). Each suite is a table whose cells draw their own
 * bars, with the cost widest; the post behind the link holds the runs in full.
 */
import type { CSSProperties } from "react";
import { Link } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../../lib/strings";
import { COST_RESULTS_PATHS } from "../../lib/links";
import {
  CODE_BENCH,
  costMultiple,
  DATA_BENCH,
  formatPct,
  formatTokensM,
  formatUsd,
} from "../../lib/benchmark-data";
import type { BenchResult } from "../../lib/benchmark-data";
import { useArrival } from "../../lib/use-arrival";
import { HarnessLogo } from "../../components/harness-logo";
import { ArrowRightIcon } from "../../components/icons";
import { Section } from "../../components/section";
import "./results.css";

const oursOf = (rows: readonly BenchResult[]) => rows.find((row) => row.emphasized) ?? rows[0]!;
const multiples = [DATA_BENCH, CODE_BENCH].flatMap((rows) =>
  rows.filter((row) => row !== oursOf(rows)).map((row) => costMultiple(row, oursOf(rows))),
);

/** A figure over its bar. The label is the column's heading, where a phone has no columns. */
function Measure({
  label,
  value,
  share,
  note,
}: {
  label: string;
  value: string;
  share: number;
  note?: string;
}) {
  return (
    <td role="cell">
      <span className="results-value">
        <span className="results-label mr-auto text-xs text-gray-500 dark:text-gray-400">
          {label}
        </span>
        {note && (
          <span className="font-mono text-xs text-gray-500 md:order-last dark:text-gray-400">
            {note}
          </span>
        )}
        <span className="text-sm font-medium">{value}</span>
      </span>
      <span className="results-bar" style={{ "--share": share } as CSSProperties} />
    </td>
  );
}

function Suite({
  name,
  tasks,
  finding,
  rows,
}: {
  name: string;
  tasks: string;
  finding: string;
  rows: readonly BenchResult[];
}) {
  const T = S.results;
  const { ref, arrived } = useArrival<HTMLTableElement>();
  const most = (of: (row: BenchResult) => number) => Math.max(...rows.map(of));
  const [cost, tokens] = [most((row) => row.costUsd), most((row) => row.tokensM)];
  const ours = oursOf(rows);
  return (
    <table ref={ref} role="table" className="results block w-full" data-arrived={arrived}>
      <caption>
        <span className="text-lg font-semibold tracking-tight">{name}</span>
        <span className="text-sm text-gray-500 dark:text-gray-400">{tasks}</span>
        <span className="text-sm text-gray-600 md:ml-auto dark:text-gray-400">{finding}</span>
      </caption>
      <thead className="block text-xs text-gray-500 dark:text-gray-400">
        <tr role="row">
          <th role="columnheader">{T.product}</th>
          <th role="columnheader">{T.cost} ↓</th>
          <th role="columnheader">{T.accuracy} ↑</th>
          <th role="columnheader">{T.tokens} ↓</th>
        </tr>
      </thead>
      <tbody className="block">
        {rows.map((row) => (
          <tr key={row.framework} role="row" data-ours={row === ours}>
            <th role="rowheader" scope="row">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <HarnessLogo kind={row.kind} className="h-4 w-4 shrink-0" />
                {row.framework}
              </span>
              <span className="mt-0.5 block font-mono text-xs text-gray-500 dark:text-gray-400">
                {row.model}
              </span>
            </th>
            <Measure
              label={T.cost}
              value={formatUsd(row.costUsd)}
              share={row.costUsd / cost}
              note={row === ours ? undefined : `${costMultiple(row, ours)}×`}
            />
            <Measure
              label={T.accuracy}
              value={formatPct(row.accuracyPct)}
              share={row.accuracyPct / 100}
            />
            <Measure
              label={T.tokens}
              value={formatTokensM(row.tokensM)}
              share={row.tokensM / tokens}
            />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Results() {
  const T = S.results;
  const { locale } = useSiteLocale();
  return (
    <Section
      id="benchmark"
      aliases={["compare"]}
      title={T.title(Math.min(...multiples), Math.max(...multiples))}
      lead={T.lead}
    >
      <div className="grid gap-10">
        <Suite {...T.data} rows={DATA_BENCH} />
        <Suite {...T.code} rows={CODE_BENCH} />
      </div>
      <p className="mt-6 flex flex-wrap items-baseline gap-x-6 gap-y-2 text-sm leading-6 text-gray-500 dark:text-gray-400">
        <span className="max-w-3xl text-pretty">{T.method}</span>
        <Link
          to={COST_RESULTS_PATHS[locale]}
          className="inline-flex items-center gap-1.5 font-medium text-brand-700 hover:text-brand-600 md:ml-auto dark:text-brand-300 dark:hover:text-brand-200"
        >
          {T.all}
          <ArrowRightIcon className="h-3.5 w-3.5" />
        </Link>
      </p>
    </Section>
  );
}

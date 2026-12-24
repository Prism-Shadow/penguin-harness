/**
 * The list under the Cost Center's chart: what the range went to, most first, each row in the hue
 * its part has in the chart. Its bars share one scale, the first row's.
 */
import type { ReactNode } from "react";
import {
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Truncate,
  UsageBar,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

export interface RankedRow {
  key: string;
  name: string;
  /** The mark before the name: a model's logo, an Agent's picture. */
  mark?: ReactNode;
  /** The hue its part has in the chart. */
  color: string;
  /** What the rows are ranked by; its bar's length. */
  value: number;
  /** One figure for each of the list's columns, in their order. */
  figures: readonly string[];
}

/** Columns past the first figure from the end step under the name where the page is narrow. */
const NARROW_HIDDEN = "@max-2xl/main:hidden";

export function CostRanking({
  title,
  head,
  columns,
  rows,
}: {
  title: string;
  /** The first column's name. */
  head: string;
  columns: readonly string[];
  rows: readonly RankedRow[];
}) {
  const largest = Math.max(0, ...rows.map((row) => row.value));
  const last = columns.length - 1;
  return (
    <Section>
      <SectionHeader>
        <SectionTitle>{title}</SectionTitle>
      </SectionHeader>
      <SectionContent>
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead>{head}</TableHead>
              <TableHead className="w-1/4">
                <span className="sr-only">{S.usage.share}</span>
              </TableHead>
              {columns.map((column, i) => (
                <TableHead
                  key={column}
                  className={i === last ? "w-24 text-end" : `w-24 text-end ${NARROW_HIDDEN}`}
                >
                  {column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell>
                  <span className="flex min-w-0 items-center gap-2">
                    {row.mark}
                    <Truncate className="min-w-0">{row.name}</Truncate>
                  </span>
                  <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums @2xl/main:hidden">
                    {columns.slice(0, last).map((column, i) => (
                      <span key={column}>
                        {column} {row.figures[i]}
                      </span>
                    ))}
                  </span>
                </TableCell>
                <TableCell>
                  <UsageBar
                    size="sm"
                    label={row.name}
                    max={largest}
                    items={[
                      {
                        key: row.key,
                        label: S.usage.share,
                        value: row.value,
                        display: row.figures[last],
                        color: row.color,
                      },
                    ]}
                  />
                </TableCell>
                {row.figures.map((figure, i) => (
                  <TableCell
                    key={columns[i]}
                    className={
                      i === last
                        ? "text-end tabular-nums"
                        : `text-end text-muted-foreground tabular-nums ${NARROW_HIDDEN}`
                    }
                  >
                    {figure}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </SectionContent>
    </Section>
  );
}

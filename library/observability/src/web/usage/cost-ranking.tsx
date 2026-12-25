/**
 * The list under the Cost Center's chart: what the range went to, most first, each row in the hue
 * its part has in the chart. Its bars share one scale, the first row's.
 */
import { Fragment, type ReactNode } from "react";
import {
  ChartSwatch,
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
  /** It is one of those the chart draws together. */
  rest?: boolean;
  /** What the rows are ranked by; its bar's length. */
  value: number;
  /** One figure for each of the list's columns, in their order; empty where it has none. */
  figures: readonly string[];
}

/** Columns past the first figure from the end step under the name where the page is narrow. */
const NARROW_HIDDEN = "@max-4xl/main:hidden";

/** On the name's line, not in the middle of the row: a row gets its second line back and loses it as
 * the sidebar folds, and its figures would go half a line up or down with that. By the top and not by
 * the baseline, which is the lower edge of the picture before a name. */
const FIGURE = "text-end align-top tabular-nums";

export function CostRanking({
  title,
  head,
  columns,
  rows,
  restLabel,
}: {
  title: string;
  /** The first column's name. */
  head: string;
  columns: readonly string[];
  rows: readonly RankedRow[];
  /** What the chart calls those it draws together: a line of its own stands before their rows. */
  restLabel?: string;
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
            {rows.map((row, at) => (
              <Fragment key={row.key}>
                {row.rest && !rows[at - 1]?.rest && (
                  <TableRow>
                    {/* A cell for each column, not one colSpan: that would keep the room of the
                        columns a narrow page hides. */}
                    <TableCell className="text-muted-foreground">
                      <span className="flex items-center gap-2">
                        <ChartSwatch color={row.color} />
                        {restLabel}
                      </span>
                    </TableCell>
                    <TableCell />
                    {columns.map((column, i) => (
                      <TableCell key={column} className={i === last ? undefined : NARROW_HIDDEN} />
                    ))}
                  </TableRow>
                )}
                <TableRow>
                  <TableCell className="align-top">
                    <span className="flex min-w-0 items-center gap-2">
                      {row.mark}
                      {/* Two versions of a model often differ in the last characters only. */}
                      <Truncate position="middle" tail={8} className="min-w-0">
                        {row.name}
                      </Truncate>
                    </span>
                    {row.figures.slice(0, last).some(Boolean) && (
                      <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums @4xl/main:hidden">
                        {columns.slice(0, last).map(
                          (column, i) =>
                            row.figures[i] && (
                              <span key={column}>
                                {column} {row.figures[i]}
                              </span>
                            ),
                        )}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="align-top">
                    <div className="flex h-lh flex-col justify-center">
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
                    </div>
                  </TableCell>
                  {row.figures.map((figure, i) => (
                    <TableCell
                      key={columns[i]}
                      className={
                        i === last ? FIGURE : `${FIGURE} text-muted-foreground ${NARROW_HIDDEN}`
                      }
                    >
                      {figure}
                    </TableCell>
                  ))}
                </TableRow>
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </SectionContent>
    </Section>
  );
}

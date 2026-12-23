/**
 * A chart written in a reply: a plate with its name, the plot, its legend, and its numbers one
 * press away. The plot is the package's own chart of that kind, so every theme draws it as it
 * draws its other charts; this module only maps the reply's data onto it.
 *
 * The plot keeps one height from its first reading on, so nothing under it moves while the rest
 * arrives. Its values are read by pointing, by touch, and with the arrow keys; for a screen reader
 * the table is always there, folded away or not.
 */
import { useId, useState } from "react";
import { formatFigure } from "@prismshadow/floe";
import type { FloeChartProps } from "@prismshadow/floe";
import { BarChart } from "../../charts/cartesian/bar-chart";
import { LineChart } from "../../charts/cartesian/line-chart";
import { useChartWidth } from "../../charts/chart-frame/chart-frame";
import { PieChart } from "../../charts/pie-chart/pie-chart";
import { ScatterChart } from "../../charts/scatter-chart/scatter-chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../data/table/table";
import { Button } from "../../actions/button/button";
import { Evidence, hasEvidence } from "./evidence";
import { useFloeHost, useFloeStrings } from "./host";
import { Plate } from "./plate";

const HEIGHT = 220;
const DONUT = 168;
const AXIS_FONT = 12;

export function Chart(props: FloeChartProps & { busy?: boolean }) {
  const t = useFloeStrings();
  const [open, setOpen] = useState(false);
  const tableId = useId();
  const { title, busy = false } = props;
  const toggle = (
    <Button
      variant="ghost"
      size="sm"
      aria-expanded={open}
      aria-controls={tableId}
      className="ml-auto"
      onClick={() => setOpen((was) => !was)}
    >
      {open ? t.hideTable : t.showTable}
    </Button>
  );
  // Beside the title where there is one; an untitled chart does not open with a row for a button.
  const evidence = hasEvidence(props) ? <Evidence {...props} /> : undefined;
  const slots =
    title !== undefined
      ? { title, aside: toggle, ...(evidence !== undefined ? { foot: evidence } : {}) }
      : {
          label: t.chart,
          foot: (
            <>
              {evidence}
              {toggle}
            </>
          ),
        };
  return (
    <Plate kind="Chart" {...slots} busy={busy}>
      <Plot {...props} />
      <div id={tableId} className={open ? "" : "sr-only"}>
        <ChartTable {...props} />
      </div>
    </Plate>
  );
}

function Plot(props: FloeChartProps) {
  const { kind, title, x, series, xLabel, yLabel, min, max, stacked, labels } = props;
  const t = useFloeStrings();
  const { lang } = useFloeHost();
  const [ref, width] = useChartWidth();
  const fmt = (value: number) => formatFigure(value, props, lang);
  const label = `${title ?? t.chart}. ${t.chartKeys}`;
  const captions = {
    ...(xLabel !== undefined ? { x: xLabel } : {}),
    ...(yLabel !== undefined ? { y: yLabel } : {}),
  };
  const bounds = {
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
  };
  if (kind === "donut") {
    return (
      <PieChart
        donut
        size={DONUT}
        slices={x.map((name, i) => ({ label: String(name), value: series[0]?.values[i] ?? 0 }))}
        fmtValue={fmt}
        label={title ?? t.chart}
      />
    );
  }
  const drawn = series.map((s) => ({ label: s.name, values: s.values }));
  const common = {
    width,
    height: HEIGHT,
    fmtValue: fmt,
    label,
    captions,
    axisFont: AXIS_FONT,
    ...bounds,
  };
  const categories = x.map(String);
  return (
    <div ref={ref} style={{ minHeight: HEIGHT }}>
      {width > 0 &&
        (kind === "scatter" ? (
          <ScatterChart
            {...common}
            series={series.map((s) => ({
              label: s.name,
              points: x.flatMap((at, i): [number, number][] => {
                const value = s.values[i];
                return typeof at === "number" && typeof value === "number" ? [[at, value]] : [];
              }),
            }))}
            fmtX={(value) => formatFigure(value, {}, lang)}
            fmtY={fmt}
            pointBubble={(s, k) => {
              // `points` leaves out the entries with no reading, so step over them again here.
              const read = x.flatMap((at, i) =>
                typeof at === "number" && typeof series[s]?.values[i] === "number" ? [i] : [],
              );
              const i = read[k] ?? 0;
              const name = labels?.[i];
              return (
                <>
                  {name !== undefined && <div className="font-medium">{name}</div>}
                  <div className="tabular-nums">
                    {xLabel ?? "x"}: {formatFigure(x[i] ?? "", {}, lang)}
                  </div>
                  <div className="tabular-nums">
                    {yLabel ?? series[s]?.name}: {fmt(series[s]?.values[i] ?? 0)}
                  </div>
                </>
              );
            }}
          />
        ) : kind === "bar" ? (
          <BarChart
            {...common}
            categories={categories}
            series={drawn}
            stacked={stacked}
            inspectable
          />
        ) : (
          <LineChart
            {...common}
            categories={categories}
            series={drawn}
            area={kind === "area"}
            stacked={kind === "area" && stacked}
            inspectable
          />
        ))}
    </div>
  );
}

function ChartTable(props: FloeChartProps) {
  const t = useFloeStrings();
  const { lang } = useFloeHost();
  const { title, x, series, xLabel, labels, kind } = props;
  const named = kind === "scatter" && labels !== undefined;
  return (
    <Table size="sm" framed={false} caption={title ?? t.chart} className="floe-table">
      <TableHead>
        {named && <TableHeaderCell>{t.item}</TableHeaderCell>}
        <TableHeaderCell>{xLabel ?? (named ? "x" : t.item)}</TableHeaderCell>
        {series.map((s, i) => (
          <TableHeaderCell key={i} align="right">
            {s.name || t.value}
          </TableHeaderCell>
        ))}
      </TableHead>
      <TableBody>
        {x.map((name, i) => (
          <TableRow key={i}>
            {named && <TableCell>{labels[i]}</TableCell>}
            <TableCell>{String(name)}</TableCell>
            {series.map((s, k) => {
              const value = s.values[i];
              return (
                <TableCell key={k} numeric>
                  {typeof value === "number" ? formatFigure(value, props, lang) : t.noReading}
                </TableCell>
              );
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * The plots of the chart card, on the kit's Chart. Loaded when the first chart is drawn: most
 * replies hold none. One series takes the first chart colour, several the colours for kinds, and
 * every figure prints with its unit in the tooltip while the axes name the unit once.
 */
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  Scatter,
  ScatterChart,
  XAxis,
  YAxis,
} from "recharts";
import type { A2uiChart, A2uiLang } from "@prismshadow/a2ui";
import { formatNumber, formatValue } from "@prismshadow/a2ui";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  UsageBar,
  UsageBarLegend,
  type ChartConfig,
} from "@prismshadow/penguin-kit";
import { axisName, sharePercent } from "./chart-words";

export interface ChartPlotProps {
  spec: A2uiChart;
  lang: A2uiLang;
  /** What a screen reader hears instead of the picture. */
  label: string;
  height: number;
}

const keyOf = (i: number) => `s${i}`;
const colorOf = (i: number, count: number) =>
  count === 1 ? "var(--chart-1)" : `var(--kind-${(i % 7) + 1})`;

/** The plot under the name of its upright axis. */
function Named({ y, children }: { y?: string; children: React.ReactNode }) {
  return (
    <div className="text-xs text-muted-foreground">
      {y !== undefined && <div className="pb-2">{y}</div>}
      {children}
    </div>
  );
}

/** The lower axis with its name under its ticks; `bare` leaves the ticks out. */
const lowerAxis = (name: string | undefined, bare = false) => ({
  tickMargin: 8,
  height: (bare ? 4 : 30) + (name === undefined ? 0 : 18),
  ...(bare ? { tick: false } : {}),
  ...(name === undefined
    ? {}
    : {
        label: {
          value: name,
          position: "insideBottom" as const,
          offset: 0,
          fill: "var(--muted-foreground)",
        },
      }),
});

function Shares({ spec, lang, label, height }: ChartPlotProps) {
  const values = spec.series?.[0]?.values ?? [];
  const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const items = (spec.categories ?? []).map((name, i) => {
    const value = values[i] ?? 0;
    const shown = formatValue(value, spec.yUnit, lang, spec.decimals);
    return {
      key: keyOf(i),
      label: name,
      value,
      display: `${shown} · ${sharePercent(value, total, lang)}`,
      color: i < 7 ? `var(--kind-${i + 1})` : "var(--muted-foreground)",
    };
  });
  return (
    <div className="flex flex-wrap items-center gap-6">
      <ChartContainer
        role="img"
        aria-label={label}
        config={{}}
        className="aspect-square shrink-0"
        style={{ height }}
      >
        <PieChart>
          <Pie
            data={items}
            dataKey="value"
            nameKey="label"
            innerRadius={spec.donut === true ? "62%" : 0}
            outerRadius="100%"
            startAngle={90}
            endAngle={-270}
            stroke="var(--card)"
            strokeWidth={2}
            isAnimationActive={false}
          >
            {items.map((item) => (
              <Cell key={item.key} fill={item.color} />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
      <UsageBar label={label} items={items} className="min-w-40 flex-1">
        <UsageBarLegend showEmpty className="flex-col" />
      </UsageBar>
    </div>
  );
}

function Points({ spec, lang, label, height }: ChartPlotProps) {
  const series = spec.series ?? [];
  const config: ChartConfig = Object.fromEntries(
    series.map((one, i) => [keyOf(i), { label: one.label, color: colorOf(i, series.length) }]),
  );
  return (
    <Named y={axisName(spec.yLabel, spec.yUnit, lang)}>
      <ChartContainer
        role="group"
        aria-label={label}
        config={config}
        className="aspect-auto w-full"
        style={{ height }}
      >
        <ScatterChart margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid />
          <XAxis
            type="number"
            dataKey="x"
            tickLine={false}
            axisLine={false}
            {...lowerAxis(axisName(spec.xLabel, spec.xUnit, lang))}
            tickFormatter={(v: number) => formatNumber(v, lang)}
          />
          <YAxis
            type="number"
            dataKey="y"
            width="auto"
            domain={[spec.min ?? "auto", spec.max ?? "auto"]}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => formatNumber(v, lang)}
          />
          <ChartTooltip
            cursor={false}
            content={
              <ChartTooltipContent
                hideLabel
                formatter={(value, name) => (
                  <span className="tabular-nums">
                    {formatValue(
                      Number(value),
                      name === "x" ? spec.xUnit : spec.yUnit,
                      lang,
                      name === "x" ? undefined : spec.decimals,
                    )}
                  </span>
                )}
              />
            }
          />
          {series.map((one, i) => (
            <Scatter
              key={one.label}
              name={keyOf(i)}
              data={(one.points ?? []).map(([x, y]) => ({ x, y }))}
              fill={colorOf(i, series.length)}
              isAnimationActive={false}
            />
          ))}
          {series.length > 1 && (
            <ChartLegend content={<ChartLegendContent nameKey="value" className="flex-wrap" />} />
          )}
        </ScatterChart>
      </ChartContainer>
    </Named>
  );
}

function Bars({ spec, lang, label, height }: ChartPlotProps) {
  const series = spec.series ?? [];
  const count = series.length;
  const histogram = spec.kind === "histogram";
  const lying = spec.kind === "bar" && spec.horizontal === true;
  const stacked = spec.stacked === true && (spec.kind === "bar" || spec.kind === "area");
  const edges = spec.edges ?? [];
  const names = histogram
    ? edges
        .slice(1)
        .map((high, i) => `${formatNumber(edges[i]!, lang)}–${formatNumber(high, lang)}`)
    : (spec.categories ?? []);
  const rows = names.map((name, c) => ({
    name,
    ...Object.fromEntries(series.map((one, i) => [keyOf(i), one.values?.[c] ?? null])),
  }));
  const config: ChartConfig = Object.fromEntries(
    series.map((one, i) => [keyOf(i), { label: one.label, color: colorOf(i, count) }]),
  );
  const below = series.some((one) =>
    (one.values ?? []).some((value) => value !== null && value < 0),
  );
  const figures = {
    type: "number" as const,
    domain: [spec.min ?? (below ? "auto" : 0), spec.max ?? "auto"] as [
      number | "auto",
      number | "auto",
    ],
    tickLine: false,
    axisLine: false,
    tickFormatter: (v: number) => formatNumber(v, lang),
  };
  const categories = {
    type: "category" as const,
    dataKey: "name",
    tickLine: false,
    axisLine: false,
  };
  const lines = spec.kind === "line" || spec.kind === "area";
  const Plot = lines ? ComposedChart : BarChart;
  const dot = names.length <= 40 ? { r: 2.5, strokeWidth: 0, fillOpacity: 1 } : false;
  const marks = series.map((one, i) => {
    const color = colorOf(i, count);
    const shared = {
      key: one.label,
      dataKey: keyOf(i),
      name: keyOf(i),
      isAnimationActive: false,
      ...(stacked ? { stackId: "all" } : {}),
    };
    const { key, ...props } = shared;
    if (spec.kind === "line")
      return (
        <Line
          key={key}
          {...props}
          type="linear"
          stroke={color}
          strokeWidth={2}
          dot={dot && { ...dot, fill: color }}
        />
      );
    if (spec.kind === "area")
      return (
        <Area
          key={key}
          {...props}
          type="linear"
          stroke={color}
          strokeWidth={2}
          fill={color}
          fillOpacity={stacked ? 0.35 : 0.12}
          dot={dot && { ...dot, fill: color }}
        />
      );
    return (
      <Bar
        key={key}
        {...props}
        fill={color}
        radius={stacked || histogram ? 0 : lying ? [0, 4, 4, 0] : [4, 4, 0, 0]}
        maxBarSize={histogram ? undefined : 36}
      />
    );
  });
  const valueName = axisName(spec.yLabel, spec.yUnit, lang);
  const placeName = axisName(spec.xLabel, histogram ? spec.xUnit : undefined, lang);
  return (
    <Named y={lying ? placeName : valueName}>
      <ChartContainer
        role="group"
        aria-label={label}
        config={config}
        className="aspect-auto w-full"
        style={{ height }}
      >
        <Plot
          accessibilityLayer
          data={rows}
          layout={lying ? "vertical" : "horizontal"}
          margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
          {...(histogram ? { barCategoryGap: 1 } : { barGap: 2, barCategoryGap: "24%" })}
        >
          <CartesianGrid vertical={lying} horizontal={!lying} />
          {lying ? (
            <>
              <XAxis {...figures} {...lowerAxis(valueName)} />
              <YAxis {...categories} width="auto" />
            </>
          ) : (
            <>
              <XAxis
                {...categories}
                {...lowerAxis(
                  placeName,
                  names.every((name) => name === ""),
                )}
                minTickGap={12}
                interval="equidistantPreserveStart"
              />
              <YAxis {...figures} width="auto" />
            </>
          )}
          <ChartTooltip
            cursor={lines ? { stroke: "var(--border)" } : undefined}
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => {
                  const name = String(payload[0]?.payload?.name ?? "");
                  return histogram && spec.xUnit !== undefined ? `${name} ${spec.xUnit}` : name;
                }}
                valueFormatter={(value) =>
                  formatValue(Number(value), spec.yUnit, lang, spec.decimals)
                }
              />
            }
          />
          {marks}
          {count > 1 && <ChartLegend content={<ChartLegendContent className="flex-wrap" />} />}
        </Plot>
      </ChartContainer>
    </Named>
  );
}

export default function ChartPlot(props: ChartPlotProps) {
  if (props.spec.kind === "pie") return <Shares {...props} />;
  if (props.spec.kind === "scatter") return <Points {...props} />;
  return <Bars {...props} />;
}

/**
 * A chart's data in one shape. An author writes `x` and `series`, or rows in `data` with the
 * column names, or one plain list of numbers; all of them become `x` + `series[].values`.
 */
import type { AttrReader } from "./attr-reader.js";
import { toNumber, toText } from "./functions.js";
import type {
  FloeChartKind,
  FloeChartProps,
  FloeChartSeries,
  FloeElement,
  FloeValue,
} from "./types.js";

const KINDS: Readonly<Record<string, FloeChartKind>> = {
  line: "line",
  bar: "bar",
  area: "area",
  scatter: "scatter",
  donut: "donut",
  column: "bar",
  pie: "donut",
  doughnut: "donut",
};

const MAX_POINTS = 1000;
const MAX_SERIES = 12;

type Row = Readonly<Record<string, FloeValue>>;
type Data = Pick<FloeChartProps, "x" | "series" | "labels">;

const isRow = (value: FloeValue | undefined): value is Row =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isList = (value: FloeValue | undefined): value is readonly FloeValue[] =>
  Array.isArray(value);
const isNumeric = (value: FloeValue | undefined): boolean => toNumber(value) !== null;

/** Null while there is nothing to draw; what is missing is then in the reader's issues. */
export function chartProps(
  read: AttrReader,
  element: FloeElement,
): Omit<
  FloeChartProps,
  keyof import("./types.js").FloeFigure | keyof import("./types.js").FloeEvidence
> | null {
  const kind = read.oneOf("kind", KINDS, "type") ?? "line";
  const { title } = read.text("title", "title", "label");
  const written = {
    x: read.value("x", "categories"),
    y: read.value("y", "values"),
    series: read.value("series"),
    data: read.value("data", "rows"),
    labels: read.value("labels"),
  };
  const data = isList(written.data)
    ? fromRows(written.data, written, kind)
    : fromLists(written, title ?? "");
  const common = {
    kind,
    ...(title !== undefined ? { title } : {}),
    ...read.text("xLabel", "xLabel"),
    ...read.text("yLabel", "yLabel"),
    stacked: read.flag("stacked"),
    ...limits(read),
  };
  if (data === null || data.series.length === 0 || data.x.length === 0) {
    if (element.tagDone) {
      read.missing("series", 'x={["Jan", "Feb"]} series={[{name: "Sales", values: [120, 150]}]}');
    }
    return null;
  }
  return { ...common, ...tidy(read, data, kind) };
}

function limits(read: AttrReader): { min?: number; max?: number } {
  const min = read.number("min", "yMin");
  const max = read.number("max", "yMax");
  return { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) };
}

/** `x={[…]} series={[{name, values}]}`, and its shorter forms. */
function fromLists(
  written: {
    x?: FloeValue;
    y?: FloeValue;
    series?: FloeValue;
    labels?: FloeValue;
    data?: FloeValue;
  },
  title: string,
): Data | null {
  const one = isList(written.y) && !written.y.some(isRow) ? written.y : null;
  let series: FloeChartSeries[] = [];
  if (isList(written.series)) {
    if (written.series.every((item) => !isRow(item) && !isList(item))) {
      series = [{ name: title, values: written.series.map(toNumber) }];
    } else {
      series = written.series.filter(isRow).map((item, i) => ({
        name: nameOf(item) || String(i + 1),
        values: valuesOf(item),
      }));
    }
  } else if (isRow(written.series)) {
    series = Object.entries(written.series)
      .filter(([, values]) => isList(values))
      .map(([name, values]) => ({ name, values: (values as readonly FloeValue[]).map(toNumber) }));
  } else if (one !== null) {
    series = [{ name: title, values: one.map(toNumber) }];
  } else if (isRow(written.data)) {
    // `data={{Rent: 1200, Food: 400}}`
    const entries = Object.entries(written.data).filter(([, value]) => isNumeric(value));
    return {
      x: entries.map(([name]) => name),
      series: [{ name: title, values: entries.map(([, value]) => toNumber(value)) }],
    };
  }
  if (series.length === 0) return null;
  const x = isList(written.x) ? written.x : isList(written.labels) ? written.labels : null;
  const longest = Math.max(...series.map(({ values }) => values.length));
  return {
    x: x?.map(asX) ?? Array.from({ length: longest }, (_, i) => i + 1),
    series,
    ...(isList(written.x) && isList(written.labels) ? { labels: written.labels.map(toText) } : {}),
  };
}

const nameOf = (item: Row): string =>
  toText(item.name ?? item.label ?? item.title ?? item.key ?? null);

const valuesOf = (item: Row): (number | null)[] => {
  const values = item.values ?? item.data ?? item.y ?? null;
  return isList(values) ? values.map(toNumber) : [];
};

const asX = (value: FloeValue): string | number =>
  typeof value === "number" ? value : toText(value);

/** `data={[{month: "Jan", sales: 3}]} x="month" y="sales"`; what is not named is read off the rows. */
function fromRows(
  data: readonly FloeValue[],
  written: { x?: FloeValue; y?: FloeValue; series?: FloeValue; labels?: FloeValue },
  kind: FloeChartKind,
): Data | null {
  if (data.length > 0 && data.every((item) => !isRow(item) && !isList(item))) {
    return fromLists({ x: written.x ?? written.labels ?? null, series: data }, "");
  }
  const rows: Row[] = data.map((item) =>
    isRow(item)
      ? item
      : isList(item)
        ? Object.fromEntries(
            item.map((value, i) => [i === 0 ? "x" : i === 1 ? "y" : `y${i}`, value]),
          )
        : {},
  );
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const numeric = columns.filter((column) => rows.some((row) => isNumeric(row[column])));
  const words = columns.filter((column) =>
    rows.some((row) => typeof row[column] === "string" && !isNumeric(row[column])),
  );
  const named =
    typeof written.x === "string" && columns.includes(written.x) ? written.x : undefined;
  const xColumn = named ?? (kind === "scatter" ? numeric[0] : (words[0] ?? columns[0]));
  if (xColumn === undefined) return null;
  const asked = seriesColumns(written).filter(({ column }) => columns.includes(column));
  const series =
    asked.length > 0
      ? asked
      : numeric.filter((column) => column !== xColumn).map((column) => ({ column, name: column }));
  const label = kind === "scatter" ? words.find((column) => column !== xColumn) : undefined;
  return {
    x: rows.map((row) => asX(row[xColumn] ?? null)),
    series: series.map(({ column, name }) => ({
      name,
      values: rows.map((row) => toNumber(row[column])),
    })),
    ...(label !== undefined ? { labels: rows.map((row) => toText(row[label])) } : {}),
  };
}

function seriesColumns(written: {
  y?: FloeValue;
  series?: FloeValue;
}): { column: string; name: string }[] {
  const items = [written.y, written.series].flatMap((value) =>
    isList(value) ? value : value === undefined ? [] : [value],
  );
  return items.flatMap((item) => {
    if (typeof item === "string") return [{ column: item, name: item }];
    if (!isRow(item)) return [];
    const column = toText(item.key ?? item.dataKey ?? item.column ?? item.y ?? item.name ?? null);
    return column === "" ? [] : [{ column, name: toText(item.name ?? item.label ?? column) }];
  });
}

/** One precision for the whole chart, so its figures line up; none when they are all whole. */
export function commonDigits(
  chart: Pick<FloeChartProps, "series">,
  format?: string,
): { digits?: number } {
  const values = chart.series
    .flatMap((series) => series.values)
    .filter((value) => value !== null)
    .map((value) => (format === "ratio" ? Number((value * 100).toPrecision(12)) : value));
  if (values.every(Number.isInteger)) return {};
  const largest = Math.max(...values.map(Math.abs));
  if (largest >= 1000) return { digits: 0 };
  const written = Math.max(...values.map((value) => (String(value).split(".")[1] ?? "").length));
  return { digits: Math.min(written, largest >= 100 ? 1 : largest >= 1 ? 2 : 4) };
}

/** Every series as long as `x`, and only what the kind can draw. */
function tidy(read: AttrReader, data: Data, kind: FloeChartKind): Data {
  let { x, series } = data;
  const { labels } = data;
  const uneven = series.find(({ values }) => values.length !== x.length);
  if (uneven !== undefined) {
    // One that ends early is a record next to a forecast, or a value forgotten: drawn, and said.
    const long = uneven.values.length > x.length;
    read.problem(
      "uneven_series",
      `"${uneven.name}" has ${uneven.values.length} values for ${x.length} entries of \`x\`; ${
        long ? "the ones past the end are not drawn" : "the rest of its line is empty"
      }`,
      long ? "error" : "warning",
    );
  }
  if (series.length > MAX_SERIES || x.length > MAX_POINTS) {
    read.problem(
      "too_much_data",
      `a Chart draws at most ${MAX_SERIES} series of ${MAX_POINTS} points`,
      "warning",
    );
  }
  if (kind === "donut" && series.length > 1) {
    read.problem(
      "one_series",
      "a donut has one series; use a bar chart to compare several",
      "warning",
    );
    series = series.slice(0, 1);
  }
  x = x.slice(0, MAX_POINTS);
  series = series.slice(0, MAX_SERIES).map(({ name, values }) => ({
    name,
    values: x.map((_, i) => values[i] ?? null),
  }));
  if (kind !== "scatter") return { x, series };
  const kept = x.flatMap((value, i) => (toNumber(value) === null ? [] : [i]));
  if (kept.length < x.length) {
    read.problem("bad_value", "a scatter's `x` is a list of numbers");
  }
  return {
    x: kept.map((i) => toNumber(x[i])!),
    series: series.map(({ name, values }) => ({
      name,
      values: kept.map((i) => values[i] ?? null),
    })),
    ...(labels !== undefined ? { labels: kept.map((i) => labels[i] ?? "") } : {}),
  };
}

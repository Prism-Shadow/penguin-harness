/** A chart in words: its axes' names, and what a screen reader hears in the picture's place. */
import { formatNumber, formatValue, seriesExtent } from "@prismshadow/a2ui";
import type { A2uiChart, A2uiLang } from "@prismshadow/a2ui";
import type { S } from "../lib/strings";

type Words = (typeof S)["chat"]["a2ui"];

/** "Latency (ms)"; the unit alone when the axis has no name, nothing without either. */
export function axisName(label: string | undefined, unit: string | undefined, lang: A2uiLang) {
  if (label === undefined || unit === undefined) return label ?? unit;
  return lang === "zh" ? `${label}（${unit}）` : `${label} (${unit})`;
}

/** The name of the upright axis: what lying bars stand for, else what is measured. */
export function uprightName(spec: A2uiChart, lang: A2uiLang) {
  if (spec.kind === "pie") return undefined;
  if (spec.kind === "bar" && spec.horizontal === true) return spec.xLabel;
  return axisName(spec.yLabel, spec.yUnit, lang);
}

/** "0–10 ms", or the one value when the two ends meet. */
export function span(
  min: number,
  max: number,
  unit: string | undefined,
  lang: A2uiLang,
  decimals?: number,
): string {
  if (min === max) return formatValue(min, unit, lang, decimals);
  return `${formatNumber(min, lang, decimals)}–${formatValue(max, unit, lang, decimals)}`;
}

/** A share of a whole as a whole percentage ("38%"), a sliver as "<1%". */
export function sharePercent(value: number, total: number, lang: A2uiLang): string {
  const percent = total > 0 ? (value / total) * 100 : 0;
  return percent > 0 && percent < 0.5 ? "<1%" : `${formatNumber(Math.round(percent), lang)}%`;
}

/** The chart's kind and title, how much it holds, then each part's share or each series' range. */
export function chartSummary(spec: A2uiChart, words: Words): string {
  const { lang } = words;
  const zh = lang === "zh";
  const comma = zh ? "，" : ", ";
  const colon = zh ? "：" : ": ";
  const stop = zh ? "。" : ". ";
  const head = [words.chartKind[spec.kind], spec.title].filter(Boolean).join(colon);
  const series = spec.series ?? [];
  const range = (values: readonly (number | null)[], unit: string | undefined) => {
    const extent = seriesExtent(values);
    return extent === undefined ? "" : span(extent.min, extent.max, unit, lang, spec.decimals);
  };
  const names = spec.categories ?? [];
  const counts: string[] = [];
  let parts: string[];
  if (spec.kind === "pie") {
    const values = series[0]?.values ?? [];
    const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
    counts.push(words.categories(names.length));
    parts = names.map((name, i) => `${name} ${sharePercent(values[i] ?? 0, total, lang)}`);
  } else if (spec.kind === "scatter") {
    counts.push(words.seriesCount(series.length));
    parts = series.map(({ label, points = [] }) => {
      const x = range(
        points.map((point) => point[0]),
        spec.xUnit,
      );
      const y = range(
        points.map((point) => point[1]),
        spec.yUnit,
      );
      return `${label} x ${x} y ${y}`;
    });
  } else {
    const edges = spec.edges ?? [];
    counts.push(words.categories(spec.kind === "histogram" ? edges.length - 1 : names.length));
    if (spec.kind !== "histogram") counts.push(words.seriesCount(series.length));
    else if (edges.length > 0) counts.push(span(edges[0]!, edges.at(-1)!, spec.xUnit, lang));
    parts = series.map((one) => `${one.label} ${range(one.values ?? [], spec.yUnit)}`);
  }
  return `${head}${stop}${counts.join(comma)}${colon}${parts.join(comma)}`.trim();
}

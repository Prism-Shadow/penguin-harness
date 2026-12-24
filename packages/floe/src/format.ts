/**
 * How a figure is written, the same in every renderer and in the text fallback: `Intl` in the
 * reply's language, the currency by its everyday sign, and a true minus sign.
 */
import type { FloeFigure, FloeLang } from "./types.js";

export const localeOf = (lang: FloeLang): string => (lang === "zh" ? "zh-CN" : "en-US");

/** A dash for a figure that is not known: unknown is never shown as zero. */
export const UNKNOWN = "—";

const cache = new Map<string, Intl.NumberFormat | null>();

function numberFormat(lang: FloeLang, options: Intl.NumberFormatOptions): Intl.NumberFormat | null {
  const key = `${lang}${JSON.stringify(options)}`;
  let format = cache.get(key);
  if (format === undefined) {
    try {
      format = new Intl.NumberFormat(localeOf(lang), options);
    } catch {
      format = null;
    }
    cache.set(key, format);
  }
  return format;
}

const CURRENCY = /^[a-z]{3}$/i;

let currencies: ReadonlySet<string> | undefined;
const isCurrency = (code: string): boolean => {
  currencies ??= new Set(Intl.supportedValuesOf("currency"));
  return CURRENCY.test(code) && currencies.has(code.toUpperCase());
};

/** Whether a `format` is one `formatFigure` knows. */
export const isFormat = (format: string): boolean =>
  ["number", "compact", "percent", "ratio"].includes(format) || isCurrency(format);

/** Text stays as written; null is a dash. */
export function formatFigure(
  value: number | string | null,
  figure: FloeFigure,
  lang: FloeLang,
): string {
  if (value === null) return UNKNOWN;
  if (typeof value === "string") {
    return figure.unit !== undefined ? withUnit(value, figure.unit) : value;
  }
  const { format = "number", digits, unit } = figure;
  // -0 and a rounding residue read as 0.
  const number = Number((format === "ratio" ? value * 100 : value).toPrecision(12)) + 0;
  const options: Intl.NumberFormatOptions = {};
  if (digits !== undefined) {
    options.minimumFractionDigits = digits;
    options.maximumFractionDigits = digits;
  }
  if (isCurrency(format)) {
    options.style = "currency";
    options.currency = format.toUpperCase();
    options.currencyDisplay = "narrowSymbol";
    // A whole amount carries no cents, unless the author asked for them.
    if (digits === undefined && Number.isInteger(number)) options.maximumFractionDigits = 0;
  } else if (format === "compact") {
    options.notation = "compact";
    options.maximumFractionDigits = digits ?? 1;
  } else if (digits === undefined) {
    options.maximumFractionDigits = Math.abs(number) > 0 && Math.abs(number) < 0.01 ? 4 : 2;
  }
  let text = (numberFormat(lang, options)?.format(number) ?? String(number)).replace("-", "−");
  if (format === "percent" || format === "ratio") text += "%";
  return unit !== undefined ? withUnit(text, unit) : text;
}

/** "3 days", "20°C", "12%": a word is spaced, a sign and a Chinese unit are not. */
function withUnit(text: string, unit: string): string {
  return /^[\p{Script=Latin}\p{Script=Greek}]/u.test(unit) ? `${text} ${unit}` : `${text}${unit}`;
}

/** The difference between two figures, signed: "+$40", "−3%". */
export function formatChange(
  from: number,
  to: number,
  figure: FloeFigure,
  lang: FloeLang,
): { text: string; direction: "up" | "down" | "same" } {
  const change = Number((to - from).toPrecision(12));
  const text = formatFigure(change, figure, lang);
  if (change === 0) return { text, direction: "same" };
  return change > 0 ? { text: `+${text}`, direction: "up" } : { text, direction: "down" };
}

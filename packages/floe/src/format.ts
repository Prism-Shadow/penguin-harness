/**
 * How figures are written. Hand-made rather than `Intl`: the same reply must read the same in the
 * browser, the CLI and a channel, whatever locale data each of them carries.
 */
import type { FloeFormat } from "./types.js";

const SYMBOLS: Readonly<Record<string, string>> = {
  USD: "$",
  CNY: "¥",
  RMB: "¥",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
  KRW: "₩",
  INR: "₹",
  HKD: "HK$",
  TWD: "NT$",
  SGD: "S$",
  AUD: "A$",
  CAD: "C$",
};

const WORDS = ["number", "integer", "percent"] as const;

/** Whether `format` is one `formatValue` knows: a word above or a three-letter currency code. */
export function isFormat(format: string): boolean {
  return (WORDS as readonly string[]).includes(format.toLowerCase()) || /^[a-z]{3}$/i.test(format);
}

/** A number with floating-point dust removed and no grouping: 0.1 + 0.2 is 0.3. */
export function plainNumber(value: number): string {
  if (!Number.isFinite(value)) return "–";
  return expanded(Number(value.toPrecision(12)));
}

/** `String(n)` without an exponent for the magnitudes a reply uses. */
function expanded(value: number): string {
  const text = String(value);
  if (!text.includes("e")) return text;
  return Math.abs(value) >= 1 ? BigInt(Math.round(value)).toString() : value.toFixed(12);
}

function grouped(digits: string): string {
  const [whole = "", fraction] = digits.split(".");
  const spaced = whole.replace(/\B(?=(\d{3})+$)/g, ",");
  return fraction === undefined ? spaced : `${spaced}.${fraction}`;
}

/** At most two decimals, more only when the figure would otherwise read as zero. */
function trimmed(value: number): string {
  const digits = value !== 0 && value < 0.1 ? value.toPrecision(2) : value.toFixed(2);
  return expanded(Number(digits));
}

/** The figure without its sign. */
function magnitude(value: number, format: FloeFormat | undefined): string {
  const word = format?.toLowerCase();
  if (word === "integer") return grouped(expanded(Math.round(value)));
  if (word === "percent") return `${grouped(trimmed(value))}%`;
  if (word !== undefined && word !== "number" && isFormat(word)) {
    const code = word.toUpperCase();
    const cents = Math.round(value * 100) / 100;
    const text = grouped(Number.isInteger(cents) ? expanded(cents) : cents.toFixed(2));
    const symbol = SYMBOLS[code];
    return symbol === undefined ? `${code} ${text}` : `${symbol}${text}`;
  }
  // Without a format a four-digit figure stays whole, since it may be a year.
  const text = trimmed(value);
  return word === "number" || value >= 10_000 ? grouped(text) : text;
}

/** Text passes through; an unknown format writes the number plainly. */
export function formatValue(value: string | number, format?: FloeFormat): string {
  if (typeof value === "string") return value;
  if (!Number.isFinite(value)) return "–";
  const text = magnitude(Math.abs(value), format);
  return value < 0 && /[1-9]/.test(text) ? `-${text}` : text;
}

/** A difference: always signed, and in percentage points ("pp") between two percentages. */
export function formatDelta(value: string | number, format?: FloeFormat): string {
  if (typeof value === "string") return value;
  if (!Number.isFinite(value)) return "–";
  const percent = format?.toLowerCase() === "percent";
  const text = percent
    ? `${grouped(trimmed(Math.abs(value)))} pp`
    : magnitude(Math.abs(value), format);
  const zero = !/[1-9]/.test(text);
  return zero ? text : `${value < 0 ? "-" : "+"}${text}`;
}

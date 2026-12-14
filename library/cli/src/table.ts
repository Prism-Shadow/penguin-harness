/**
 * Tiny fixed-width table renderer and relative-time formatter for the listing commands
 * (`ls`, `agent ls`, `project ls`, `cost --by`, `schedule ls`). Column widths follow the
 * widest cell; display width is counted per grapheme cluster: CJK, fullwidth forms and emoji
 * take 2 columns so zh titles keep the grid aligned. The renderer and the formatters live in
 * the CLI face, where a shipped plugin's CLI module reaches them too.
 */

/** Printable ASCII only: one column per character, no segmenting needed (most cells). */
const ASCII = /^[\x20-\x7e]*$/;

let segmenter: Intl.Segmenter | undefined;

/** The text's grapheme clusters; the segmenter is made on first use, not when the CLI loads. */
function graphemes(text: string): Intl.Segments {
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return segmenter.segment(text);
}

/**
 * A cluster a terminal draws as an emoji: a code point shown as an emoji by default (`🚀`, `✅`),
 * a pictograph asked to be one with U+FE0F (`🛠️`), or a keycap (`1️⃣`). Skin tones and ZWJ
 * sequences stay inside their cluster, so `👍🏽` and `👨‍💻` are one emoji each.
 */
const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|\u20E3/u;

/** Approximate terminal display width of one grapheme cluster. */
function clusterWidth(cluster: string): number {
  if (EMOJI.test(cluster)) return 2;
  const code = cluster.codePointAt(0)!;
  return (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x20000 && code <= 0x3fffd)
    ? 2
    : 1;
}

/** Approximate terminal display width (CJK, fullwidth forms and emoji count as 2). */
export function displayWidth(text: string): number {
  if (ASCII.test(text)) return text.length;
  let width = 0;
  for (const { segment } of graphemes(text)) width += clusterWidth(segment);
  return width;
}

/**
 * The longest start of `text` that fits in `columns` terminal columns, as displayWidth counts
 * them: a table cell cut this way takes the same room for a zh title as for an English one. A cut
 * never splits a character or an emoji sequence.
 */
export function cutToWidth(text: string, columns: number): string {
  if (ASCII.test(text)) return text.slice(0, Math.max(0, columns));
  let width = 0;
  for (const { segment, index } of graphemes(text)) {
    width += clusterWidth(segment);
    if (width > columns) return text.slice(0, index);
  }
  return text;
}

function pad(text: string, width: number): string {
  return text + " ".repeat(Math.max(0, width - displayWidth(text)));
}

/** Renders header + rows with two-space gutters; ends with a newline. */
export function renderTable(header: string[], rows: string[][]): string {
  const table = [header, ...rows];
  const widths = header.map((_, col) =>
    Math.max(...table.map((row) => displayWidth(row[col] ?? ""))),
  );
  const line = (row: string[]): string =>
    row
      .map((cell, col) => (col === row.length - 1 ? cell : pad(cell, widths[col]!)))
      .join("  ")
      .trimEnd();
  return `${table.map(line).join("\n")}\n`;
}

/**
 * Compact relative time for list rows ("now", "5m", "3h", "2d", else yyyy-mm-dd) —
 * digits + a unit letter, deliberately language-neutral. The date is the reader's own
 * calendar day, the one `--days` counts in: the instant is a `...Z` stamp, and its date part
 * names the UTC day — a row last active at 07:00 on the 31st in UTC+8 would read as the 30th.
 */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return iso;
  const seconds = Math.floor((now.getTime() - then) / 1000);
  if (seconds < 0) return formatLocalDate(new Date(then));
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 14 * 86400) return `${Math.floor(seconds / 86400)}d`;
  return formatLocalDate(new Date(then));
}

/**
 * A dollar amount, by the same rule as Web's formatMoney: at most three decimals — ≥100 rounds to
 * an integer, ≥1 uses two places, otherwise three (`$0.123`, `$0.002`); zero is `$0`, and a
 * nonzero amount below a tenth of a cent reads `<$0.001` (a negative one `>-$0.001`), so a real
 * charge never prints as zero. The tier is chosen from the rounded figure, so `0.9996` carries
 * into `$1.00` and `99.996` into `$100`.
 */
export function formatUsd(cost: number): string {
  if (cost === 0) return "$0";
  const abs = Math.abs(cost);
  if (abs < 0.001) return cost > 0 ? "<$0.001" : ">-$0.001";
  const digits = Number(abs.toFixed(2)) >= 100 ? 0 : Number(abs.toFixed(3)) >= 1 ? 2 : 3;
  return `$${cost.toFixed(digits)}`;
}

/** Converts a token count to a human-readable abbreviation: 1234->1.2k, 1500000->1.5M, 2e9->2B, <1000 unchanged. */
export function humanizeTokens(n: number): string {
  const abs = Math.abs(n);
  if (abs < 1000) return `${n}`;
  // The unit is picked from the rounded value, not the raw one: 999950 renders as `1000.0` k at
  // one decimal, which has to carry into `1M` rather than print `1000k`.
  if (fitsThousand(n / 1000)) return `${trimZero(n / 1000)}k`;
  if (fitsThousand(n / 1_000_000)) return `${trimZero(n / 1_000_000)}M`;
  return `${trimZero(n / 1_000_000_000)}B`;
}

/** True while the one-decimal rendering of `v` stays under 1000: 999.94 does, 999.95 does not. */
function fitsThousand(v: number): boolean {
  return Math.abs(Number(v.toFixed(1))) < 1000;
}

/** Keeps one decimal place but drops a trailing `.0`. */
function trimZero(v: number): string {
  const s = v.toFixed(1);
  return s.endsWith(".0") ? s.slice(0, -2) : s;
}

/**
 * Formats a local `yyyy-mm-dd` — the tail `relativeTime` renders once a row passes two weeks.
 * The same rendering `@prismshadow/penguin-library-trace/dates`' formatLocalDate gives; this
 * bottom-of-graph package inlines it rather than depending on a domain package for one line.
 */
function formatLocalDate(date: Date): string {
  const year = date.getFullYear().toString().padStart(4, "0");
  const month = (date.getMonth() + 1).toString().padStart(2, "0");
  const day = date.getDate().toString().padStart(2, "0");
  return `${year}-${month}-${day}`;
}

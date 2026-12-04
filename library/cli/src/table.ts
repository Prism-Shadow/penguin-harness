/**
 * Tiny fixed-width table renderer for listing output. Column widths follow the widest cell;
 * display width is counted per grapheme cluster: CJK, fullwidth forms and emoji take 2 columns
 * so zh titles keep the grid aligned.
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

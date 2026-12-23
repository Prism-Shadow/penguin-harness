/**
 * A textarea holds its text with LF line endings whatever the file has, so the Files panel's
 * editor shows the LF form and puts the file's own endings back into what it hands on. Pure, so
 * the editor stays about its two layers.
 */

/** `text` as a textarea holds it: every line ending an LF. */
export function toLf(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** The line ending the file uses, read off its first line; null for a text of one line. */
export function lineEndingOf(text: string): string | null {
  return /\r\n?|\n/.exec(text)?.[0] ?? null;
}

/** The offset in `text` of the character at `offset` in its LF form. */
function offsetIn(text: string, offset: number): number {
  let at = 0;
  for (let i = 0; i < offset; i += 1) at += text.startsWith("\r\n", at) ? 2 : 1;
  return at;
}

/**
 * The textarea's `next` as the file's text: what the edit left alone keeps the very characters
 * `before` has there, mixed endings included, and the lines it wrote end in `ending`. Where a lone
 * CR would meet an LF and the two become one line ending, a line lost, `next` stands as it is.
 */
export function withLineEndings(before: string, next: string, ending: string): string {
  if (ending === "\n" && !before.includes("\r")) return next;
  const shown = toLf(before);
  const shorter = Math.min(shown.length, next.length);
  let head = 0;
  while (head < shorter && shown[head] === next[head]) head += 1;
  let tail = 0;
  while (tail < shorter - head && shown.at(-1 - tail) === next.at(-1 - tail)) tail += 1;
  const text =
    before.slice(0, offsetIn(before, head)) +
    next.slice(head, next.length - tail).replaceAll("\n", ending) +
    before.slice(offsetIn(before, shown.length - tail));
  return toLf(text) === next ? text : next;
}

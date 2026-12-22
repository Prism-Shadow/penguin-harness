/**
 * How the palette matches and ranks: predictable over fuzzy. Every whitespace-separated token of
 * the query must appear (case-insensitive substring) in the title, the detail or a keyword; a
 * title that starts with the query ranks first, then one with a word that does, then one that
 * holds it, then an item found by its other words. The title's matched spans are what the panel
 * highlights.
 */
import type { PaletteItem } from "./palette-types";

const fold = (text: string): string => text.normalize("NFKC").toLocaleLowerCase();

/** The query's tokens, folded; none for an empty query. */
export function queryTokens(text: string): string[] {
  return fold(text).split(/\s+/).filter(Boolean);
}

/** A word starts at the beginning, after a separator, or at a CJK character. */
function startsWord(text: string, at: number): boolean {
  if (at === 0) return true;
  const before = text[at - 1]!;
  return /[\s\-_/.\\:,()[\]]/.test(before) || /[　-鿿]/.test(text[at]!);
}

/** How well `tokens` name the item; 0 for not at all. */
export function scoreItem(
  item: Pick<PaletteItem, "title" | "detail" | "detailFinds" | "keywords">,
  tokens: readonly string[],
): number {
  if (tokens.length === 0) return 1;
  const title = fold(item.title);
  const detail = item.detailFinds === false ? "" : (item.detail ?? "");
  const rest = fold([detail, ...(item.keywords ?? [])].join(" "));
  let score = 0;
  for (const token of tokens) {
    const at = title.indexOf(token);
    if (at === 0) score += 100;
    else if (at > 0) {
      let word = false;
      for (let i = at; i !== -1; i = title.indexOf(token, i + 1)) {
        if (startsWord(title, i)) {
          word = true;
          break;
        }
      }
      score += word ? 80 : 60;
    } else if (rest.includes(token)) score += 30;
    else return 0;
  }
  // The whole query as the whole title beats a title that merely starts with it.
  if (title === tokens.join(" ")) score += 50;
  return score;
}

/** The items the query names, best first; ties keep the source's order. All of them, unranked, for no query. */
export function matchItems<
  T extends Pick<PaletteItem, "title" | "detail" | "detailFinds" | "keywords">,
>(items: readonly T[], text: string): T[] {
  const tokens = queryTokens(text);
  if (tokens.length === 0) return [...items];
  return items
    .map((item, index) => ({ item, index, score: scoreItem(item, tokens) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((x) => x.item);
}

/** The spans of `title` the query's tokens match, merged and in order, as [start, end) pairs. */
export function matchRanges(title: string, text: string): Array<[number, number]> {
  const tokens = queryTokens(text);
  if (tokens.length === 0) return [];
  const folded = fold(title);
  // NFKC can change a string's length (a ligature, a full-width letter); highlight only when it did not.
  if (folded.length !== title.length) return [];
  const spans: Array<[number, number]> = [];
  for (const token of tokens) {
    const at = folded.indexOf(token);
    if (at !== -1) spans.push([at, at + token.length]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last !== undefined && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  return merged;
}

/** The most entries the sessions batch takes (MAX_BATCH_REQUESTS in the server's route). */
export const BATCH_MAX = 256;

/** `list` in runs of at most `size`. */
export function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

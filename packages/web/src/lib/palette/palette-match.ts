/**
 * How the palette matches and ranks: predictable over fuzzy. Every whitespace-separated token of
 * the query must appear (case-insensitive substring) in the title, the detail or a keyword. A name
 * goes before everything else: the title that is the query, then one that starts with it, then one
 * with words that do, then one that holds them; only then an item found by its other words. The
 * matched spans are what the panel lights, in the title and, for a word the title does not have,
 * in the detail.
 */
import type { PaletteItem } from "./palette-types";

type Named = Pick<PaletteItem, "title" | "name" | "detail" | "detailFinds" | "keywords">;
export type MatchRange = [start: number, end: number];

/** The same names are matched again on every keystroke: their folded forms are kept. */
const folded = new Map<string, string>();
const FOLDED_MAX = 4000;

function fold(text: string): string {
  let out = folded.get(text);
  if (out === undefined) {
    out = text.normalize("NFKC").toLocaleLowerCase();
    if (folded.size >= FOLDED_MAX) folded.clear();
    folded.set(text, out);
  }
  return out;
}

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

/** Where `text` has a word that starts with `token`; -1 for nowhere. */
function wordAt(text: string, token: string): number {
  for (let i = text.indexOf(token); i !== -1; i = text.indexOf(token, i + 1))
    if (startsWord(text, i)) return i;
  return -1;
}

/** How the query names an item, best first. The first four are the name alone. */
const RANK = {
  exact: 0,
  prefix: 1,
  words: 2,
  inside: 3,
  /** The whole query is one of the item's other words. */
  alias: 4,
  /** Partly in the name, partly in the detail. */
  mixed: 5,
  detailWords: 6,
  elsewhere: 7,
  /** Found by the source's own rule (pinyin initials, a synonym), with nothing here to show for it. */
  bySource: 8,
} as const;

/** Whether a rank says the name alone holds the query. */
export const namedBy = (rank: number): boolean => rank <= RANK.inside;

/** Whether it says the name is the query. */
export const isExact = (rank: number): boolean => rank === RANK.exact;

/** How well `tokens` name the item, lower is better; null for not at all. */
export function rankItem(item: Named, tokens: readonly string[]): number | null {
  if (tokens.length === 0) return RANK.exact;
  const title = fold(item.title);
  const whole = tokens.join(" ");
  if (title === whole || title.replace(/\s+/g, " ").trim() === whole) return RANK.exact;
  const name = fold(item.name ?? item.title);
  if (name === whole) return RANK.exact;
  if (title.startsWith(whole) || name.startsWith(whole)) return RANK.prefix;
  let rank: number = RANK.words;
  const missing: string[] = [];
  for (const token of tokens) {
    if (wordAt(title, token) !== -1) continue;
    if (title.includes(token)) rank = RANK.inside;
    else missing.push(token);
  }
  if (missing.length === 0) return rank;
  const keywords = (item.keywords ?? []).map(fold);
  if (keywords.includes(whole)) return RANK.alias;
  const detail = item.detailFinds === false ? "" : fold(item.detail ?? "");
  rank = RANK.detailWords;
  for (const token of missing) {
    if (wordAt(detail, token) !== -1) continue;
    if (!detail.includes(token) && !keywords.some((k) => k.includes(token))) return null;
    rank = RANK.elsewhere;
  }
  return missing.length < tokens.length ? RANK.mixed : rank;
}

/** An item's rank among a source's answer: one its own rule found goes last. */
export const rankFound = (item: Named, tokens: readonly string[]): number =>
  rankItem(item, tokens) ?? RANK.bySource;

/** The items the query names, best first; ties keep the source's order. All of them, unranked, for no query. */
export function matchItems<T extends Named>(items: readonly T[], text: string): T[] {
  const tokens = queryTokens(text);
  if (tokens.length === 0) return [...items];
  const found: Array<{ item: T; rank: number }> = [];
  for (const item of items) {
    const rank = rankItem(item, tokens);
    if (rank !== null) found.push({ item, rank });
  }
  return found.sort((a, b) => a.rank - b.rank).map((x) => x.item);
}

/** For each unit of `text`'s folded form, where in `text` it came from; null when it cannot be told. */
function foldedFrom(text: string, whole: string): number[] | null {
  if (whole.length === text.length) return null;
  const from: number[] = [];
  let out = "";
  // A mark folds with the letter it sits on.
  for (const cluster of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const part = cluster[0].normalize("NFKC").toLocaleLowerCase();
    for (let i = 0; i < part.length; i++) from.push(cluster.index);
    out += part;
  }
  from.push(text.length);
  return out === whole ? from : [];
}

/** The spans of `text` the tokens match, merged and in order: for each, the place that ranked it. */
function rangesOf(text: string, tokens: readonly string[]): MatchRange[] {
  const whole = fold(text);
  const spans: MatchRange[] = [];
  let from: number[] | null | undefined;
  for (const token of tokens) {
    const word = wordAt(whole, token);
    const at = word !== -1 ? word : whole.indexOf(token);
    if (at === -1) continue;
    from ??= foldedFrom(text, whole);
    if (from === null) spans.push([at, at + token.length]);
    else if (from.length > 0) {
      const start = from[at]!;
      // The end of a letter that folds to several is where the next letter starts.
      let end = at + token.length;
      while (end < from.length - 1 && from[end] === from[end - 1]) end++;
      spans.push([start, from[end]!]);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged: MatchRange[] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last !== undefined && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  return merged;
}

/** The spans of `text` the query matches, merged and in order, as [start, end) pairs. */
export function matchRanges(text: string, query: string): MatchRange[] {
  return rangesOf(text, queryTokens(query));
}

/**
 * What the query lights in a row: its spans in the title, and in the detail those of the words the
 * title does not have, so a row found by its detail alone shows why it is there.
 */
export function litParts(
  item: Named,
  query: string,
): { title: MatchRange[]; detail: MatchRange[] } {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return { title: [], detail: [] };
  const title = fold(item.title);
  const missing = tokens.filter((t) => !title.includes(t));
  return {
    title: rangesOf(item.title, tokens),
    detail:
      missing.length === 0 || item.detail === undefined || item.detailFinds === false
        ? []
        : rangesOf(item.detail, missing),
  };
}

/** How wide a character is drawn, in Latin characters. */
const widthOf = (char: string): number =>
  /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(char) ? 2 : 1;
/** What stays in front of the first lit word of a detail cut at its front. */
const LEAD = 8;

/**
 * `text` with its front cut, so the first lit span ends within `room` Latin characters: a detail is
 * shortened at its end, and a match past there would light nothing on screen.
 */
export function clipToMatch(
  text: string,
  ranges: readonly MatchRange[],
  room: number,
): { text: string; ranges: readonly MatchRange[] } {
  const first = ranges[0];
  if (first === undefined) return { text, ranges };
  let width = 0;
  for (const char of text.slice(0, first[1])) width += widthOf(char);
  if (width <= room) return { text, ranges };
  let start = first[0];
  for (let lead = 0; start > 0 && lead < LEAD; start--) lead += widthOf(text[start - 1]!);
  // Not in the middle of a word, when a word starts within the lead.
  const space = text.lastIndexOf(" ", first[0] - 1);
  if (space >= start) {
    const wordStart = text.slice(start, first[0]).search(/\s\S/);
    if (wordStart !== -1) start += wordStart + 1;
  }
  // Nor inside a surrogate pair, nor at a separator: "…/ harbour" says no more than "…harbour".
  if (/[\uDC00-\uDFFF]/.test(text[start] ?? "")) start++;
  start += /^[\s/\\]*/.exec(text.slice(start, first[0]))![0].length;
  return {
    text: `…${text.slice(start)}`,
    ranges: ranges.map(([a, b]): MatchRange => [a - start + 1, b - start + 1]),
  };
}

/** The most entries the sessions batch takes (MAX_BATCH_REQUESTS in the server's route). */
export const BATCH_MAX = 256;

/** `list` in runs of at most `size`. */
export function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

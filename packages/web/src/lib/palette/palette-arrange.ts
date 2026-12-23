/**
 * The order of what the sources found. While nothing is typed the sources keep their own order.
 * With a query, a match in a name goes before a match in the grey detail, across sources: the
 * sources whose names match come first, the best name first; then those found by their other words
 * alone. A source is listed once, so what else one of the first found (behind the names of the
 * sources after it) is gathered in one last section.
 *
 * Sources answer one after another. The rows on the page for a query stay where they are, whatever
 * is found later: a hand on its way to a row, or to Enter, opens what it saw. What comes after them
 * is in the order above. A source that has all its rows there gets one more for a better find, and
 * every one that is named exactly as was typed. With nothing else found, it fills the list.
 */
import { isExact, namedBy, queryTokens, rankFound } from "./palette-match";
import type { PaletteItem } from "./palette-types";

/** What one source found, as it is listed. */
export interface SourceRows {
  id: string;
  heading: string;
  items: readonly PaletteItem[];
  /** All its rows are listed, however few a group may have. */
  whole?: boolean;
  /** The heading over those of a `whole` source that come once its group stands above others. */
  later?: string;
}

/** The rows of a source that are listed, at most `perSource` of them. */
export const listedOf = (
  { items, whole }: SourceRows,
  perSource: number,
): readonly PaletteItem[] => (whole === true ? items : items.slice(0, perSource));

export interface PaletteSection extends SourceRows {
  /** The source it lists; null for the last section's mix. */
  source: string | null;
}

/** A row on the page, and the section it stands in. */
export interface StandingRow {
  section: string;
  id: string;
}

interface Ranked {
  item: PaletteItem;
  rank: number;
}

/** Marks the group of what a section gets once it stands above another. */
const LATER = "-later";
/** The last section. */
const OTHERS = "others";

const itemsOf = (rows: readonly Ranked[]): PaletteItem[] => rows.map((r) => r.item);

interface Listing {
  /** Bounds the rows listed of each source. */
  perSource: number;
  /** The last section's heading. */
  others: string;
  /** The rows on the page for this very query, from the first down to the last drawn. */
  standing?: readonly StandingRow[];
  /** The rows there is room for, once every source has answered: a group that is alone has them. */
  room?: number;
}

/** `sources` come in the panel's order. */
export function arrangeSections(
  sources: readonly SourceRows[],
  text: string,
  { standing = [], room = 0, perSource, others }: Listing,
): PaletteSection[] {
  const alone =
    queryTokens(text).length > 0 && sources.filter((s) => s.items.length > 0).length === 1;
  const listing = { perSource: alone ? Math.max(perSource, room) : perSource, others };
  const best = bestFirst(sources, text, listing);
  return standing.length === 0 ? best : belowThem(standing, best, sources, text, listing);
}

/**
 * What of `rest`, best first, comes after the rows that stand in a section. One that is full takes
 * those that are named exactly as was typed, up to a section's rows of them; without any, the best
 * late find if it beats a row there. Later ones have to beat all that stand of the source, so
 * nothing more comes when the same finds are arranged again.
 */
function lateRows(
  above: readonly PaletteItem[],
  ofSource: readonly PaletteItem[],
  rest: readonly PaletteItem[],
  tokens: readonly string[],
  perSource: number,
): readonly PaletteItem[] {
  if (above.length < perSource) return rest.slice(0, perSource - above.length);
  if (rest.length === 0 || tokens.length === 0) return [];
  const ranks = ofSource.map((item) => rankFound(item, tokens));
  const exact = rest.filter((item) => isExact(rankFound(item, tokens)));
  if (exact.length > 0)
    return exact.slice(0, Math.max(0, perSource - ranks.filter(isExact).length));
  const bar = ofSource.length > perSource ? Math.min(...ranks) : Math.max(...ranks);
  return rankFound(rest[0]!, tokens) < bar ? rest.slice(0, 1) : [];
}

/** `best`, but for the rows that stand: those as they are, and the rest of it after them. */
function belowThem(
  standing: readonly StandingRow[],
  best: readonly PaletteSection[],
  sources: readonly SourceRows[],
  text: string,
  { perSource, others }: Listing,
): PaletteSection[] {
  const tokens = queryTokens(text);
  const stands = new Set(standing.map((row) => row.id));
  const found = new Map<string, PaletteItem>();
  const ofSource = new Map<string, PaletteItem[]>();
  for (const { id, items } of sources) {
    const there = items.filter((item) => stands.has(item.id));
    ofSource.set(id, there);
    for (const item of there) found.set(item.id, item);
  }
  const kept: Array<PaletteSection & { items: PaletteItem[] }> = [];
  for (const { section: id, id: row } of standing) {
    const item = found.get(row);
    if (item === undefined) continue;
    if (kept.at(-1)?.id !== id) {
      const own = sources.find((s) => s.id === id);
      const late = sources.find((s) => id.startsWith(`${s.id}${LATER}`));
      const heading = own?.heading ?? late?.later ?? late?.heading ?? others;
      kept.push({ id, source: (own ?? late)?.id ?? null, heading, items: [] });
    }
    kept.at(-1)!.items.push(item);
  }
  // Only the section of the last row has room below that row; one before it has none left.
  const open = kept.at(-1)?.id === standing.at(-1)!.section ? kept.at(-1) : undefined;
  const after: PaletteSection[] = [];
  const left: PaletteItem[] = [];
  /** `id`, or one after it that no section on the page has. */
  const free = (id: string): string => (kept.some((s) => s.id === id) ? free(id + LATER) : id);
  for (const section of best) {
    const rest = section.items.filter((item) => !stands.has(item.id));
    const above = kept.find((s) => s.id === section.id);
    const late =
      above === undefined || section.whole === true
        ? rest
        : lateRows(above.items, ofSource.get(section.id) ?? above.items, rest, tokens, perSource);
    if (above !== undefined && above === open) open.items.push(...late);
    else if (above !== undefined && section.whole === true && rest.length > 0) {
      const id = section.id + LATER;
      if (open?.id.startsWith(id)) open.items.push(...rest);
      else {
        const heading = section.later ?? section.heading;
        after.push({ ...section, id: free(id), heading, items: rest });
      }
    } else if (above !== undefined || section.source === null) left.push(...late);
    else if (rest.length > 0) after.push({ ...section, items: rest });
  }
  // With nothing typed the list is a few of everything: a few more of one are not missed.
  if (left.length > 0 && tokens.length > 0) {
    if (open?.id.startsWith(OTHERS)) open.items.push(...left);
    else after.push({ id: free(OTHERS), source: null, heading: others, items: left });
  }
  return [...kept, ...after];
}

function bestFirst(
  sources: readonly SourceRows[],
  text: string,
  { perSource, others }: Listing,
): PaletteSection[] {
  const tokens = queryTokens(text);
  if (tokens.length === 0)
    return sources
      .filter((s) => s.items.length > 0)
      .map((s) => ({ ...s, source: s.id, items: listedOf(s, perSource) }));

  const found = sources
    .filter((s) => s.items.length > 0)
    .map((s) => {
      const rows = s.items
        .map((item): Ranked => ({ item, rank: rankFound(item, tokens) }))
        .sort((a, b) => a.rank - b.rank)
        .slice(0, perSource);
      const names = rows.filter((r) => namedBy(r.rank));
      return { id: s.id, heading: s.heading, rows, names, best: rows[0]!.rank };
    })
    .sort((a, b) => a.best - b.best);

  const lastNamed = found.findLastIndex((s) => s.names.length > 0);
  const left: Ranked[] = [];
  const sections = found.map((s, i): PaletteSection => {
    // The last source with a name keeps its other finds: no name comes after them.
    const cut = i < lastNamed;
    if (cut) left.push(...s.rows.slice(s.names.length));
    return {
      id: s.id,
      source: s.id,
      heading: s.heading,
      items: itemsOf(cut ? s.names : s.rows),
    };
  });
  if (left.length > 0)
    sections.push({
      id: OTHERS,
      source: null,
      heading: others,
      items: itemsOf(left.sort((a, b) => a.rank - b.rank)),
    });
  return sections;
}

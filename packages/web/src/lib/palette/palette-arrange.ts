/**
 * The order of what the sources found. While nothing is typed the sources keep their own order.
 * With a query, a match in a name goes before a match in the grey detail, across sources: the
 * sources whose names match come first, the best name first; then those found by their other words
 * alone. A source is listed once, so what else one of the first found (behind the names of the
 * sources after it) is gathered in one last section.
 */
import { namedBy, queryTokens, rankFound } from "./palette-match";
import type { PaletteItem } from "./palette-types";

/** What one source found, as it is listed. */
export interface SourceRows {
  id: string;
  heading: string;
  items: readonly PaletteItem[];
}

export interface PaletteSection extends SourceRows {
  /** The source it lists; null for the last section's mix. */
  source: string | null;
}

interface Ranked {
  item: PaletteItem;
  rank: number;
}

const itemsOf = (rows: readonly Ranked[]): PaletteItem[] => rows.map((r) => r.item);

/** `sources` come in the panel's order; `perSource` bounds the rows listed of each. */
export function arrangeSections(
  sources: readonly SourceRows[],
  text: string,
  { perSource, others }: { perSource: number; others: string },
): PaletteSection[] {
  const tokens = queryTokens(text);
  if (tokens.length === 0)
    return sources
      .filter((s) => s.items.length > 0)
      .map((s) => ({ ...s, source: s.id, items: s.items.slice(0, perSource) }));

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
      id: "others",
      source: null,
      heading: others,
      items: itemsOf(left.sort((a, b) => a.rank - b.rank)),
    });
  return sections;
}

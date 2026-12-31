/** The four trees as they are shown: the smallest entries of a level are in one last row. */
import type { Legend, LegendEntry } from "../../../../docs/map/src/types";

export interface Row extends LegendEntry {
  children?: Row[];
  /** Stands for its children, which are entries of the level it is in. */
  rest?: true;
}

export interface Folded extends Legend {
  entries: Row[];
}

/** Smaller than this part of its tree, an entry is one of the rest. */
const TINY = 0.01;

/** A level of nothing else, longer than this, shows the first of them. */
const MANY = 10;

/** `id` of what holds the entries. */
function level(entries: readonly LegendEntry[], id: string, isTiny: (size: number) => boolean) {
  const rows = entries.map((entry): Row =>
    entry.children ? { ...entry, children: level(entry.children, entry.id, isTiny) } : entry,
  );
  // The parts of the system prompt, which have titles, are few and all of interest.
  const small = rows.filter(({ size, title }) => !title && isTiny(size));
  const tiny = small.length === rows.length ? small.slice(MANY) : small;
  if (tiny.length < 2) return rows;
  const size = tiny.reduce((sum, row) => sum + row.size, 0);
  return [
    ...rows.filter((row) => !tiny.includes(row)),
    { id: `${id}/…`, name: "", size, children: tiny, rest: true as const },
  ];
}

export function folded(legend: Legend): Folded {
  const { id, total, entries } = legend;
  // Of the data folder only what is still empty: every file there is somebody's.
  const isTiny = (size: number) => (id === "data" ? size === 0 : size < TINY * total);
  return { ...legend, entries: level(entries, `${id}:`, isTiny) };
}

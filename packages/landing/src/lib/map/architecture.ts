/**
 * How the code is laid out, for the diagram of it: which box a path belongs to, in which row a
 * library stands, and what a feature or a box lights. Drawn by components/map/architecture/.
 * Names, notes, sizes, layers and dependencies are the atlas's; only which band a package stands
 * in is written here.
 */
import type { MapEdge, Text, Tree, TreeEntry } from "../../../../docs/map/src/types";

export interface Box {
  /** Its place on the map. */
  id: string;
  /** As the folder is called: `session`. */
  name: string;
  note?: Text;
  /** Lines of source, tests left out. */
  size?: number;
}

/** The bands from top to bottom. What stands in one uses only what stands in it or below it. */
export const BANDS = ["entrances", "server", "libraries", "engine"] as const;
export type Band = (typeof BANDS)[number];

/** The packages of the bands. The libraries are one band, in rows of their own. */
const PACKAGES: Readonly<Record<Exclude<Band, "libraries">, readonly string[]>> = {
  entrances: ["engine/web", "engine/desktop", "engine/cli"],
  server: ["engine/server"],
  engine: [
    "engine/core",
    "engine/hmr",
    "engine/ui",
    "engine/browser-extension",
    "engine/amsp",
    "engine/a2ui",
    "engine/theme-pack",
    "engine/web-plugin",
  ],
};
/** Builds and checks the product instead of running in it. */
const TOOLCHAIN = "libraries/toolchain";

export interface Architecture extends Record<Exclude<Band, "libraries">, Box[]> {
  libraries: Box[];
  /** The sites and what the product is made with, and a package no band knows. The largest first. */
  aside: Box[];
  /** The largest first; those that are text alone have no size and come last. */
  plugins: Box[];
  /** The box of every folder, as its path begins: `library/session/`. */
  folders: ReadonlyMap<string, string>;
}

const boxOf = ({ id, name, note, size }: TreeEntry): Box => ({
  id,
  name: name.replace(/\/$/, ""),
  note,
  size,
});

const bySize = (a: Box, b: Box) => (b.size ?? 0) - (a.size ?? 0);

export function readArchitecture(trees: readonly Tree[]): Architecture {
  const repository = trees.find(({ id }) => id === "repo")?.entries ?? [];
  const inFolder = (name: string) =>
    repository.find((entry) => entry.name === name)?.children ?? [];
  const packages = inFolder("packages/").map(boxOf);
  const libraries = inFolder("library/").map(boxOf);
  const plugins = (trees.find(({ id }) => id === "skills")?.entries ?? [])
    .filter(({ id }) => id.startsWith("extensions/plugins/"))
    .map(boxOf);
  const known = new Map(packages.map((box) => [box.id, box]));
  const pick = (ids: readonly string[]) => ids.flatMap((id) => known.get(id) ?? []);
  const placed = new Set(Object.values(PACKAGES).flat());
  const under = (folder: string, boxes: readonly Box[]) =>
    boxes.map(({ id, name }): [string, string] => [`${folder}/${name}/`, id]);
  return {
    entrances: pick(PACKAGES.entrances),
    server: pick(PACKAGES.server),
    engine: pick(PACKAGES.engine),
    libraries: libraries.filter(({ id }) => id !== TOOLCHAIN),
    aside: [
      ...packages.filter(({ id }) => !placed.has(id)),
      ...libraries.filter(({ id }) => id === TOOLCHAIN),
    ].sort(bySize),
    plugins: plugins.sort(bySize),
    folders: new Map([
      ...under("packages", packages),
      ...under("library", libraries),
      ...under("plugins", plugins),
    ]),
  };
}

/** The box a path of the repository lies in. */
export function boxAt(path: string, folders: Architecture["folders"]): string | undefined {
  const [root, name] = path.split("/");
  return folders.get(`${root}/${name}/`);
}

/** How many of some paths' lines lie in each box. */
export function linesByBox(
  code: readonly { path: string; lines: number }[],
  folders: Architecture["folders"],
): Map<string, number> {
  const lines = new Map<string, number>();
  for (const one of code) {
    const id = boxAt(one.path, folders);
    if (id !== undefined) lines.set(id, (lines.get(id) ?? 0) + one.lines);
  }
  return lines;
}

/**
 * The libraries in `count` rows, the upper layers first. A layer is never split, so nothing in a
 * row is used by a row below it; among the ways left, the rows are as equal as they can be.
 */
export function rowsByLayer(
  boxes: readonly Box[],
  layerOf: (id: string) => number,
  count: number,
): Box[][] {
  const layers = new Map<number, Box[]>();
  for (const box of boxes) {
    const layer = layerOf(box.id);
    layers.set(layer, [...(layers.get(layer) ?? []), box]);
  }
  const groups = [...layers.entries()]
    .sort(([a], [b]) => b - a)
    .map(([, group]) => [...group].sort(bySize));
  /** The best way to lay the groups from `from` on into `rows` rows, by the sum of the squares. */
  const best = (from: number, rows: number): { cost: number; rows: Box[][] } => {
    if (rows === 1 || from >= groups.length - 1) {
      const row = groups.slice(from).flat();
      return { cost: row.length ** 2, rows: row.length > 0 ? [row] : [] };
    }
    const ways = groups.slice(from).map((_, taken) => {
      const row = groups.slice(from, from + taken + 1).flat();
      const rest = best(from + taken + 1, rows - 1);
      return { cost: row.length ** 2 + rest.cost, rows: [row, ...rest.rows] };
    });
    return ways.reduce((a, b) => (b.cost < a.cost ? b : a));
  };
  return best(0, count).rows;
}

/** What each box uses: by the code's own dependencies, between boxes of the diagram. */
export function usesByBox(edges: readonly MapEdge[], drawn: ReadonlySet<string>) {
  const uses = new Map<string, Set<string>>();
  for (const { from, to, kind } of edges)
    if (kind === "uses" && from !== to && drawn.has(from) && drawn.has(to))
      uses.set(from, (uses.get(from) ?? new Set()).add(to));
  return uses;
}

// ---- the choice in the address ------------------------------------------------------------------
const FEATURES = "capabilities/";

/** The feature an address marks. The lists use the same `mark` (lib/map/address.ts). */
export function markedIn(search: string, features: ReadonlySet<string>): string | null {
  const id = FEATURES + (new URLSearchParams(search).get("mark") ?? "");
  return features.has(id) ? id : null;
}

/** The address that marks a feature, or none. A list that is asked for stays. */
export function markIn(search: string, feature: string | null): string {
  const tree = new URLSearchParams(search).get("tree");
  const query = new URLSearchParams();
  if (tree !== null) query.set("tree", tree);
  if (feature !== null) query.set("mark", feature.slice(FEATURES.length));
  const written = query.toString();
  return written === "" ? "/map/" : `/map/?${written}`;
}

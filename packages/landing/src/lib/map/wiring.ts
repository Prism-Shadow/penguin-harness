/**
 * Which tree entries are made for which features: the order they stand in, what a fold hides, and
 * what belongs together when one of them is pointed at. Drawn by components/map/trees/.
 */
import type { NodeSummary, Tree, TreeEntry, Wire } from "../../../../docs/map/src/types";

export type TreeId = Tree["id"];

export interface Feature {
  id: string;
  /** Which of the four groups, from 0: its colour. */
  group: number;
}

export interface FeatureGroup {
  id: string;
  features: Feature[];
}

/** The capabilities by group, in the order the content writes them. */
export function featureGroups(nodes: Iterable<NodeSummary>): FeatureGroup[] {
  const all = [...nodes];
  return all
    .filter(({ kind, parent }) => kind === "group" && parent === "capabilities")
    .map(({ id }, group) => ({
      id,
      features: all
        .filter(({ kind, parent }) => kind === "capability" && parent === id)
        .map((node) => ({ id: node.id, group })),
    }));
}

/** An entry as a tree draws it. A fold stands for entries that are not worth a line each. */
export interface Row extends TreeEntry {
  children?: Row[];
  /** How many entries this line stands for when it is none itself. */
  fold?: number;
}

export interface Branch extends Omit<Tree, "entries"> {
  entries: Row[];
}

/** How many root entries that serve no feature get a line of their own; the others share one. */
const ROOT_LINES: Partial<Record<TreeId, number>> = { data: 0, repo: 2 };

/**
 * The root of the data folder and of the repository hold much that few readers look for. What has
 * contents, a size or a feature keeps its line, so that every line of a feature ends at a name, and
 * of the rest the first ones the content names.
 */
function foldRoot(id: TreeId, entries: readonly Row[], serves: (entry: Row) => boolean): Row[] {
  const lines = ROOT_LINES[id];
  if (lines === undefined) return [...entries];
  const lesser = entries.filter(
    (entry) => !entry.children && entry.size === undefined && !serves(entry),
  );
  const folded = new Set(lesser.slice(lines));
  if (folded.size < 2) return [...entries];
  const fold: Row = { id: `${id}/rest`, name: "…", fold: folded.size, children: [...folded] };
  if (fold.children!.every((entry) => entry.base)) fold.base = true;
  return [...entries.filter((entry) => !folded.has(entry)), fold];
}

/**
 * Each level sorted by the features its entries serve, so that lines going the same way lie side
 * by side and few of them cross; what serves none comes after, what serves all comes last. Files
 * and the folders of the repository's root keep the order the content gives them.
 */
export function arrange(
  trees: readonly Tree[],
  wires: readonly Wire[],
  features: readonly string[],
): Branch[] {
  const place = new Map(features.map((id, index) => [id, index]));
  const served = new Map<string, number[]>();
  for (const { feature, entry } of wires) {
    const at = place.get(feature);
    if (at !== undefined) served.set(entry, [...(served.get(entry) ?? []), at]);
  }
  const below = (entry: TreeEntry): number[] => [
    ...(served.get(entry.id) ?? []),
    ...(entry.children ?? []).flatMap(below),
  ];
  const middle = (entry: TreeEntry): number => {
    const all = below(entry);
    if (all.length > 0) return all.reduce((sum, at) => sum + at, 0) / all.length;
    return entry.base ? features.length + 1 : features.length;
  };
  const sorted = (entries: readonly TreeEntry[]): Row[] =>
    entries
      .map((entry) => ({ entry, at: middle(entry) }))
      .sort((a, b) => a.at - b.at)
      .map(({ entry }) =>
        entry.children ? { ...entry, children: sorted(entry.children) } : { ...entry },
      );
  return trees.map((tree) => {
    if (tree.id !== "data" && tree.id !== "repo") return { ...tree, entries: sorted(tree.entries) };
    const entries =
      tree.id === "data"
        ? tree.entries
        : tree.entries.map((entry) =>
            entry.children ? { ...entry, children: sorted(entry.children) } : entry,
          );
    return { ...tree, entries: foldRoot(tree.id, entries, (entry) => below(entry).length > 0) };
  });
}

/**
 * Which entries stand open when nobody has touched the trees: enough to see the shape of the
 * product, not every command and file. In the data folder that is the way to an Agent's state.
 */
export function openAtFirst(branches: readonly Branch[]): Set<string> {
  const open = new Set<string>();
  const visit = (tree: Branch, entries: readonly Row[], level: number) => {
    for (const entry of entries) {
      if (!entry.children || entry.fold !== undefined) continue;
      const stays =
        tree.id === "skills"
          ? level === 1
          : tree.id === "repo"
            ? level === 1 && entry.limit !== undefined
            : tree.id === "data" && holdsState(entry);
      if (!stays) continue;
      open.add(entry.id);
      visit(tree, entry.children, level + 1);
    }
  };
  for (const branch of branches) visit(branch, branch.entries, 1);
  return open;
}

const STATE = "agent_state/";
const holdsState = (entry: Row): boolean =>
  entry.name === STATE || (entry.children ?? []).some(holdsState);

/** The trees as one can walk them: what holds an entry, and what lies in it. */
export class Wiring {
  readonly parent = new Map<string, string | null>();
  readonly entries = new Map<string, Row>();
  readonly treeOf = new Map<string, TreeId>();
  /** The features wired at the entry itself. */
  private readonly own = new Map<string, Set<string>>();

  constructor(
    readonly branches: readonly Branch[],
    readonly wires: readonly Wire[],
  ) {
    const visit = (tree: TreeId, entries: readonly Row[], parent: string | null) => {
      for (const entry of entries) {
        this.entries.set(entry.id, entry);
        this.parent.set(entry.id, parent);
        this.treeOf.set(entry.id, tree);
        if (entry.children) visit(tree, entry.children, entry.id);
      }
    };
    for (const branch of branches) visit(branch.id, branch.entries, null);
    for (const { feature, entry } of wires)
      this.own.set(entry, (this.own.get(entry) ?? new Set()).add(feature));
  }

  /** What holds an entry, nearest first. */
  *above(id: string): Generator<string> {
    for (let at = this.parent.get(id); at != null; at = this.parent.get(at)) yield at;
  }

  *below(id: string): Generator<string> {
    for (const child of this.entries.get(id)?.children ?? []) {
      yield child.id;
      yield* this.below(child.id);
    }
  }

  /** What an entry is made for: wired at it, above it or below it. */
  featuresOf(id: string): Set<string> {
    const all = new Set<string>();
    for (const at of [id, ...this.above(id), ...this.below(id)])
      for (const feature of this.own.get(at) ?? []) all.add(feature);
    return all;
  }

  /** The entries wired to a feature, in the order the trees show them. */
  entriesOf(feature: string): string[] {
    return [...this.entries.keys()].filter((id) => this.own.get(id)?.has(feature));
  }

  /** True when an entry, or what holds it, is marked as used by every feature. */
  isBase(id: string): boolean {
    return [id, ...this.above(id)].some((at) => this.entries.get(at)?.base === true);
  }

  /** The entry that stands for this one while folds hide it. */
  shown(id: string, open: ReadonlySet<string>): string {
    let shown = id;
    for (const at of this.above(id)) if (!open.has(at)) shown = at;
    return shown;
  }

  /** The lines to draw: a folded entry carries the ones of what it hides, each once. */
  lines(open: ReadonlySet<string>): Wire[] {
    const seen = new Set<string>();
    return this.wires.flatMap(({ feature, entry }) => {
      if (!this.entries.has(entry)) return [];
      const at = this.shown(entry, open);
      const key = `${feature} ${at}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ feature, entry: at }];
    });
  }
}

/** How many lines a tree has while `open` stand open, its head included. */
export function linesOf({ entries }: Branch, open: ReadonlySet<string>): number {
  const count = (rows: readonly Row[]): number =>
    rows.reduce(
      (sum, { id, children }) => sum + 1 + (children && open.has(id) ? count(children) : 0),
      0,
    );
  return 1 + count(entries);
}

/** What the reader points at, or has chosen. */
export type Focus =
  { feature: string } | { entry: string } | { line: Wire } | { unserved: TreeId } | null;

/** What stays strong. `null` everywhere: nothing is pointed at, everything rests. */
export interface Lit {
  features: ReadonlySet<string>;
  entries: ReadonlySet<string>;
  /** Folders on the way to a lit entry: readable, not marked. */
  path: ReadonlySet<string>;
  line(wire: Wire): boolean;
}

/** `open` says which entries can be seen: a closed folder is marked for what it hides. */
export function litBy(focus: Focus, wiring: Wiring, open: ReadonlySet<string>): Lit | null {
  if (focus === null) return null;
  const lit = (features: Iterable<string>, entries: Iterable<string>, line: Lit["line"]): Lit => {
    const all = new Set([...entries].flatMap((id) => [id, wiring.shown(id, open)]));
    const path = new Set(
      [...all].flatMap((id) => [...wiring.above(id)]).filter((id) => !all.has(id)),
    );
    return { features: new Set(features), entries: all, path, line };
  };
  if ("feature" in focus) {
    const made = wiring.entriesOf(focus.feature);
    return lit(
      [focus.feature],
      made.flatMap((id) => [id, ...wiring.below(id)]),
      ({ feature }) => feature === focus.feature,
    );
  }
  if ("line" in focus)
    return lit(
      [focus.line.feature],
      [focus.line.entry],
      ({ feature, entry }) => feature === focus.line.feature && entry === focus.line.entry,
    );
  if ("unserved" in focus) {
    const tree = wiring.branches.find(({ id }) => id === focus.unserved);
    return lit(
      [],
      (tree?.unserved ?? []).flatMap((id) => [id, ...wiring.below(id)]),
      () => false,
    );
  }
  const branch = new Set([focus.entry, ...wiring.below(focus.entry)]);
  const holders = new Set(wiring.above(focus.entry));
  return lit(
    wiring.featuresOf(focus.entry),
    branch,
    ({ entry }) => branch.has(entry) || holders.has(entry),
  );
}

/** `39931` as `39,931`, in both languages. */
export const grouped = (value: number) => value.toLocaleString("en-US");

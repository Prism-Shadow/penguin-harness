/**
 * Which tree entries are made for which features: the order they stand in, what a fold hides, and
 * what belongs together when one of them is pointed at. Drawn by components/map/structure/.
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

/** An entry as a tree draws it. */
export interface Row extends TreeEntry {
  children?: Row[];
  /** This line stands for so many entries of its folder that every feature shares. */
  shared?: number;
}

export interface Branch extends Omit<Tree, "entries"> {
  entries: Row[];
}

/** The size of what lies in a folder; undefined where nothing in it has one. */
export function sizeOf(entries: readonly TreeEntry[]): number | undefined {
  const sizes = entries.flatMap(({ size, children }) => size ?? sizeOf(children ?? []) ?? []);
  return sizes.length > 0 ? sizes.reduce((sum, size) => sum + size, 0) : undefined;
}

/**
 * What every feature shares gets one line at the end of its folder, so that an open tree is what
 * the features are made of. A single one keeps its own line.
 */
function gatherShared(entries: readonly Row[], holder: string): Row[] {
  const shared = entries.filter(({ base }) => base);
  if (shared.length < 2) return [...entries];
  const size = sizeOf(shared);
  return [
    ...entries.filter(({ base }) => !base),
    {
      id: `${holder}/shared`,
      name: "",
      base: true,
      shared: shared.length,
      children: shared,
      ...(size === undefined ? {} : { size }),
    },
  ];
}

/**
 * Each level sorted by the features its entries serve, so that lines going the same way lie side
 * by side and few of them cross; what serves none comes after, what serves all comes last.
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
  /** `holder` is where the features of what holds the entry stand: it serves them as well. */
  const middle = (entry: TreeEntry, holder: number | undefined): number => {
    const all = below(entry);
    if (all.length > 0) return all.reduce((sum, at) => sum + at, 0) / all.length;
    if (entry.base) return features.length + 1;
    return holder ?? features.length;
  };
  const rows = (entries: readonly TreeEntry[], id: string, holder?: number): Row[] => {
    const sorted = entries
      .map((entry) => ({ entry, at: middle(entry, holder) }))
      .sort((a, b) => a.at - b.at)
      .map(({ entry, at }): Row => {
        const own = served.has(entry.id) ? middle({ ...entry, children: [] }, holder) : holder;
        return entry.children ? { ...entry, children: rows(entry.children, entry.id, own) } : entry;
      });
    return gatherShared(sorted, id);
  };
  return trees.map((tree) => ({ ...tree, entries: rows(tree.entries, tree.id) }));
}

/**
 * Which entries stand open when nobody has touched the trees: enough to see what each feature is
 * made of, not every command and file. In the data folder that is the way to an Agent's state.
 */
export function openAtFirst(branches: readonly Branch[]): Set<string> {
  const open = new Set<string>();
  const visit = (tree: TreeId, entries: readonly Row[], level: number) => {
    for (const entry of entries) {
      if (!entry.children || entry.shared !== undefined) continue;
      if (tree === "repo" ? level > 1 || entry.limit === undefined : !holdsState(entry)) continue;
      open.add(entry.id);
      visit(tree, entry.children, level + 1);
    }
  };
  for (const { id, entries } of branches) if (id === "repo" || id === "data") visit(id, entries, 1);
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

  /**
   * How much of a tree is made for a feature, as in the table of the features. Files and commands
   * belong to the nearest wire above them, and of commands only those that can be typed count; of
   * the other trees, the entries wired to the feature.
   */
  countOf(feature: string, tree: TreeId): number {
    const wired = this.entriesOf(feature).filter((id) => this.treeOf.get(id) === tree);
    if (tree !== "cli" && tree !== "data") return wired.length;
    return wired
      .flatMap((id) => [id, ...this.nearestTo(id)])
      .filter((id) => tree === "data" || !this.entries.get(id)!.children?.length).length;
  }

  /** What hangs below an entry without a wire of its own on the way. */
  private nearestTo(id: string): string[] {
    return (this.entries.get(id)!.children ?? [])
      .filter((child) => !this.own.get(child.id)?.size)
      .flatMap((child) => [child.id, ...this.nearestTo(child.id)]);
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

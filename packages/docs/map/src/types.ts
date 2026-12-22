/**
 * The Harness Map's data: what a content file may write, and what the map page reads.
 *
 * Code is the only source of structure. Names, counts, dependencies, commands, routes and default
 * values are extracted from the repository at build time; content adds what code cannot say (what
 * a thing is for, why, who should care). So the types come in pairs: an `Input` holds references
 * into the code, and the type without the suffix is the same record with them resolved.
 */

/** One text in both languages, each written for its reader. */
export interface Text {
  zh: string;
  en: string;
}

/** `planned` places are drawn dashed, and only with the "Planned" switch on. */
export type Status = "shipped" | "experimental" | "planned";

/** The world's eight regions, top to bottom. A region's id is the first segment of every id in it. */
export const REGION_IDS = [
  "scenarios",
  "entrances",
  "capabilities",
  "libraries",
  "engine",
  "extensions",
  "rules",
  "repositories",
] as const;
export type RegionId = (typeof REGION_IDS)[number];

export type NodeKind =
  | "region"
  | "group"
  | "scenario"
  | "entrance"
  | "capability"
  | "part"
  | "library"
  | "package"
  | "plugin"
  | "command"
  | "default"
  | "standard"
  | "stage"
  | "doc"
  | "repository";

/**
 * A value read from the code. `from` is `<extractor>:<argument>`:
 *
 * - `value:<path>#<name>[.key…]` a constant, or a member of an object literal, a class or an enum
 *   (for a function: a parameter's default, or a key of the object it returns); in a JSON file, a
 *   key path
 * - `env:<NAME>` an environment variable: its name, and where it is read
 * - `count:<what>` libraries, packages, plugins, commands, dependencies or skills in the code;
 *   scenarios, entrances, capabilities, defaults, standards, stages, docs or repositories on the
 *   map; `count:children:<node id>`; `count:files:<glob>`
 * - `route:<prefix>` an HTTP route group: its prefix, and where it is registered
 * - `version:release`, `version:package:<directory of packages/>` or `version:library/<name>`
 *
 * An unknown key, a missing file or a missing name fails the build.
 */
export interface FactRef {
  label: Text;
  from: string;
  /**
   * Optional wording around the value: `{ zh: "{} 个 Token", en: "{} tokens" }`. `{seconds}`,
   * `{minutes}`, `{hours}` and `{days}` convert milliseconds, `{KB}`, `{MB}` and `{GB}` bytes, and
   * `{%}` a ratio.
   */
  text?: Text;
}

/** A `FactRef` with its value, and the line it was read from when there is one. */
export interface Fact {
  label: Text;
  value: Text;
  path?: string;
  line?: number;
}

/** A place in the repository. `path` (a file or a directory) and `symbol` are checked to exist. */
export interface CodeRef {
  path: string;
  symbol?: string;
  role: Text;
}

/** The build adds the symbol's line. */
export interface CodePlace extends CodeRef {
  line?: number;
}

/** `href` starting with `/` is a page of this site; anything else is an absolute URL. */
export interface MapLink {
  label: Text;
  href: string;
}

interface NodeBase {
  /** Path-like and stable: it is the URL, `/map/<id>/`. Its first segment names the region. */
  id: string;
  /** null for a region only. Not necessarily the id's own prefix: moving a node keeps its URL. */
  parent: string | null;
  kind: NodeKind;
  title: Text;
  /** One plain sentence for a person: zh at most 30 characters, en at most 80. */
  line: Text;
  status: Status;
  /** 1 is visible from the parent's level, 2 one zoom deeper, 3 only in the detail panel. */
  weight: 1 | 2 | 3;
  icon?: string;
  /** Markdown, a few short paragraphs at most; the detail panel only. */
  more?: Text;
  links?: MapLink[];
}

/** What a content file writes for a place the code does not name by itself. */
export interface WrittenNode extends NodeBase {
  source?: undefined;
  /** The one number a region or a group shows. */
  stat?: FactRef;
  facts?: FactRef[];
  code?: CodeRef[];
}

/**
 * What a content file writes for something found in the code. `source` binds it, once:
 * `library:<dir>`, `package:<dir>`, `plugin:<dir>` or `command:<name>` (`command:agent`). Title,
 * line and the rest default to what the code says; `id` and `parent` place it.
 */
export type SourcedNode = Pick<NodeBase, "id" | "parent"> &
  Partial<Omit<WrittenNode, "id" | "parent" | "source">> & { source: string };

export type MapNodeInput = WrittenNode | SourcedNode;

/** A place on the map, as the page reads it. */
export interface MapNode extends NodeBase {
  source?: string;
  stat?: Fact;
  facts?: Fact[];
  code?: CodePlace[];
  /** Libraries and packages: height in the dependency graph, 0 = depends on no other. */
  layer?: number;
  /** Libraries, packages and plugins: lines of source, tests left out. */
  size?: number;
}

/**
 * `uses`: from depends on or calls to. `serves`: from is a way in to, or carries, to.
 * `ships`: from contains and delivers to. Most edges are extracted, or follow from a capability's
 * `code` paths; content adds one only where neither can tell.
 */
export interface MapEdge {
  from: string;
  to: string;
  kind: "uses" | "serves" | "ships";
}

export interface JourneyStep {
  /** The place on the map this step happens at. */
  node: string;
  do: Text;
  see: Text;
}

export interface Journey {
  id: string;
  title: Text;
  line: Text;
  steps: JourneyStep[];
  /** The end-to-end spec that walks it, a repository path. */
  test?: string;
}

export type BudgetKey = "libraries" | "packages" | "commands" | "dependencies";

export interface Budget {
  key: BudgetKey;
  limit: number;
  /** Why the limit is what it is; raising it says why here, in the same change. */
  reason: string;
}

/** What one content file exports. */
export interface ContentModule {
  nodes: MapNodeInput[];
  edges?: MapEdge[];
}

/** The whole map. */
export interface Atlas {
  /** The full commit id the map was read from, and its date (ISO 8601). */
  commit: string;
  date: string;
  version: string;
  nodes: MapNode[];
  edges: MapEdge[];
  journeys: Journey[];
  budgets: (Budget & { value: number })[];
}

/** A node without what only the detail panel shows. */
export type NodeSummary = Omit<MapNode, "more" | "facts" | "code" | "links"> & {
  /** Where it lives in the code, for a place that says so on the map itself; in the index only. */
  code?: Pick<CodeRef, "path" | "role">[];
};

/** In the page's own chunk: the world level, every region and the nodes named on it. */
export interface AtlasWorld extends Pick<Atlas, "commit" | "date" | "version" | "budgets"> {
  nodes: NodeSummary[];
}

/** Loaded after the first paint: every place by name, how they connect, and the journeys. */
export interface AtlasIndex extends Pick<Atlas, "edges" | "journeys"> {
  nodes: NodeSummary[];
}

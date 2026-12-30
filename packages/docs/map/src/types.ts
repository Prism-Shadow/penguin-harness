/**
 * The Harness Map's data: what a content file may write, and what the map page reads.
 *
 * Code is the only source of structure. Names, counts, dependencies, commands, routes and default
 * values are extracted from the repository at build time; content adds what code cannot say (what
 * a thing is for, why, who should care). So the types come in pairs: an `Input` holds references
 * into the code, and the type without the suffix is the same record with them resolved.
 */

import type { RepositoryGroup, RepositoryGuide } from "./repository";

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
  | "skill"
  | "command"
  | "folder"
  | "file"
  | "default"
  | "standard"
  | "principle"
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
  /**
   * One plain sentence for a person: zh at most 30 characters, en at most 80. On a capability a
   * short phrase, for it stands on one row of its box: 26 columns in zh (a Chinese character
   * takes two), 24 in en.
   */
  line: Text;
  /**
   * What a tree writes behind the name, a Chinese character taking two columns: at most 36 for a
   * command, a file or a folder of the data folder, 24 for the rest. Default: `line`.
   */
  note?: Text;
  status: Status;
  /** 1 is visible from the parent's level, 2 one zoom deeper, 3 only in the detail panel. */
  weight: 1 | 2 | 3;
  icon?: string;
  /** Markdown, a few short paragraphs at most; the detail panel only. */
  more?: Text;
  /**
   * What a person must know before relying on it, in one plain sentence: zh at most 45 characters,
   * en at most 120. The detail panel only.
   */
  caution?: Text;
  /**
   * How to begin, as two or three steps in their order, each one plain sentence naming what to
   * press: zh at most 45 characters, en at most 120. The detail panel only, before `links`.
   */
  begin?: Text[];
  links?: MapLink[];
  /** A scenario: the way an Agent takes through it, and how well it goes. */
  walk?: Walk;
  /**
   * In a tree: shared by every capability, or needed to make the product at all, so it gets no
   * wire. What has neither a wire nor this mark counts as serving no feature.
   */
  base?: true;
}

/** What a content file writes for a place the code does not name by itself. */
export interface WrittenNode extends NodeBase {
  source?: undefined;
  /** The one number a region or a group shows. */
  stat?: FactRef;
  facts?: FactRef[];
  code?: CodeRef[];
  /**
   * A capability or a part of one: the tree entries made for it that its `code` does not show, by
   * source (`command:config model`, `file:web.db`, `skill:goal/x`). See `Wire`. On a capability
   * also `repository:<name>`: another public repository that carries part of it.
   */
  wires?: string[];
  /**
   * A capability: the files and folders of the repository written for it, tests left out. The
   * longest path wins, so a folder of one capability may hold a part of another. No path is written
   * twice; what nobody owns counts as shared.
   */
  owns?: string[];
  /** A capability: how each of the two uses it, a phrase each. `null`: an Agent cannot. */
  usage?: { person: Text; agent: Text | null };
  /**
   * A capability: the one document each kind of Agent begins with. `developer` is its reference in
   * the Skill `penguin-harness-dev`, `agent` the text it reads to do a task with it. The document
   * of a person is the place itself: `line`, `more`, `caution` and `begin`.
   */
  guides?: Record<Exclude<Reader, "person">, DocumentRef>;
  /**
   * A capability: the rule that decides most when it is changed, in one line: at most 40 columns
   * in zh, a Chinese character taking two, and 60 in en.
   */
  principle?: Text;
  /** A capability: what else is written about it, by who reads it. */
  documents?: Record<Reader, DocumentRef[]>;
}

/** `person` uses PenguinHarness, `agent` runs in it, `developer` is a coding agent changing it. */
export type Reader = "person" | "agent" | "developer";

/**
 * A page of `packages/docs/content` (by its slug), a `SKILL.md` or another file of the repository.
 * It counts only if the whole of it, or the section named after `#`, is about the capability; both
 * are checked to exist. A section is named by its English heading, or by the anchor that makes:
 * `chat#steer-queue-or-interrupt`. A Skill that ships from another repository is
 * `skill:<plugin>/<name>`.
 */
export type DocumentRef = string;

export interface MapDocument {
  /** Of a section: the page's title and its own. */
  title: Text;
  /** By language, for a section's anchor is its heading. */
  href: Text;
  /** Characters of the page (in English), the section or the file, without its front matter. */
  size: number;
}

/** The document a reader begins with. A person's is a place of the map and has no `path`. */
export interface Guide {
  href: Text;
  /** Characters; in English a person's is counted in words. */
  size: Record<keyof Text, number>;
  /** Its file in the repository, without a section. */
  path?: string;
}

/** What a capability consists of, counted in the code. */
export interface Footprint {
  /** Lines of source as in `MapNode.size`: the sum of `code`. */
  lines: number;
  /** The paths it owns, the largest first. */
  code: { path: string; lines: number }[];
  /**
   * Commands that can be typed, without `penguin`: `session ls`. Here, in `skills` and in `data`
   * the nearest wire decides, as the longest path does in `code`.
   */
  commands: string[];
  skills: SkillSize[];
  /** Entries of the data folder's tree, by id. */
  data: string[];
  usage: { person: Text; agent: Text | null };
  principle?: Text;
  guides: Record<Reader, Guide>;
  documents: Record<Reader, MapDocument[]>;
}

/** In characters, as they go into the model's context; without the line numbers of `read_file`. */
export interface SkillSize {
  /** Its place on the map. */
  id: string;
  name: string;
  /** Its line in the list of Skills: in the context of every Agent that has the Skill. */
  always: number;
  /** SKILL.md without its head: read when the Skill is used. */
  used: number;
  /** The texts beside it, read one by one as needed. A script is run, not read. */
  further: number;
}

/**
 * What a content file writes for something found in the code. `source` binds it, once:
 *
 * - `library:<dir>`, `package:<dir>`, `plugin:<dir>`, `folder:<dir>` (of the repository root)
 * - `command:<name>`, the first word (`command:agent`)
 * - `skill:<plugin>/<name>`, or `skill:.agents/<name>`
 * - `file:<path>` in the data folder, a variable part in angle brackets: `projects/<project>`
 *
 * Title, line and the rest default to what the code says; `id` and `parent` place it.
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

/** A scenario: a way an Agent can take. */
export interface Walk {
  /** The way in one sentence, a clause a step: at most 110 characters in zh, 200 in en. */
  path: Text;
  /** The components it passes, in order: its route on the map. */
  route: string[];
  /** What to hand to an Agent so that it walks the way and reports the three numbers. */
  prompt: Text;
  /** What does not work yet, a phrase. */
  missing?: Text;
  /** The nightly spec that walks it. */
  test?: string;
  /** Filled by the build from `content/scenario-results.json`; absent: not measured. */
  measured?: { now: Measure; before?: Measure };
}

/** Quality, cost and speed of a scenario, from runs with a real model. */
export interface Measure {
  /** Runs in which every check passed, out of `runs`. */
  right: number;
  runs: number;
  /** US dollars a run, at the list price. */
  usd: number;
  /** Seconds until a run is done. */
  seconds: number;
}

/** `content/scenario-results.json`. */
export interface ScenarioResults {
  /** The day of the runs, `YYYY-MM-DD`, and the model they used. */
  date: string;
  model: string;
  /** The commits measured. */
  now: string;
  before: string;
  /** By the last part of a scenario's id. */
  scenarios: Record<string, { now: Measure; before?: Measure }>;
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

/** One line of a tree. Entries stand in the order the content files write them. */
export interface TreeEntry {
  /** Unique across the trees; the id of the place it shows, unless `place` names that. */
  id: string;
  /** The name as it is typed or listed: `session`, `traces/`, `penguin-plugin`. */
  name: string;
  /** A few words behind the name. A subcommand has none: its name says it. */
  note?: Text;
  children?: TreeEntry[];
  /**
   * `cli`: how many commands can be typed below it. `repo` and `skills`: lines of source, tests left
   * out; a plugin that is only text has none. `data`: never.
   */
  size?: number;
  /** Shared by every capability: it has no wire, and that is right. */
  base?: true;
  /** The place that explains it, where it has none of its own (a subcommand: its command). */
  place?: string;
  /** For a folder with a limit of its own: how many it holds, and how many it may. */
  count?: number;
  limit?: number;
}

export interface Tree {
  id: "cli" | "repo" | "data" | "skills";
  /** What the entries hang from: `penguin`, `~/.penguin/data/`. */
  root: string;
  entries: TreeEntry[];
  /** Commands that can be typed; libraries and packages; files and folders; Skills. */
  count: number;
  limit?: number;
  /** Ids of the entries that serve no feature: no wire at, above or below them, and not `base`. */
  unserved: string[];
}

/**
 * An entry is made for a feature. It holds for everything below the entry; a folded entry shows
 * the wires of what it hides. Never written twice on one branch.
 */
export interface Wire {
  /** A capability's id. */
  feature: string;
  /** A `TreeEntry`'s id. */
  entry: string;
}

/** The trees beside the world map, in this order. */
export const LEGEND_IDS = ["repositories", "files", "cli", "skills"] as const;
export type LegendId = (typeof LEGEND_IDS)[number];

/** What one tree says of an entry: its name and the tree's one number. */
export interface LegendEntry {
  /** Unique in its tree; the id of the place that explains it, where it has one. */
  id: string;
  name: string;
  /** Of an entry with children: all of it, the children included. */
  size: number;
  children?: LegendEntry[];
}

/**
 * A tree beside the world map. It shows one number and nothing else: lines of source of a
 * repository, tracked files of a folder, characters a command's `--help` prints, characters of a
 * `SKILL.md` without its head. An entry of size 0 is left out.
 */
export interface Legend {
  id: LegendId;
  /** The sum of the entries. */
  total: number;
  entries: LegendEntry[];
  /** `repositories` only: the day the other repositories were counted, `YYYY-MM-DD`. */
  measured?: string;
}

/**
 * What a component lights in each tree: the ids of all its entries, at any depth, and its own share
 * of the number. An entry that is folded away is seen in the one that holds it.
 */
export type Reach = Record<LegendId, { size: number; entries: string[] }>;

/** Which Skill for what, by who reads it. */
export interface SkillGuide {
  reader: Text;
  skills: GuideSkill[];
}

export interface GuideSkill {
  /** The Skill's place; missing for one that neither is in this repository nor ships with it. */
  id?: string;
  name: string;
  href?: string;
  /** When to use it. */
  use: Text;
  /** Skills it is easily taken for, and what tells them apart. */
  unlike?: { name: string; how: Text }[];
}

/** What a content file writes: a Skill with a place needs no `name` and `use`, the place says both. */
export interface GuideInput extends Omit<SkillGuide, "skills"> {
  skills: (Omit<GuideSkill, "name" | "use"> & Partial<Pick<GuideSkill, "name" | "use">>)[];
}

/** How somebody starts working on the code, in this repository or one of the others. */
export interface Repositories {
  groups: RepositoryGroup[];
  guides: RepositoryGuide[];
  /** What the button beside the title copies: from an empty folder to a running copy. */
  setupPrompt: Text;
}

export type BudgetKey = "libraries" | "packages" | "commands" | "dependencies" | "skills";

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
  trees: Tree[];
  wires: Wire[];
  legends: Legend[];
  /** By a capability's id, as `footprints`. */
  reach: Record<string, Reach>;
  footprints: Record<string, Footprint>;
  /** Of the scenarios' numbers. Missing until something is measured. */
  measurement?: Pick<ScenarioResults, "date" | "model">;
  /** Lines of source no capability owns, and all lines: the footprints and `shared` add up to it. */
  lines: { shared: number; all: number };
  guide: SkillGuide[];
  /** Missing until the content has it. */
  repositories?: Repositories;
}

/** A node without what only the detail panel shows. */
export type NodeSummary = Omit<
  MapNode,
  "note" | "more" | "caution" | "begin" | "facts" | "code" | "links"
>;

/** In the page's own chunk: the world map, the trees beside it, and the scenarios. */
export interface AtlasWorld extends Pick<
  Atlas,
  "commit" | "date" | "version" | "legends" | "reach" | "measurement"
> {
  /** Every region and the nodes named on it. */
  nodes: NodeSummary[];
  /** By a capability's id. The rest of a footprint is in the index. */
  footprints: Record<string, Pick<Footprint, "principle">>;
}

/** Loaded after the first paint: every place by name, how they connect, and what each is made of. */
export interface AtlasIndex extends Pick<Atlas, "edges" | "footprints"> {
  nodes: NodeSummary[];
}

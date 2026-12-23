/**
 * The views of the Harness Map: seven ordinary diagrams, one for each question a reader comes
 * with. What a view gets from the page (`ViewProps`) and what it says about itself (`ViewData`).
 */
import type {
  AtlasIndex,
  AtlasWorld,
  CodeRef,
  NodeSummary,
  Text,
} from "../../../../../docs/map/src/types";

/** In the order of their tabs. */
export const VIEW_IDS = [
  "architecture",
  "runtime",
  "task",
  "code",
  "ecosystem",
  "release",
  "conventions",
] as const;
export type ViewId = (typeof VIEW_IDS)[number];

export type NodeIndex = ReadonlyMap<string, NodeSummary>;

export interface ViewProps {
  nodes: NodeIndex;
  /** null until it has loaded; a view draws without it. */
  index: AtlasIndex | null;
  budgets: AtlasWorld["budgets"];
  /** A place's id, or `<view>:<own id>` for something the view alone knows: a step, a job. */
  selected: string | null;
  onSelect(id: string | null): void;
  planned: boolean;
  /** Steps of a worked example: a place's id to its number or numbers. */
  marks: ReadonlyMap<string, string> | null;
}

/** What a colour stands for, in every view the same. */
export type Tone =
  | "scenario"
  | "entrance"
  | "capability"
  | "library"
  | "engine"
  | "extension"
  | "storage"
  | "outside";

/** Something a view draws that is no place: a message, a job. The panel shows it like a place. */
export interface ViewItem {
  title: Text;
  /** One plain sentence. */
  line: Text;
  /** Markdown, a short paragraph or two. */
  more?: Text;
  code?: readonly CodeRef[];
  /** The places it has to do with, by id. */
  places?: readonly string[];
  /** Not in the product yet: drawn, and dashed, only with "Planned" on, as a planned place is. */
  planned?: boolean;
}

export interface ViewData {
  /** Every place the view draws, by id, planned ones included. */
  places(nodes: NodeIndex): readonly string[];
  /** What it draws besides, by its own id (without `<view>:`). */
  items?: Readonly<Record<string, ViewItem>>;
  /**
   * What stays strong when `id` is chosen, by id (`<view>:<own id>` for an item). Without this,
   * it is what the places' own connections say.
   */
  near?(id: string, nodes: NodeIndex, index: AtlasIndex | null): Iterable<string>;
  /** The colours to explain, when the diagram does not name them itself. */
  legend?: readonly Tone[];
}

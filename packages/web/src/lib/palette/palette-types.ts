/**
 * The vocabulary of the search palette: one panel for finding things and running commands. A
 * source (conversations, Agents, workspaces and files, apps, commands, settings) answers a query
 * with items; the panel groups them under the source's heading, highlights the match, and runs
 * the chosen item.
 */
import type { ReactNode } from "react";
import type { Chord } from "../shortcuts/types";

/** The filter tabs along the panel's foot, in order. `all` mixes every source. */
export const PALETTE_TABS = [
  "all",
  "conversations",
  "agents",
  "workspaces",
  "apps",
  "commands",
  "settings",
] as const;

export type PaletteTab = (typeof PALETTE_TABS)[number];

/** A tab a source belongs to: every one but `all`. */
export type PaletteSourceTab = Exclude<PaletteTab, "all">;

/**
 * Where the search looks. It only narrows the search: choosing a place never switches the app's
 * Project. `projectId` null is every Project the viewer has; `machine` is the server whose things
 * are searched: null for this computer, a machine's id, or `all` for this computer and every
 * machine the Project holds a connection to.
 */
export interface PalettePlace {
  projectId: string | null;
  machine: string | null | "all";
}

/** Whether `projectId`'s things are inside the place searched. */
export function inPlaceProject(place: PalettePlace, projectId: string | null): boolean {
  return place.projectId === null || place.projectId === projectId;
}

/** Whether a row on `machine` (null: this computer) is inside the place searched. */
export function inPlace(place: PalettePlace, machine: string | null): boolean {
  return place.machine === "all" || place.machine === machine;
}

/** What a source is asked. `text` is trimmed, without the scope prefix; empty asks for recents. */
export interface PaletteQuery {
  text: string;
  tab: PaletteTab;
  place: PalettePlace;
  /**
   * The panel's first frame is up. A deferred source does nothing heavy before it (no request, no
   * avatars): its rows are not shown until then, though it may say it is `available`.
   */
  ready: boolean;
}

/** A second thing an item can do (⌘Enter): an Agent's page beside a new chat with it. */
export interface PaletteSecondary {
  label: string;
  run: () => void;
}

export interface PaletteItem {
  /** Unique across the panel; sources prefix their own ids. */
  id: string;
  title: string;
  /** The name of what it opens, where the title says more ("Go to Agents"): typed, it names the item. */
  name?: string;
  /** Muted words after the title: where it is, what it does. */
  detail?: string;
  /**
   * Whether typing finds the item by its detail too (yes by default). A path is not: every folder
   * under one parent would match that parent's name.
   */
  detailFinds?: boolean;
  icon?: ReactNode;
  /**
   * The address of the place it opens, when that is one of the app's pages. The first group that
   * lists a place has it: a later group's row for the same place is left out.
   */
  place?: string;
  /** Words that find the item beyond its title and detail. */
  keywords?: readonly string[];
  /** A chord that runs the same command. */
  shortcut?: Chord | null;
  run: () => void;
  secondary?: PaletteSecondary;
  /**
   * What it is doing now, in a word at the row's end; `waits` when it is the person's turn. `short`
   * says it where the panel is narrow, so that the name keeps its room.
   */
  state?: { label: string; short?: string; waits?: boolean };
  /** Its actions act on the panel itself, which stays open (a recent search, run again). */
  staysOpen?: boolean;
}

export interface PaletteSourceResult {
  items: readonly PaletteItem[];
  /** An answer is on its way; the items shown are the last ones the source had. */
  pending?: boolean;
  /** Asking for some of it failed: the items are what is known without it. Asks again. */
  retry?: () => void;
  /** How many things there are, when `items` holds fewer of them. */
  total?: number;
  /** How many this group is about, of which `items` are the first: its heading says so. */
  of?: number;
  /** For a source that `starts`: the item the highlight begins on, when that is not the first. */
  start?: string;
  /** There may be more than the source can tell: the count is what it knows of, and says so. */
  more?: boolean;
  /**
   * The source has things to find although it shows no rows now (Settings, whose rows appear
   * only once something is typed). Without it, a source is offered only while it has rows.
   */
  available?: boolean;
}

/**
 * One source. `use` is a hook: it runs inside the open panel (the shell's providers above it) and
 * answers the query; it is mounted only while the panel is open, so nothing it reads is asked for
 * before someone opens the panel.
 */
export interface PaletteSource {
  id: string;
  tab: PaletteSourceTab;
  /** Its place among the groups of `all`; lower first. */
  order: number;
  heading: () => string;
  /**
   * The source answers after the panel's first frame (`query.ready`): it reads a server, a heavy
   * model or draws costly marks. The field and the sources that answer from memory paint first.
   */
  defer?: boolean;
  /** It has something to say only while nothing is typed: a few rows, all of them listed. */
  recentOnly?: boolean;
  /**
   * The heading over rows that come once its group stands on the page, where every row keeps its
   * place: they are listed below all of them.
   */
  laterHeading?: () => string;
  /**
   * While nothing is typed the highlight starts on this source's first item, or the one its answer
   * names (`start`), wherever in the list that stands. No row is listed before the source has
   * answered: its group would push them down.
   */
  starts?: boolean;
  use: (query: PaletteQuery) => PaletteSourceResult;
}

/** What opening the panel may ask for. */
export interface PaletteOpenOptions {
  /** The filter tab to open on; `all` when left out. */
  scope?: PaletteTab;
  /** Text to start with. */
  query?: string;
}

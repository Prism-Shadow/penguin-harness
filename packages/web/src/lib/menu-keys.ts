/**
 * The keys and the order of every menu on a thing (packages/kit/DESIGN.md §Menus).
 *
 * A verb has one letter, the same in every menu, so what a person learns on a conversation holds
 * on a file. A letter serves a second verb only where the first can't stand: a running app has no
 * name to change and no history to fork. The letter runs the entry only while its menu is open; a shortcut that works anywhere
 * (⌘N) is the registry's (lib/shortcuts).
 */

/** The verbs and their letters. */
export const MENU_KEY = {
  open: "o",
  newWindow: "w",
  /** A new thing in this one: a chat in a folder, a file in a directory. */
  new: "n",
  browse: "b",
  pin: "p",
  rename: "r",
  edit: "e",
  settings: "s",
  /** Remote control. */
  remote: "t",
  move: "m",
  /** One place on, towards the start or the end: where nothing is written, as in a mail list. */
  before: "k",
  after: "j",
  /** Out of the group it is in. */
  takeOut: "u",
  fork: "f",
  /** Copies what the thing is known by: its text, its path, its ID. */
  copy: "c",
  /** Beside a plain copy: the link's address. */
  copyLink: "l",
  /** Beside a copy that keeps the Markdown: the words alone. */
  copyPlain: "t",
  quote: "q",
  download: "d",
  archive: "a",
  remove: "backspace",
  /** A running app or a tab. */
  fullScreen: "f",
  reload: "r",
  mute: "m",
  close: "x",
  /** What went wrong with it. */
  error: "e",
  /** A page's hidden things, and its order as it came. */
  hidden: "h",
  defaults: "d",
} as const;

/** What a menu offers, in the order it offers it: the group that ends the thing comes last. */
const GROUPS = ["open", "change", "move", "copy", "remove"] as const;
export type MenuGroup = (typeof GROUPS)[number];

/**
 * The entries cut into their groups, in the menus' one order; within a group they keep the order
 * given. An entry with no group stands with the first.
 */
export function menuGroups<T extends { group?: MenuGroup }>(items: readonly T[]): T[][] {
  return GROUPS.map((group) => items.filter((item) => (item.group ?? GROUPS[0]) === group)).filter(
    (entries) => entries.length > 0,
  );
}

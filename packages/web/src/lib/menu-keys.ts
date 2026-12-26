/**
 * The keys and the order of every menu on a thing (packages/kit/DESIGN.md §Menus).
 *
 * A verb has one letter, the same in every menu, so what a person learns on a conversation holds
 * on a file. A letter serves a second verb only where the first can't stand: a running app has no
 * name to change, a directory no history to fork. The letter runs the entry only while its menu is
 * open; a shortcut that works anywhere (⌘N) is the registry's (lib/shortcuts).
 */

/** The verbs and their letters. */
export const MENU_KEY = {
  open: "o",
  newWindow: "w",
  /** A new thing in this one: a chat in a folder, a file in a directory. */
  new: "n",
  newFolder: "f",
  upload: "u",
  browse: "b",
  pin: "p",
  rename: "r",
  edit: "e",
  settings: "s",
  /** Brings a list up to date from where it came. */
  sync: "s",
  /** Takes this one, where the page asks for one. */
  select: "s",
  /** Remote control. */
  remote: "t",
  /** Tries a server or a model out. */
  test: "t",
  move: "m",
  /** One place on, towards the start or the end: where nothing is written, as in a mail list. */
  before: "k",
  after: "j",
  /** Out of the group it is in. */
  takeOut: "u",
  fork: "f",
  /** Copies what the thing is known by: its text, its path, its ID. */
  copy: "c",
  /** Beside a plain copy: the link's address, or the path of the file whose words it copies. */
  copyLink: "l",
  /** Beside a copy that keeps the Markdown: the words alone. */
  copyPlain: "t",
  paste: "v",
  /** Where text is what the menu is on; it stands with copying. */
  selectAll: "a",
  quote: "q",
  /** Hands a file to the message box. */
  addToChat: "a",
  /** Hands it over as a file: a download, an export. */
  download: "d",
  usage: "u",
  history: "h",
  /** Hands the making of it to an AI, in the menu of the ways to make a thing. */
  withAi: "a",
  /** Asks an AI to repair it. */
  fix: "f",
  /** Reports its error. */
  report: "i",
  archive: "a",
  remove: "backspace",
  /** A running app or a tab. */
  fullScreen: "f",
  reload: "r",
  mute: "m",
  close: "x",
  /** What went wrong with it. */
  error: "e",
  /** The order as it came. */
  defaults: "d",
  closeOthers: "o",
  /** A user's password. */
  resetPassword: "p",
  /** A channel. */
  leave: "l",
  invite: "i",
  members: "m",
  /** An employee. */
  budget: "b",
  thinking: "t",
  renew: "f",
} as const;

/**
 * What a menu offers, in the order it offers it: what is done with words selected in the thing comes
 * first, the group that ends the thing last.
 */
const GROUPS = ["selection", "open", "change", "move", "copy", "remove"] as const;
export type MenuGroup = (typeof GROUPS)[number];

/**
 * The entries cut into their groups, in the menus' one order; within a group they keep the order
 * given. An entry with no group stands with the ones that open.
 */
export function menuGroups<T extends { group?: MenuGroup }>(items: readonly T[]): T[][] {
  return GROUPS.map((group) => items.filter((item) => (item.group ?? "open") === group)).filter(
    (entries) => entries.length > 0,
  );
}

/**
 * The main process's end of the application menu's bridge (menu-bridge.ts): what each window's page
 * says it answers, and handing it a chosen entry. Pure — the IPC object is handed in — so it
 * unit-tests under plain vitest.
 *
 * What a page says is kept per page and forgotten when the page goes (a reload, a navigation), so
 * an entry is never handed to a page that has not said it is ready for it. A command chosen while
 * a page is still loading waits for it, for as long as a person would.
 *
 * A page's keys are taken as accelerators only in the exact form this file knows: they come from a
 * page, and Electron throws on a string it cannot read.
 */
import { MENU_CHANNEL, isMenuCommand } from "./menu-channel.js";
import type { MenuCommand } from "./menu-channel.js";

/** A page's commands, each with its accelerator, or null when it has none. */
export type MenuKeys = ReadonlyMap<MenuCommand, string | null>;

/** A window's page: its WebContents, reduced to what is sent there. */
export interface MenuPage {
  send(channel: string, ...args: unknown[]): void;
}

export interface MenuCommandsDeps<Event> {
  /** The page behind a message, when it is the App's own page in a window of the App; else null. */
  ownPage(event: Event): MenuPage | null;
  /** A page said something new: the menu is out of date. */
  changed(): void;
  now(): number;
}

export interface MenuCommands {
  /** The keys to draw: the last a page reported for each. They are the same in every window. */
  keys(): MenuKeys;
  /** Whether the page would do something for the command now; null while it has said nothing. */
  answers(page: MenuPage, id: MenuCommand): boolean | null;
  /** Hands the command to the page, or keeps it until the page is ready. */
  run(page: MenuPage, id: MenuCommand, byKey: boolean): void;
  /** Another page took the window. */
  navigated(page: MenuPage): void;
}

/** How long a command waits for a page that is loading; after that nobody expects it any more. */
export const MENU_WAIT_MS = 15_000;

const ACCELERATOR =
  /^(?:(?:Command|Control|Alt|Shift)\+)*(?:[A-Z0-9]|[`\-=[\]\\;',./]|F(?:[1-9]|1\d|2[0-4])|Plus|Space|Tab|Backspace|Delete|Insert|Return|Escape|Up|Down|Left|Right|Home|End|PageUp|PageDown|num\d)$/;

/** What a page reported, reduced to what the menu knows. */
export function menuKeysOf(value: unknown): MenuKeys {
  const keys = new Map<MenuCommand, string | null>();
  if (typeof value !== "object" || value === null) return keys;
  for (const [id, key] of Object.entries(value)) {
    if (!isMenuCommand(id)) continue;
    keys.set(id, typeof key === "string" && ACCELERATOR.test(key) ? key : null);
  }
  return keys;
}

export function installMenuCommands<Event>(
  ipc: { on(channel: string, listener: (event: Event, ...args: unknown[]) => void): unknown },
  deps: MenuCommandsDeps<Event>,
): MenuCommands {
  const reports = new WeakMap<MenuPage, { keys: MenuKeys; idle: ReadonlySet<unknown> }>();
  const waiting = new WeakMap<MenuPage, { id: MenuCommand; until: number }>();
  let latest: MenuKeys = new Map();
  // What a page has said, less what it said would do nothing now.
  const answered = (page: MenuPage, id: MenuCommand): boolean | null => {
    const report = reports.get(page);
    return report === undefined ? null : report.keys.has(id) && !report.idle.has(id);
  };
  ipc.on(MENU_CHANNEL.keys, (event, value, idle) => {
    const page = deps.ownPage(event);
    if (page === null) return;
    const keys = menuKeysOf(value);
    reports.set(page, { keys, idle: new Set(Array.isArray(idle) ? idle : []) });
    // A page that has signed out names no commands: their keys stay as they were.
    latest = new Map([...latest, ...keys]);
    const next = waiting.get(page);
    if (next !== undefined && answered(page, next.id)) {
      waiting.delete(page);
      if (deps.now() <= next.until) page.send(MENU_CHANNEL.run, next.id, false);
    }
    deps.changed();
  });
  return {
    keys: () => latest,
    answers: answered,
    run(page, id, byKey) {
      const answers = answered(page, id);
      if (answers === null) waiting.set(page, { id, until: deps.now() + MENU_WAIT_MS });
      else if (answers) page.send(MENU_CHANNEL.run, id, byKey);
    },
    navigated(page) {
      if (reports.delete(page)) deps.changed();
    },
  };
}

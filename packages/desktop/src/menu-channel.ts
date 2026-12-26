/**
 * The words the application menu and the page share: the two channels between them and the page's
 * commands the menu has an entry for. No imports, so the sandboxed preloads can carry it.
 *
 * The page keeps the one definition of a shortcut (packages/web/src/lib/shortcuts/registry.ts, and
 * the person's own bindings over it). It tells the shell which of its commands it answers and
 * which key runs each, and the shell draws those keys in the menu and hands a chosen entry back by
 * the command's name.
 */

export const MENU_CHANNEL = {
  /** Page → shell: the commands the page answers now, each with its key, or null without one. */
  keys: "penguin-menu:keys",
  /** Shell → page: run this command. */
  run: "penguin-menu:run",
} as const;

/**
 * The page's commands in the menu, by their ids in its registry. `app`: the command opens
 * something of its own, so with no window of the App in front the main window comes forward for it.
 * `window`: the command changes what is in front of the person, so without such a window its
 * entry is disabled. The page answers `dock.closeTab` only while the keyboard is in a panel with a
 * tab to close; the menu closes the window otherwise (app-menu.ts).
 */
export const MENU_COMMANDS = {
  "chat.new": "app",
  "settings.open": "app",
  "search.open": "app",
  "palette.toggle": "app",
  "find.open": "window",
  "find.all": "window",
  "sidebar.toggle": "window",
  "dock.toggleRight": "window",
  "dock.toggleBottom": "window",
  "terminal.toggle": "window",
  "appearance.reset": "window",
  "dock.closeTab": "window",
} as const satisfies Record<string, "app" | "window">;

export type MenuCommand = keyof typeof MENU_COMMANDS;

export function isMenuCommand(id: string): id is MenuCommand {
  return Object.hasOwn(MENU_COMMANDS, id);
}

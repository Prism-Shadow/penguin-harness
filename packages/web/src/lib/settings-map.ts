/**
 * Settings in eight pages by purpose, and the one table that says where everything went.
 *
 * `MOVED` maps an address of the old pages to its new one. Links, old page keys, search results
 * and an old address in the history all pass through it (`newPlace`, by way of `settingsPath` and
 * the route), so nobody who sends an old address has to know the new one. The most specific entry
 * wins: a row on a sub-page, the sub-page, a row, the page; what an entry does not name (the row,
 * a sub-page) goes along. A setting that left Settings lands on the screen that has it now.
 *
 * `NEW_SETTINGS` is off until every page is there: nobody sees half of it, and nobody is offered
 * a choice. A dev server or a test turns it on with `VITE_NEW_SETTINGS=1` in its environment.
 */
import { isDesktopShellWindow } from "./account-menu";
import type { SettingsGroupKey, SettingsTarget, SettingsViewer } from "./settings-categories";

/** Whether the eight pages are the Settings the app draws. */
export const NEW_SETTINGS: boolean = import.meta.env.VITE_NEW_SETTINGS === "1";

/** The pages, in sidebar order: what people change most stands first. */
export const SETTINGS_PAGES = [
  "appearance",
  "chat",
  "keyboard",
  "account",
  "access",
  "storage",
  "server",
  "general",
] as const;

export type SettingsPageKey = (typeof SETTINGS_PAGES)[number];

export const PAGE_GROUPS: ReadonlyArray<{
  key: SettingsGroupKey;
  categories: readonly SettingsPageKey[];
}> = [
  { key: "personal", categories: ["appearance", "chat", "keyboard", "account"] },
  { key: "agent", categories: ["access", "storage"] },
  { key: "server", categories: ["server"] },
  { key: "rest", categories: ["general"] },
];

export function isSettingsPage(raw: string | null | undefined): raw is SettingsPageKey {
  return (SETTINGS_PAGES as readonly string[]).includes(raw ?? "");
}

/** Whether `viewer` has `page`: all but the server's, which is an administrator's. */
export function pageVisible(page: SettingsPageKey, viewer: SettingsViewer): boolean {
  return page !== "server" || viewer.isAdmin;
}

/**
 * Whether `viewer` could open an old page's settings, which is who they are for on the new one: a
 * page now holds rows of both (Storage and its backup), so a search asks this of each row.
 */
export function oldPageOpen(category: string, viewer: SettingsViewer): boolean {
  if (category === "device") return isDesktopShellWindow(viewer);
  return (
    !["users", "sandbox", "network", "backup", "developer"].includes(category) || viewer.isAdmin
  );
}

/** A place in Settings, or the address of the screen that has the setting now, with its row. */
export type SettingsPlace = SettingsTarget | { outside: string; anchor?: string };

/** An entry of the table: the new page, with the row or sub-page where it has another name. */
type Moved =
  | { page: SettingsPageKey; sub?: readonly string[]; anchor?: string }
  | { outside: string; anchor?: string };

/** Old address (after `/settings/`) → new place. */
export const MOVED: Readonly<Record<string, Moved>> = {
  // General kept the language; the rest went where it shows.
  "general#send-shortcut": { page: "chat" },
  "general#activity-display": { page: "chat" },
  "general#tool-aliases": { page: "chat" },
  "general#launcher": { page: "chat" },
  "general#company-mode": { page: "account" },
  notifications: { page: "chat", anchor: "notifications" },
  // This device, About
  device: { page: "general", anchor: "tray-icon" },
  "device#browserBackend": { page: "access" },
  "device#agent-browser": { page: "access" },
  about: { page: "general", anchor: "version" },
  // Conversations & storage, Backup & move
  conversations: { page: "storage" },
  backup: { page: "storage", anchor: "backup" },
  // Users & organization, the Agent sandbox, Network & limits, Developer
  users: { page: "account", anchor: "users" },
  sandbox: { page: "access" },
  network: { page: "server" },
  developer: { page: "server", anchor: "agent-api" },
  // Plugins: what belongs to one place of the app is there. Any other plugin's options stay a page
  // of their own (`plugins/<package>`), which the App Center opens.
  plugins: { outside: "/plugins" },
  "plugins#plugin-sources": { outside: "/plugins?view=sources" },
  "plugins#module-requests": { outside: "/plugins?view=requests" },
  "plugins/sources": { outside: "/plugins?view=sources" },
  "plugins/requests": { outside: "/plugins?view=requests" },
  "plugins/@penguinharness/browser-automation#browser-links": { page: "chat" },
  "plugins/@penguinharness/browser-automation": { page: "access", anchor: "browser" },
  "plugins/@penguinharness/task-manager": { outside: "/tasks", anchor: "collect" },
  // Usage & costs
  usage: { outside: "/usage" },
  "usage#cost-center": { outside: "/usage" },
};

/** The page of what a plugin adds to an old page that is no page of Settings now (Usage & costs). */
const REST: SettingsPageKey = "general";

/** Where an old address is now; a new one is where it is. */
export function newPlace(target: SettingsTarget): SettingsPlace {
  const { category, sub = [], anchor } = target;
  const path = [category, ...sub].join("/");
  const row = anchor === undefined ? undefined : MOVED[`${path}#${anchor}`];
  // A sub-page without an entry (a contributed part's, a sandbox backend's) keeps its name on the
  // page its old one went to; a plugin's own page stays (`plugins/<package>`).
  const carries = MOVED[path] === undefined && category !== "plugins";
  let moved = row ?? MOVED[path] ?? (carries ? MOVED[category] : undefined);
  if (moved === undefined) return target;
  if (carries && sub.length > 0 && "outside" in moved) moved = { page: REST };
  if ("outside" in moved) {
    // An entry with a row says all of the place, as a row's own does; else the row goes along.
    const said = row !== undefined || moved.anchor !== undefined || anchor === undefined;
    return said ? moved : { ...moved, anchor };
  }
  const nextSub = moved.sub ?? (carries ? sub : []);
  // The row that was asked for; the entry's own names the part of the page the old one became.
  const nextAnchor = anchor ?? (nextSub.length > 0 ? undefined : moved.anchor);
  return {
    category: moved.page,
    ...(nextSub.length > 0 ? { sub: nextSub } : {}),
    ...(nextAnchor !== undefined ? { anchor: nextAnchor } : {}),
  };
}

/** The page a part joins that a plugin adds, under `key`, to `category` (an old name, mostly). */
export function pageOfPart(category: SettingsTarget["category"], key: string): string {
  const place = newPlace({ category, anchor: key });
  return "outside" in place ? REST : place.category;
}

/** Whether an address is one the table moves on. */
export function hasMoved(target: SettingsTarget): boolean {
  return newPlace(target) !== target;
}

/**
 * Settings as a route: `/settings/<category>[/<sub-page>…][#<row>]`, rendered in the window's
 * content area while the sidebar lists the categories. This module is the route's pure half — which
 * categories a viewer has, in what order and grouping, how a path reads, and where every old
 * Settings page key now lives — so the sidebar, the page, search and their tests apply one rule.
 *
 * A category the viewer may not open is left out entirely, never drawn disabled, and a request for
 * one resolves exactly like an unknown one (to the viewer's first category): nothing about what a
 * different account would have found there leaks. None of this is the boundary; the admin APIs
 * answer a non-admin with 403 whatever the browser renders.
 *
 * Old page keys (`requestSettings({ section })` from the app, a plugin, a deep link) keep working
 * through LEGACY_SETTINGS_KEYS. A key that is neither a category nor a legacy key may still be a
 * page a plugin contributed; the page resolves those once the contributions are known, so this
 * module sends them to `/settings?section=<key>`.
 *
 * With `NEW_SETTINGS` (settings-map.ts) the categories a viewer has are the eight pages, and every
 * address this module writes goes through the table of what moved. The old categories stay names
 * an address, a plugin or a search row may use.
 */
import { isDesktopShellWindow, type AccountMenuSession } from "./account-menu";
import {
  NEW_SETTINGS,
  PAGE_GROUPS,
  isSettingsPage,
  newPlace,
  pageVisible,
  type SettingsPageKey,
} from "./settings-map";

/** The categories, in sidebar order. */
export const SETTINGS_CATEGORIES = [
  "account",
  "usage",
  "conversations",
  "general",
  "appearance",
  "notifications",
  "keyboard",
  "device",
  "users",
  "sandbox",
  "network",
  "backup",
  "plugins",
  "developer",
  "about",
] as const;

/** A page an address may name: one of these, or one of the eight (settings-map.ts). */
export type SettingsCategoryKey = (typeof SETTINGS_CATEGORIES)[number] | SettingsPageKey;

/** A group of the sidebar, under its muted heading. */
export type SettingsGroupKey =
  | "account"
  | "app"
  | "admin"
  | "extend"
  | "about"
  // The eight pages' groups; the last has no heading.
  | "personal"
  | "agent"
  | "server"
  | "rest";

/**
 * The sidebar's groups, each under a muted heading (the reference's 账户偏好 / 管理 / 扩展管理): you
 * and your data; this app and this device; the server's own settings, an admin's; plugins and
 * developer; About, whose one row needs no heading of its own.
 */
const GROUPS: ReadonlyArray<{ key: SettingsGroupKey; categories: readonly SettingsCategoryKey[] }> =
  [
    { key: "account", categories: ["account", "usage", "conversations"] },
    {
      key: "app",
      categories: ["general", "appearance", "notifications", "keyboard", "device"],
    },
    { key: "admin", categories: ["users", "sandbox", "network", "backup"] },
    { key: "extend", categories: ["plugins", "developer"] },
    { key: "about", categories: ["about"] },
  ];

/** Who is looking, and from where. */
export interface SettingsViewer extends AccountMenuSession {
  readonly isAdmin: boolean;
}

/** What the installed modules and plugins bring, which some categories depend on. */
export interface SettingsContributions {
  /** Categories a contributed page asks to join (`SettingsSectionData.category`), for this viewer. */
  readonly categories: ReadonlySet<string>;
  /** Whether a plugin has a part every viewer may see (a personal part of a plugin page). */
  readonly personalPluginParts: boolean;
}

const NO_CONTRIBUTIONS: SettingsContributions = {
  categories: new Set(),
  personalPluginParts: false,
};

/** Whether `viewer` has `category` at all. */
export function categoryVisible(
  category: SettingsCategoryKey,
  viewer: SettingsViewer,
  contributions: SettingsContributions = NO_CONTRIBUTIONS,
): boolean {
  if (NEW_SETTINGS) return isSettingsPage(category) && pageVisible(category, viewer);
  switch (category) {
    // The desktop app's own window: the tray, the `penguin` command and the Agents' browser.
    case "device":
      return isDesktopShellWindow(viewer);
    case "users":
    case "sandbox":
    case "network":
    case "developer":
      return viewer.isAdmin;
    // The backup plugin's page; absent without the plugin.
    case "backup":
      return viewer.isAdmin && contributions.categories.has("backup");
    // A directory of plugin sources, module requests and plugin pages: an admin's, or a member's
    // when a plugin has a part for every viewer.
    case "plugins":
      return viewer.isAdmin || contributions.personalPluginParts;
    default:
      return true;
  }
}

/** The groups this viewer has, in sidebar order, each holding at least one category. */
export function visibleSettingsGroups(
  viewer: SettingsViewer,
  contributions: SettingsContributions = NO_CONTRIBUTIONS,
): ReadonlyArray<{ key: SettingsGroupKey; categories: readonly SettingsCategoryKey[] }> {
  return (NEW_SETTINGS ? PAGE_GROUPS : GROUPS)
    .map((group) => ({
      key: group.key,
      categories: group.categories.filter((c) => categoryVisible(c, viewer, contributions)),
    }))
    .filter((group) => group.categories.length > 0);
}

export function visibleSettingsCategories(
  viewer: SettingsViewer,
  contributions: SettingsContributions = NO_CONTRIBUTIONS,
): readonly SettingsCategoryKey[] {
  return visibleSettingsGroups(viewer, contributions).flatMap((group) => group.categories);
}

export function isSettingsCategory(raw: string | null | undefined): raw is SettingsCategoryKey {
  return (
    (SETTINGS_CATEGORIES as readonly string[]).includes(raw ?? "") ||
    (NEW_SETTINGS && isSettingsPage(raw))
  );
}

/**
 * Requested category -> the one to render: the request when the viewer has it, else their first
 * (the account, which everyone has). An unknown and a forbidden request resolve the same way.
 */
export function resolveSettingsCategory(
  raw: string | null | undefined,
  visible: readonly SettingsCategoryKey[],
): SettingsCategoryKey {
  return visible.find((c) => c === raw) ?? visible[0] ?? "account";
}

/** A place in Settings: a category, an optional sub-page under it, a row to scroll to. */
export interface SettingsTarget {
  category: SettingsCategoryKey;
  /** The sub-page under the category, as path segments (`["sources"]`, a plugin's package). */
  sub?: readonly string[];
  /** A row or card on the page (`proxy`, `password`): the URL's hash. */
  anchor?: string;
}

/** The address of a target: where it is now, when it moved, and maybe outside Settings. */
export function settingsPath(to: SettingsTarget, query?: Record<string, string>): string {
  const target = NEW_SETTINGS ? newPlace(to) : to;
  if ("outside" in target) {
    const [path, own = ""] = target.outside.split("?");
    const search = new URLSearchParams([
      ...new URLSearchParams(own),
      ...Object.entries(query ?? {}),
    ]).toString();
    return `${path}${search === "" ? "" : `?${search}`}${target.anchor === undefined ? "" : `#${target.anchor}`}`;
  }
  // A package keeps its `@scope/name` readable; anything a path segment cannot hold is escaped.
  const sub = (target.sub ?? []).map((s) =>
    s.replace(/[^\w@.~!$&'()*+,;=:/-]/g, (c) => encodeURIComponent(c)),
  );
  const path = ["/settings", target.category, ...sub].join("/");
  const search =
    query === undefined || Object.keys(query).length === 0
      ? ""
      : `?${new URLSearchParams(query).toString()}`;
  return `${path}${search}${target.anchor === undefined ? "" : `#${target.anchor}`}`;
}

/**
 * A pathname under `/settings` read back: the category segment (unchecked: it may be unknown or
 * forbidden) and the rest. `/settings` alone has no category: the category list on a phone, the
 * viewer's first category elsewhere.
 */
export function parseSettingsPath(
  pathname: string,
): { category: string | null; sub: string[] } | null {
  const match = /^\/settings(?:\/(.*))?$/.exec(pathname.replace(/\/+$/, ""));
  if (match === null) return null;
  const parts = (match[1] ?? "")
    .split("/")
    .filter((p) => p !== "")
    .map(decodeURIComponent);
  return { category: parts[0] ?? null, sub: parts.slice(1) };
}

/** Whether `pathname` is Settings. */
export function isSettingsPath(pathname: string): boolean {
  return parseSettingsPath(pathname) !== null;
}

/**
 * The Settings dialog's old page keys, each with the place it moved to. Pinned by
 * test/settings-categories.test.ts; a key leaves this table only when nothing can still send it.
 */
export const LEGACY_SETTINGS_KEYS = {
  profile: { category: "account" },
  account: { category: "account", anchor: "password" },
  general: { category: "general" },
  appearance: { category: "appearance" },
  shortcuts: { category: "keyboard" },
  archived: { category: "conversations", sub: ["archived"] },
  proxy: { category: "network", anchor: "proxy" },
  uploads: { category: "network", anchor: "uploads" },
  resourceLimits: { category: "network", anchor: "limits" },
  company: { category: "users", anchor: "company" },
  agentApi: { category: "developer", anchor: "agent-api" },
  plugins: { category: "plugins", sub: ["sources"] },
  moduleRequests: { category: "plugins", sub: ["requests"] },
  sandbox: { category: "sandbox" },
  users: { category: "users" },
  // Pages the bundled plugins contributed under their own keys.
  storage: { category: "conversations", anchor: "storage" },
  backup: { category: "backup" },
} as const satisfies Record<string, SettingsTarget>;

export type LegacySettingsKey = keyof typeof LEGACY_SETTINGS_KEYS;

/** A plugin page's old key: `plugin:<package>`. */
export const PLUGIN_PAGE_PREFIX = "plugin:";

/**
 * Where a request for an old key, a category or a plugin page lands; null for a key only the
 * contributions can place (a page a plugin contributed), which the page resolves itself.
 */
export function settingsTargetFor(section: string): SettingsTarget | null {
  // An old key first: `account` and `plugins` name a category now too, and a caller that still
  // sends them means the old page (the password, the plugin sources).
  if (Object.hasOwn(LEGACY_SETTINGS_KEYS, section)) {
    return LEGACY_SETTINGS_KEYS[section as LegacySettingsKey];
  }
  if (isSettingsCategory(section)) return { category: section };
  if (section.startsWith(PLUGIN_PAGE_PREFIX)) {
    const pkg = section.slice(PLUGIN_PAGE_PREFIX.length);
    return pkg === "" ? { category: "plugins" } : { category: "plugins", sub: [pkg] };
  }
  return null;
}

/** What a request may carry besides its page. */
export interface SettingsRequestOptions {
  /** The machine a page opens on (the sandbox, plugin sources); absent: this server. */
  machine?: string | null;
  /** A row or card to scroll to, overriding the alias's. */
  anchor?: string;
}

/** The address a request opens. */
export function settingsRequestPath(
  section: string | undefined,
  options: SettingsRequestOptions = {},
): string {
  const query: Record<string, string> = {};
  if (options.machine !== undefined && options.machine !== null) query.machine = options.machine;
  const target = section === undefined || section === "" ? null : settingsTargetFor(section);
  if (target === null) {
    // No page named (the account menu's row, ⌘,): the page opens the last category of this visit,
    // else the first. A key only the contributions can place goes along for the page to resolve.
    if (section !== undefined && section !== "") query.section = section;
    const search = new URLSearchParams(query).toString();
    return `/settings${search === "" ? "" : `?${search}`}${options.anchor === undefined ? "" : `#${options.anchor}`}`;
  }
  return settingsPath(
    options.anchor === undefined ? target : { ...target, anchor: options.anchor },
    query,
  );
}

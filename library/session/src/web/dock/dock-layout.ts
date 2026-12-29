/**
 * One conversation's docks as data: what stands in each, and the form it is stored in. Storage is
 * read as the app loads and people can write to it, so what is malformed degrades to an empty dock.
 */
import type { OpenPage } from "@prismshadow/penguin-web/internal";
import type { TileIconSource } from "@prismshadow/penguin-web/internal-hub";
import type { AppIconHue } from "@prismshadow/penguin-library-workbench";
import type { PanelId } from "./panel-registry";
import { foldLegacyTerminalTabs } from "./legacy-terminal-tabs";

export type DockPosition = "right" | "bottom";
export const POSITIONS = ["right", "bottom"] as const;

/** Panels are singletons: one tab per id within a conversation. */
export type DockTab = { kind: "panel"; panel: PanelId };

export const tabKey = (tab: DockTab): string => tab.panel;
export const tabOf = (panel: PanelId): DockTab => ({ kind: "panel", panel });
export const lastKey = (tabs: readonly DockTab[]): string | null => tabs.at(-1)?.panel ?? null;

/**
 * The shape of a panel id: lowercase words joined by hyphens, dots or slashes between segments for
 * a plugin's ("acme.kanban"). The registry isn't asked: a stored tab outlives its panel being
 * unknown for a while. A page's key starts with a colon and never has this shape.
 */
const PANEL_ID_PATTERN = /^[a-z][a-z0-9-]*(?:[./][a-z0-9-]+)*$/;
export const isPanelId = (key: string): boolean => key.length <= 100 && PANEL_ID_PATTERN.test(key);
export const isPageKey = (key: string): boolean => key.startsWith(":");

/**
 * A page shown in a tab, as the tab remembers it: enough to name the tab and to open the page
 * again. What another module vouched for (a Session's metadata) is asked anew.
 */
export type DockedPage = Pick<OpenPage, "id" | "kind" | "title" | "path" | "catalogDock"> & {
  /** The Project it was opened in; an app's key means nothing in another. */
  projectId: string;
  /** What an app's icon is drawn from: its tab wears it before the app runs again. */
  icon?: TileIconSource;
};

/** The native panel a page stands in for, and whether that has a tab of its own meanwhile. */
type Loan = { id: string; borrowed: boolean };
type KeptPage = { page: DockedPage; native?: Loan };

export interface DockAreaState {
  tabs: DockTab[];
  /** tabKey of the shown tab; a member, or null when empty. */
  active: string | null;
  /** On screen: with tabs it shows the active one, without them its start page. */
  open: boolean;
  /** The user closed this dock with its own controls and has not opened it since. */
  putAway: boolean;
  /** What it was before a page came to it, for when the page moves off again. */
  before?: Pick<DockAreaState, "active" | "open" | "putAway">;
}

/** What a tab came back with: the window's load, or its conversation's return in this one. */
export type BroughtBack = "load" | "return";

/** One conversation's arrangement; from `loans` on only this window knows it. */
export interface ScopeLayout {
  right: DockAreaState;
  bottom: DockAreaState;
  /** The dock touched last: the merged view's active tab follows it, and Ctrl+` targets it. */
  focus: DockPosition;
  /** The shell the terminal panel shows; null for the newest. */
  shell: string | null;
  /** What the page tabs show, by tab key. An entry without its tab is left over. */
  pages: Map<string, DockedPage>;
  /** The person opened the sidebar where the right dock had no room beside it: that is kept back. */
  sidebarFirst: boolean;
  /** Pages that stand in for a native panel, by tab key. */
  loans: Map<string, Loan>;
  focusBefore?: DockPosition;
  /** Tabs that were here before the conversation came on screen, until they are closed. */
  broughtBack: Map<string, BroughtBack>;
  fullscreen: DockPosition | null;
  /**
   * The right dock is open and not on screen: it came with its conversation, or the app opened it,
   * where there is no room for it beside the sidebar. A press on it, or a wider window, brings it.
   */
  keptBack: boolean;
}

const emptyArea = (): DockAreaState => ({ tabs: [], active: null, open: false, putAway: false });

export function emptyScope(): ScopeLayout {
  return {
    right: emptyArea(),
    bottom: emptyArea(),
    focus: "bottom",
    shell: null,
    pages: new Map(),
    sidebarFirst: false,
    loans: new Map(),
    broughtBack: new Map(),
    fullscreen: null,
    keptBack: false,
  };
}

export function findTab(
  key: string,
  within: ScopeLayout,
): { position: DockPosition; index: number } | null {
  for (const position of POSITIONS) {
    const index = within[position].tabs.findIndex((tab) => tabKey(tab) === key);
    if (index !== -1) return { position, index };
  }
  return null;
}

/** Takes a tab out of a dock; the last one left is in front if it was. */
export function dropTab(area: DockAreaState, key: string): void {
  area.tabs = area.tabs.filter((tab) => tabKey(tab) !== key);
  if (area.active === key) area.active = lastKey(area.tabs);
}

export function markBroughtBack(layout: ScopeLayout, by: BroughtBack): void {
  for (const key of [...layout.right.tabs, ...layout.bottom.tabs].map(tabKey))
    if (!layout.broughtBack.has(key)) layout.broughtBack.set(key, by);
}

type Bare = { tabs: readonly unknown[]; open: boolean; putAway?: boolean };
/** Whether neither dock holds, shows or remembers anything. */
const bare = (...areas: Bare[]): boolean =>
  areas.every((area) => area.tabs.length === 0 && !area.open && !area.putAway);

/** Whether an arrangement is not worth a storage entry: visiting a conversation leaves none. */
export const scopeIsEmpty = (s: ScopeLayout): boolean =>
  s.shell === null && bare(s.right, s.bottom);

type Fields = Partial<Record<string, unknown>>;

function sanitizeArea(raw: unknown, pages: ReadonlyMap<string, unknown>): DockAreaState {
  const area = (raw ?? {}) as Fields;
  const keys = new Set(
    (Array.isArray(area.tabs) ? area.tabs : []).filter(
      (key): key is string => typeof key === "string" && (pages.has(key) || isPanelId(key)),
    ),
  );
  const tabs = [...keys].map(tabOf);
  const active =
    typeof area.active === "string" && keys.has(area.active) ? area.active : lastKey(tabs);
  const open = area.open === true;
  return { tabs, active, open, putAway: !open && area.putAway === true };
}

const PAGE_KINDS: readonly unknown[] = ["window", "system", "catalog", "workbenches"];

const isServerPath = (value: unknown): value is string =>
  typeof value === "string" && /^\/(?![/\\])/.test(value);

/** A stored app icon, or undefined: a picture can only ever be asked of this server. */
export function sanitizeIcon(stored: unknown): TileIconSource | undefined {
  const { workbenchId, plugin, lucide, icon, colorIcon } = (stored ?? {}) as Fields;
  if (typeof workbenchId !== "string") return undefined;
  const picture = (value: unknown) => {
    const { url, tint } = (value ?? {}) as Fields;
    return isServerPath(url) ? { url, tint: tint === true } : undefined;
  };
  const { name, hue } = (lucide ?? {}) as Fields;
  const [image, color] = [picture(icon), picture(colorIcon)];
  return {
    workbenchId,
    ...(typeof plugin === "string" && { plugin }),
    ...(typeof name === "string" && {
      // A hue nothing knows gives the tile its default one.
      lucide: { name, ...(typeof hue === "string" && { hue: hue as AppIconHue }) },
    }),
    ...(image && { icon: image }),
    ...(color && { colorIcon: color }),
  };
}

/** A stored page, or null: a tab can only ever open a page of this app. */
function sanitizePage(key: string, stored: unknown): KeptPage | null {
  const { page: raw, native } = (stored ?? {}) as Fields;
  const page = (raw ?? {}) as Fields;
  const { id, kind, title, path, catalogDock, projectId } = page;
  if (typeof id !== "string" || key !== ":" + id || !PAGE_KINDS.includes(kind)) return null;
  if (typeof title !== "string" || typeof projectId !== "string") return null;
  if (!isServerPath(path)) return null;
  const icon = sanitizeIcon(page.icon);
  const loan = (native ?? {}) as Fields;
  return {
    page: {
      id,
      kind: kind as DockedPage["kind"],
      title,
      path,
      projectId,
      ...(catalogDock === true && { catalogDock }),
      ...(icon && { icon }),
    },
    ...(typeof loan.id === "string" &&
      isPanelId(loan.id) && { native: { id: loan.id, borrowed: loan.borrowed === true } }),
  };
}

export function sanitizeScope(key: string, stored: unknown): ScopeLayout {
  const scope = (foldLegacyTerminalTabs(key, stored) ?? {}) as Fields;
  const kept = new Map<string, KeptPage>();
  for (const [tab, value] of Object.entries((scope.pages ?? {}) as Record<string, unknown>)) {
    const page = sanitizePage(tab, value);
    if (page) kept.set(tab, page);
  }
  const right = sanitizeArea(scope.right, kept);
  const bottom = sanitizeArea(scope.bottom, kept);
  // A tab in both docks stays at the right.
  for (const tab of right.tabs) dropTab(bottom, tabKey(tab));
  const layout: ScopeLayout = {
    ...emptyScope(),
    right,
    bottom,
    focus: scope.focus === "right" ? "right" : "bottom",
    shell: typeof scope.shell === "string" && scope.shell !== "" ? scope.shell : null,
    pages: new Map([...kept].map(([tab, { page }]) => [tab, page])),
    // `bothHeld`: its name while both stood there, the dock squeezed.
    sidebarFirst: right.open && (scope.sidebarFirst === true || scope.bothHeld === true),
  };
  for (const [tab, { native }] of kept)
    if (native && findTab(tab, layout))
      layout.loans.set(tab, {
        id: native.id,
        borrowed: native.borrowed && findTab(native.id, layout) !== null,
      });
  markBroughtBack(layout, "load");
  return layout;
}

function storedArea(area: DockAreaState, pages: ReadonlyMap<string, unknown>) {
  const kept = (key: string) => isPanelId(key) || pages.has(key);
  const tabs = area.tabs.map(tabKey).filter(kept);
  const prior = area.active !== null && !kept(area.active) ? area.before : undefined;
  const prefer = prior?.active ?? area.active;
  return {
    tabs,
    active: prefer && tabs.includes(prefer) ? prefer : (tabs.at(-1) ?? null),
    // A dock put away while a page showed in it is stored away, whatever it was before the page.
    open: area.putAway ? false : (prior?.open ?? area.open),
    ...(area.putAway || prior?.putAway ? { putAway: true } : {}),
  };
}

/** An arrangement as storage keeps it, or null for one with nothing to keep. */
export function savedScope(s: ScopeLayout) {
  const right = storedArea(s.right, s.pages);
  const bottom = storedArea(s.bottom, s.pages);
  if (bare(right, bottom)) return null;
  const { active } = s[s.focus];
  const lost = active && !isPanelId(active) && !s.pages.has(active);
  const pages: Record<string, KeptPage> = {};
  for (const [key, page] of s.pages) {
    const native = s.loans.get(key);
    if (findTab(key, s)) pages[key] = { page, ...(native && { native }) };
  }
  return {
    right,
    bottom,
    focus: lost ? (s.focusBefore ?? s.focus) : s.focus,
    ...(s.shell !== null && { shell: s.shell }),
    ...(Object.keys(pages).length > 0 && { pages }),
    ...(s.sidebarFirst && { sidebarFirst: true }),
  };
}

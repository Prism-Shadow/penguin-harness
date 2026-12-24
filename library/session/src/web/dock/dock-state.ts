/**
 * State of the dock system, as a tiny module-level store.
 *
 * The dock is TWO surfaces — one on the right edge, one at the bottom of the chat page —
 * and every side element is a TAB in one of them: the subagents panel, the Workspace
 * files panel, the Memory panel, the Trace panel, the messaging panel, the scheduled-tasks
 * panel, the built-in browser and the command-line terminal. A dock
 * shows its tabs in a strip and renders the active one; an OPEN dock with no tabs shows its
 * start page instead (what can open here), which is what the toolbar's two pull-open buttons
 * land on on an empty dock, and what a dock shows once its last tab closes. Both docks can be
 * open at once, and any tab can live in either dock
 * (the panel kinds are singletons — one tab per kind within a conversation). A panel that
 * holds several things — the browser's pages, the terminal's shells — draws its own strip of
 * them inside its body; the store knows only the panel's tab, plus which shell the terminal
 * panel shows.
 *
 * The arrangement is SCOPED to the conversation it was made in, like each browser window
 * managing its own tabs: switching Sessions switches the whole arrangement, and no
 * conversation's tabs depend on another's. The shells behind the terminal panel belong to the
 * Session that created them and keep running while off screen; the panel lists that Session's
 * own (dock-terminal.ts), so nothing here has to keep another Session's out.
 * The draft page (scoped per Project) and pages with no Session use placeholder scopes; an
 * arrangement made while drafting is handed to the Session the first send creates
 * (adoptDockScope).
 * Everything persists (one localStorage entry for all windows, each writing what it changed;
 * least-recently-used scopes aging out), so a reload restores each conversation's docks. A page's
 * tab (an app, a Session tool, the App Center) is stored with what brings the page back
 * (`DockedPage`), written when it changes: the tab is there after a reload, and its page loads when
 * it is shown. Sizes are the exception: how wide/tall the user likes a dock is one preference, not
 * one per conversation.
 *
 * Closing a TAB removes it and leaves its dock where it is, on its start page once the last
 * one goes: only the dock's own controls put it away (its ×, the toolbar's toggle, the keyboard
 * command, Ctrl+` on the terminal it shows), or a move that carries its last tab elsewhere. The
 * dock's × hides the surface, keeping its tabs — and, through closedDockView, everything their
 * bodies hold — for the next open. A dock put away by those controls stays away until the user
 * opens it: a Session tool coming back with its Session (switching back to the conversation, a
 * reload, its definition arriving) takes its tab without bringing the dock forward
 * (attachDockPage); only an opening the user asked for does (revealDockPage). Below the desktop
 * breakpoint the two docks render as ONE merged bottom surface (a 320px-minimum right panel does
 * not fit a phone); the stored arrangement splits back apart when the window widens.
 *
 * The store knows panels by id alone. What an id names — its label, its mark, its body — is
 * the panel registry's (panel-registry.ts), so a tab whose panel this build has never heard of
 * (a plugin's, stored before the plugin loads) is kept as it is and rendered as a placeholder
 * until its definition arrives; only a key that cannot be a panel id at all is dropped.
 *
 * One surface at a time can be fullscreen. The right covers the Session, including the bottom
 * dock, and the bottom covers the center below the toolbar. Fullscreen stays in memory, so
 * switching away and back restores it; a reload or the breakpoint flipping clears it. A surface
 * enters it only with tabs, and it holds while that surface stays open — on its start page too,
 * once its last tab closes, since closing a tab changes what the dock shows and not its size —
 * and no dock it COVERS is brought forward (checked after every mutation, in commit()): the
 * bottom dock taking the stage under a fullscreen right dock drops it, so what was asked for is
 * seen rather than opening under the cover.
 *
 * A store (rather than component state) because the consumers live far apart: the chat
 * toolbar toggles the docks, the global hotkey flips the terminal panel, AppLayout points the
 * scope at the route's conversation, and the chat page renders the docks.
 */
import type { OpenPage } from "@prismshadow/penguin-web/internal";
import type { TileIconSource } from "@prismshadow/penguin-web/internal-hub";
import type { AppIconHue } from "@prismshadow/penguin-library-workbench";
import type { PanelId } from "./panel-registry";
import { DOCK_RATIO_MAX } from "./bottom-dock-size";
import { foldLegacyTerminalTabs } from "./legacy-terminal-tabs";

const LAYOUT_KEY = "penguin.dock.layout";
/** Scopes kept in storage; past that, the least recently touched conversations age out. */
const MAX_SCOPES = 40;
/** Windows' docks (`setDockScope`'s `windowKey`) are counted apart: neither ages the other out. */
const MAX_WINDOWS = 20;

export type DockPosition = "right" | "bottom";

/**
 * Panels are singletons — one tab per id within a conversation. Which panels exist, and whether
 * one is offered here (the built-in browser exists only in the desktop app), is the registry's
 * business; the store only carries their ids.
 */
export type { PanelId };

export type DockTab = { kind: "panel"; panel: PanelId };

export function tabKey(tab: DockTab): string {
  return tab.panel;
}

/**
 * The shape of a panel id: lowercase words joined by hyphens, with dots or slashes between
 * segments for a namespaced plugin panel ("acme.kanban", "acme/board"); the built-in ids all fit.
 * The store accepts any key of this shape without asking the registry, so a stored tab survives
 * its panel being unknown for a while.
 */
const PANEL_ID_PATTERN = /^[a-z][a-z0-9-]*(?:[./][a-z0-9-]+)*$/;
const PANEL_ID_MAX_LENGTH = 100;

export function isPanelId(key: string): boolean {
  return key.length <= PANEL_ID_MAX_LENGTH && PANEL_ID_PATTERN.test(key);
}

function parseTabKey(key: string): DockTab | null {
  return isPanelId(key) ? { kind: "panel", panel: key } : null;
}

/**
 * The bottom dock's HEIGHT is stored as a ratio of the chat page column; the height drawn from
 * it, clamped so the composer stays whole, is bottom-dock-size.ts's. The right dock's WIDTH is
 * not here: it is the shared side-panel width (use-panel-width.ts), unchanged from the pre-dock
 * panels.
 */
export const DEFAULT_DOCK_HEIGHT_RATIO = 0.4;
const DOCK_RATIO_MIN = 0.15;

function clampRatio(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_DOCK_HEIGHT_RATIO;
  return Math.min(DOCK_RATIO_MAX, Math.max(DOCK_RATIO_MIN, value));
}

/**
 * A page shown in a tab, as the tab remembers it: enough to name the tab and to open the page
 * again. What another module vouched for (a Session's metadata) is not kept; it is asked anew.
 */
export type DockedPage = Pick<OpenPage, "id" | "kind" | "title" | "path" | "catalogDock"> & {
  /** The Project it was opened in; an app's key means nothing in another. */
  projectId: string;
  /** What an app's icon is drawn from: its tab wears it before the app runs again. */
  icon?: TileIconSource;
};

interface KeptPage {
  page: DockedPage;
  /** The native panel this page stands in for (`openDockPage`), and whether that has its own tab. */
  native?: { id: string; borrowed: boolean };
}

const isPageKey = (key: string) => key.startsWith(":");

interface DockAreaState {
  tabs: DockTab[];
  /** tabKey of the shown tab; kept pointing at a member (or null when empty). */
  active: string | null;
  /** An open dock is on screen — with tabs it shows the active one, without it its start page. */
  open: boolean;
  /**
   * The user put this dock away with its own controls and has not opened it since. Only a closed
   * dock is put away; anything that opens it clears the mark (commit()).
   */
  putAway: boolean;
}

function emptyArea(): DockAreaState {
  return { tabs: [], active: null, open: false, putAway: false };
}

/** One conversation's arrangement — everything setDockScope swaps. */
interface ScopeLayout {
  right: DockAreaState;
  bottom: DockAreaState;
  /** The dock touched last: the merged view's active tab follows it, and Ctrl+` targets it. */
  focus: DockPosition;
  /**
   * The shell the terminal panel shows, by id; null for its default (the newest). Kept with the
   * arrangement so a reload shows the same shell; one that has gone falls back to the default.
   */
  shell: string | null;
  /** What the page tabs show, by tab key. An entry without its tab is left over and means nothing. */
  pages: Map<string, DockedPage>;
  /**
   * The person opened the sidebar where there was no room for it beside the open right dock, so the
   * dock is kept back, over a reload too: until it is asked for, there is room for both, or the
   * sidebar goes by hand.
   */
  sidebarFirst: boolean;
}

function emptyScope(): ScopeLayout {
  return {
    right: emptyArea(),
    bottom: emptyArea(),
    focus: "bottom",
    shell: null,
    pages: new Map(),
    sidebarFirst: false,
  };
}

/**
 * The scope the dock belongs to before any conversation is open — the login screen, a
 * settings page reached directly by URL. A real Session id never collides with it. The
 * draft page instead scopes to its route id ("new" / a parked draft id) qualified by its
 * Project (`<projectId>:new`), whose arrangement adoptDockScope hands to the Session the first
 * send creates.
 */
const NO_SCOPE = "~none";

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? (parsed as T) : fallback;
  } catch {
    return fallback; // node env / private mode / malformed entry: start from the default
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private-mode storage failures only cost persistence.
  }
}

/**
 * One stored dock, made safe to use. Storage is user-writable and survives across
 * versions, so a malformed entry has to degrade to an empty dock — this runs at module
 * load, where a throw would take the whole app down with it.
 */
function sanitizeArea(raw: unknown, pages: ReadonlyMap<string, unknown>): DockAreaState {
  const area = (raw ?? {}) as Partial<{
    tabs: unknown;
    active: unknown;
    open: unknown;
    putAway: unknown;
  }>;
  const tabs = (Array.isArray(area.tabs) ? area.tabs : [])
    .map((key) =>
      typeof key !== "string"
        ? null
        : pages.has(key)
          ? ({ kind: "panel", panel: key } satisfies DockTab)
          : parseTabKey(key),
    )
    .filter((tab): tab is DockTab => tab !== null);
  // One tab per key: a duplicated stored entry would render two strips fighting over one active.
  const seen = new Set<string>();
  const unique = tabs.filter((tab) => {
    const key = tabKey(tab);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const active =
    typeof area.active === "string" && unique.some((tab) => tabKey(tab) === area.active)
      ? area.active
      : unique.length > 0
        ? tabKey(unique[unique.length - 1]!)
        : null;
  const open = area.open === true;
  return { tabs: unique, active, open, putAway: !open && area.putAway === true };
}

const PAGE_KINDS: readonly unknown[] = ["window", "system", "catalog", "workbenches"];

const isServerPath = (value: unknown): value is string =>
  typeof value === "string" && /^\/(?![/\\])/.test(value);

/** A stored app icon, or undefined: a picture can only ever be asked of this server. */
function sanitizeIcon(stored: unknown): TileIconSource | undefined {
  type Fields = Partial<Record<string, unknown>>;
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
  const { page: raw, native } = (stored ?? {}) as { page?: unknown; native?: unknown };
  const page = (raw ?? {}) as Partial<Record<string, unknown>>;
  const { id, kind, title, path, catalogDock, projectId } = page;
  if (typeof id !== "string" || key !== ":" + id || !PAGE_KINDS.includes(kind)) return null;
  if (typeof title !== "string" || typeof projectId !== "string") return null;
  if (!isServerPath(path)) return null;
  const icon = sanitizeIcon(page.icon);
  const standsFor = (native ?? {}) as Partial<Record<string, unknown>>;
  return {
    page: {
      id,
      kind: kind as DockedPage["kind"],
      title,
      path,
      projectId,
      ...(catalogDock === true ? { catalogDock } : {}),
      ...(icon && { icon }),
    },
    ...(typeof standsFor.id === "string" && isPanelId(standsFor.id)
      ? { native: { id: standsFor.id, borrowed: standsFor.borrowed === true } }
      : {}),
  };
}

function sanitizeScope(key: string, stored: unknown): ScopeLayout {
  const scope = (foldLegacyTerminalTabs(key, stored) ?? {}) as Partial<Record<string, unknown>>;
  const kept = new Map<string, KeptPage>();
  for (const [tab, value] of Object.entries((scope.pages ?? {}) as Record<string, unknown>)) {
    const page = sanitizePage(tab, value);
    if (page) kept.set(tab, page);
  }
  const right = sanitizeArea(scope.right, kept);
  const bottom = sanitizeArea(scope.bottom, kept);
  // A panel key present in both docks keeps the right copy (sanitizeArea dedupes only within a dock).
  const rightKeys = new Set(right.tabs.map(tabKey));
  bottom.tabs = bottom.tabs.filter((tab) => !rightKeys.has(tabKey(tab)));
  if (bottom.active !== null && !bottom.tabs.some((tab) => tabKey(tab) === bottom.active))
    bottom.active = bottom.tabs.length > 0 ? tabKey(bottom.tabs[bottom.tabs.length - 1]!) : null;
  const layout: ScopeLayout = {
    right,
    bottom,
    focus: scope.focus === "right" ? "right" : "bottom",
    shell: typeof scope.shell === "string" && scope.shell !== "" ? scope.shell : null,
    pages: new Map([...kept].map(([tab, { page }]) => [tab, page])),
    // `bothHeld`: until 2026-12-24 both stood there, the dock squeezed.
    sidebarFirst: right.open && (scope.sidebarFirst === true || scope.bothHeld === true),
  };
  const loans = new Map<string, { id: string; borrowed: boolean }>();
  for (const [tab, { native }] of kept)
    if (native && findTab(tab, layout))
      loans.set(tab, {
        id: native.id,
        borrowed: native.borrowed && findTab(native.id, layout) !== null,
      });
  if (loans.size) contextualPanels.set(layout, loans);
  markBroughtBack(layout, "load");
  return layout;
}

// What a dock was before a page came to it, for when the page moves off to another conversation.
const beforePage = new WeakMap<
  DockAreaState,
  { active: string | null; open: boolean; putAway: boolean }
>();
const beforePageFocus = new WeakMap<ScopeLayout, DockPosition>();
// A contextual workbench can temporarily present a native panel already in this layout.
// It stands where that panel does, whose stored tab stays intact meanwhile.
const contextualPanels = new WeakMap<ScopeLayout, Map<string, { id: string; borrowed: boolean }>>();
export function borrowedDockPanel(key: string): string | undefined {
  const panel = contextualPanels.get(layout)?.get(key);
  return panel?.borrowed ? panel.id : undefined;
}

function standIn(key: string, nativeId: string | null): void {
  if (nativeId && isPanelId(nativeId)) {
    const panels = contextualPanels.get(layout) ?? new Map();
    const borrowed = panelDock(nativeId) !== null;
    panels.set(key, { id: nativeId, borrowed });
    contextualPanels.set(layout, panels);
    if (borrowed) instant += 1;
  }
}

/** The dock a page stands in: its own tab's, or that of the panel it stands in for. */
function pageHome(key: string, nativeId: string | null): DockPosition | null {
  return tabHome(key) ?? (nativeId === null ? null : panelDock(nativeId));
}

export function openDockPage(key: string, nativeId: string | null, position?: DockPosition): void {
  const target = position ?? pageHome(key, nativeId) ?? "right";
  standIn(key, nativeId);
  showDockPage(key, target);
}

/** Shows a page's tab where it stands, or moves it to the dock that asked for it. */
export function showDockPage(key: string, to?: DockPosition): void {
  const home = tabHome(key);
  if (to && home && to !== home) moveTab(key, to);
  else openPanel(key, to);
}

/** Who asked for a page: a dock (its "+", its start page), or a page standing in one. */
export interface PageAsker {
  to?: DockPosition | undefined;
  beside?: string | undefined;
}
/** The page asked for just now, and whether by the app (`offerPanel`); at most one is pending. */
let revealing: ({ key: string; offered: boolean } & PageAsker) | null = null;

/**
 * The user asked for this page (opening a tool beside a Session, docking a running app, choosing
 * a docked app or an App Center entry): when it pairs with its Session, its dock comes forward
 * even if the user had put it away. Called before the navigation that pairs it. The page opens in
 * the dock that asked for it (`to`), else where it stands, else in the dock of the page it was
 * asked from (`beside`), else on the right.
 */
export function revealDockPage(key: string, asker: PageAsker = {}): void {
  revealing = { key, offered: offering, ...asker };
}

/**
 * A page paired with the Session on screen takes its place in the dock (DockScope). `sameScope`
 * is false when the conversation has just come on screen. The page comes forward when the user
 * asked for it (revealDockPage), or when its dock is not put away — as it always did: a new page
 * opens, an existing tab is shown. A dock the user put away stays away when
 * the page only comes back with its Session (switching back, a reload) or its definition arrives:
 * a missing tab is added as the dock's shown tab, for the next open, and an existing one stays.
 * Unless the user asked for it, a right dock with no room beside the sidebar is kept back with it.
 * False when the page stays out of sight.
 */
export function attachDockPage(key: string, nativeId: string | null, sameScope: boolean): boolean {
  const asker = revealing?.key === key ? revealing : null;
  if (asker) revealing = null;
  const tab = tabHome(key);
  const position =
    asker?.to ??
    pageHome(key, nativeId) ??
    (asker?.beside === undefined ? null : tabHome(asker.beside)) ??
    "right";
  if (!asker && layout[position].putAway) {
    standIn(key, nativeId);
    if (tab === null) insertTab({ kind: "panel", panel: key }, position, false);
    commit();
    return false;
  }
  const show = () => {
    // Shown already, as when a reload brought it back.
    if (tab === position && isTabShown(key)) {
      if (!contextualPanels.get(layout)?.has(key)) standIn(key, nativeId);
      if (sameScope) activate(position, key);
      commit();
    } else if (tab !== position || sameScope) openDockPage(key, nativeId, position);
    else activateTab(key);
  };
  // After a reload it comes as it was left: away, too, where the sidebar took its place.
  if (asker ? asker.offered : !atStart || layout.sidebarFirst) offer(show);
  else show();
  return isDockVisible(position);
}

/**
 * Keeps what a page tab shows, for the next time this window loads: called when the page takes
 * its tab, when its address or title changes, and for an app when it runs and its icon is known
 * (until then the icon kept before stays). Says nothing to the listeners: nothing on screen reads
 * it while the page is open.
 */
export function keepDockPage(page: OpenPage, projectId: string, shown?: TileIconSource): void {
  const key = ":" + page.id;
  if (!findTab(key)) return;
  const { id, kind, title, path } = page;
  const icon = shown === undefined ? layout.pages.get(key)?.icon : sanitizeIcon(shown);
  const kept: DockedPage = {
    id,
    kind,
    title,
    path,
    projectId,
    ...(page.catalogDock && { catalogDock: true }),
    ...(icon && { icon }),
  };
  if (JSON.stringify(kept) === JSON.stringify(layout.pages.get(key))) return;
  layout.pages.set(key, kept);
  persist();
}

/**
 * The page a tab shows, as it was kept, in the docks on screen or those of `owner` (a conversation,
 * or its window by the window's page id); null for a panel's tab, and for one that isn't there.
 */
export function keptDockPage(key: string, owner = scope): DockedPage | null {
  const entry = owner === scope ? layout : scopes[owner];
  return entry && isPageKey(key) && findTab(key, entry) ? (entry.pages.get(key) ?? null) : null;
}

/** The kept page in front of each dock on screen, the dock touched last first; none for a panel. */
export function frontDockPages(): DockedPage[] {
  return dockViews()
    .sort((a, b) => Number(b.position === layout.focus) - Number(a.position === layout.focus))
    .map((view) => (view.activeKey === null ? null : keptDockPage(view.activeKey)))
    .filter((page) => page !== null);
}

/** What a tab came back with first: the window's load, or its conversation's return in this one. */
type BroughtBack = "load" | "return";

/** Tabs that were here before the conversation came on screen, until they are closed. */
const broughtBack = new WeakMap<ScopeLayout, Map<string, BroughtBack>>();

function markBroughtBack(entry: ScopeLayout, by: BroughtBack): void {
  const back = broughtBack.get(entry) ?? new Map<string, BroughtBack>();
  for (const key of [...entry.right.tabs, ...entry.bottom.tabs].map(tabKey))
    if (!back.has(key)) back.set(key, by);
  broughtBack.set(entry, back);
}

/** The key of a panel's tab, or of the page standing in for it. */
function standingFor(panel: string): string {
  const loans = [...(contextualPanels.get(layout) ?? [])];
  return loans.find(([, loan]) => loan.id === panel)?.[0] ?? panel;
}

/**
 * What brought a panel's tab (or the page standing in for it) back; null for one opened since its
 * conversation came on screen.
 */
export function panelBroughtBack(panel: string): BroughtBack | null {
  return broughtBack.get(layout)?.get(standingFor(panel)) ?? null;
}

/** A panel that came back is in use: from now on it is like one opened by hand. */
export function panelInUse(panel: string): void {
  broughtBack.get(layout)?.delete(standingFor(panel));
}

function storedArea(area: DockAreaState, pages: ReadonlyMap<string, unknown>) {
  const kept = (key: string) => isPanelId(key) || pages.has(key);
  const tabs = area.tabs.map(tabKey).filter(kept);
  const transient = area.active !== null && !kept(area.active);
  const prior = transient ? beforePage.get(area) : undefined;
  const prefer = prior?.active ?? area.active;
  return {
    tabs,
    active: prefer && tabs.includes(prefer) ? prefer : (tabs.at(-1) ?? null),
    // A dock put away while a page showed in it is stored away, whatever it was before the page.
    open: area.putAway ? false : (prior?.open ?? area.open),
    ...(area.putAway || prior?.putAway ? { putAway: true } : {}),
  };
}

function savedScope(s: ScopeLayout) {
  const right = storedArea(s.right, s.pages),
    bottom = storedArea(s.bottom, s.pages);
  if (
    !right.tabs.length &&
    !bottom.tabs.length &&
    !right.open &&
    !bottom.open &&
    !right.putAway &&
    !bottom.putAway
  )
    return null;
  const active = s[s.focus].active;
  const lost = active && !isPanelId(active) && !s.pages.has(active);
  const loans = contextualPanels.get(s);
  const pages: Record<string, KeptPage> = {};
  for (const [key, page] of s.pages) {
    const native = loans?.get(key);
    if (findTab(key, s)) pages[key] = { page, ...(native ? { native } : {}) };
  }
  return {
    right,
    bottom,
    focus: lost ? (beforePageFocus.get(s) ?? s.focus) : s.focus,
    ...(s.shell !== null ? { shell: s.shell } : {}),
    ...(Object.keys(pages).length ? { pages } : {}),
    ...(s.sidebarFirst ? { sidebarFirst: true } : {}),
  };
}

/** A scope as storage keeps it: with the conversation it is a window of, if it is one. */
type SavedEntry = NonNullable<ReturnType<typeof savedScope>> & { window?: string };
function savedEntry(key: string, s: ScopeLayout): SavedEntry | null {
  const value = savedScope(s);
  const window = windowScopes.get(key);
  return value && { ...value, ...(window !== undefined && { window }) };
}

interface StoredLayout {
  scopes: Record<string, unknown>;
  bottomRatio: unknown;
}

function loadStored(): { scopes: Record<string, ScopeLayout>; bottomRatio: number } {
  const raw = readJson<Partial<StoredLayout>>(LAYOUT_KEY, {});
  const scopes: Record<string, ScopeLayout> = {};
  if (typeof raw.scopes === "object" && raw.scopes !== null) {
    for (const [key, value] of Object.entries(raw.scopes)) {
      scopes[key] = sanitizeScope(key, value);
      const conversation = (value as { window?: unknown } | null)?.window;
      if (typeof conversation === "string") windowScopes.set(key, conversation);
    }
  }
  return {
    scopes,
    bottomRatio: clampRatio(typeof raw.bottomRatio === "number" ? raw.bottomRatio : NaN),
  };
}

/** A qualified window owns its layout separately from the historical bare Session id. */
const windowScopes = new Map<string, string>();
let { scopes, bottomRatio: ratio } = loadStored();
/**
 * What this window last read from storage or wrote there, by scope, and the ratio. The entry is one
 * for every window of the browser, so only what differs from this is written: a conversation
 * arranged in another window meanwhile stays as that one left it.
 */
const synced = new Map<string, string>();
let syncedRatio = ratio;
for (const [key, s] of Object.entries(scopes)) {
  const entry = savedEntry(key, s);
  if (entry) synced.set(key, JSON.stringify(entry));
}
/** Conversations deleted in this window: what their docks showed is not kept. */
const deleted = new Set<string>();
let scope = NO_SCOPE;
// Unpacked into a local rather than read through `scopes[scope]` everywhere: the reads
// are on every render path, and one live object per scope keeps switching cheap.
let layout: ScopeLayout = scopes[scope] ?? emptyScope();
/**
 * Fullscreen follows the arrangement, including a draft handed to its new Session. Weak keys
 * let evicted scopes go without a second retention list; the storage format stays unchanged.
 * A reload or breakpoint flip starts every arrangement in the normal layout.
 */
let fullscreenByLayout = new WeakMap<ScopeLayout, DockPosition>();

/**
 * Arrangements whose open right dock is kept back: it came with its conversation, or the app opened
 * it, where there is no room for it beside the sidebar. It stays open in the record, which is what
 * a wider window goes by; until then a press on it brings it, and the sidebar makes room.
 */
const keptBack = new WeakSet<ScopeLayout>();
/** What the shell says of an open right dock: whether it folds the sidebar, or both have room. */
type SidebarRoom = () => { folds: boolean; fits: boolean };
const NO_SHELL: SidebarRoom = () => ({ folds: false, fits: true });
let sidebarRoom = NO_SHELL;
/** What opens now does so without a press of the person. */
let offering = false;
function offer(open: () => void): void {
  offering = true;
  try {
    open();
  } finally {
    offering = false;
  }
}
/** The app is still at the page it came up with, which comes whole, as it was left. */
let atStart = true;

function settleKeptBack(): void {
  keptBack.delete(layout);
  if (sidebarRoom().folds) keptBack.add(layout);
  else layout.sidebarFirst = false;
}

/** The right dock is on screen again. */
function bring(): void {
  keptBack.delete(layout);
  layout.sidebarFirst = false;
  persist();
  notify();
}

/** What is kept back comes once the window has room for both, and not as it gets narrower. */
function bringIfRoom(): void {
  if (!keptBack.delete(layout)) return;
  if (sidebarRoom().fits) bring();
  else keptBack.add(layout);
}

/**
 * The person opened the sidebar, and there is no room for it beside the right dock: the dock is
 * kept back, open in the record, with everything in it as it is.
 */
export function giveSidebarRoom(): void {
  if (!isDockVisible("right")) return;
  keptBack.add(layout);
  layout.sidebarFirst = true;
  persist();
  notify();
}

/** The person put the sidebar away: a dock that is kept back for it, however it came to be, comes. */
export function sidebarPutAway(): void {
  if (isDockKeptBack()) bring();
}

/** The person went to another page (DockScope). */
export function leaveStart(): void {
  atStart = false;
}

/** The shell says what room there is; asked whenever a dock opens without a press. Returns its end. */
export function keepDockBack(room: SidebarRoom): () => void {
  sidebarRoom = room;
  // What went for the sidebar before a reload: the window is wider now, or the sidebar away.
  if (keptBack.delete(layout)) {
    if (room().folds) keptBack.add(layout);
    else bring();
  }
  window.addEventListener("resize", bringIfRoom);
  return () => {
    sidebarRoom = NO_SHELL;
    window.removeEventListener("resize", bringIfRoom);
  };
}

/** Whether the right dock is open in this conversation's record and kept back on screen. */
export function isDockKeptBack(): boolean {
  return layout.right.open && !isDockVisible("right");
}

/** Whether a scope's arrangement is worth a storage entry at all. */
function scopeIsEmpty(s: ScopeLayout): boolean {
  return (
    s.shell === null &&
    s.right.tabs.length === 0 &&
    s.bottom.tabs.length === 0 &&
    !s.right.open &&
    !s.bottom.open &&
    !s.right.putAway &&
    !s.bottom.putAway
  );
}

/**
 * A window of a conversation (a machine-qualified page of the same Session) keeps tabs of its
 * own, but which docks the user put away is the conversation's: each side takes the other's.
 */
function sharePutAway(from: ScopeLayout, to: ScopeLayout): void {
  for (const position of ["right", "bottom"] as const) {
    const away = from[position].putAway;
    if (away) to[position].open = false;
    to[position].putAway = away;
  }
  if (!to.right.open) to.sidebarFirst = false;
}

/** Writes the live layout back into the scope map and persists it. */
function persist(owner = scope, arrangement = layout): void {
  // An untouched scope is not worth a storage entry: visiting a conversation without ever
  // opening a dock would otherwise leave one behind for every conversation visited.
  if (scopeIsEmpty(arrangement) || deleted.has(windowScopes.get(owner) ?? owner)) {
    const { [owner]: _dropped, ...rest } = scopes;
    scopes = rest;
  } else {
    // Re-inserted last so key order is least-recently-touched first, which is what the cap
    // below evicts by.
    const { [owner]: _previous, ...rest } = scopes;
    scopes = { ...rest, [owner]: arrangement };
  }
  writeScopes(owner);
}

/**
 * Brings this window's changes into storage (`synced`); `touched` becomes the most recent there.
 * The size limits apply to saved layouts, the least recently touched first.
 */
function writeScopes(touched?: string): void {
  const stored = readJson<Partial<StoredLayout>>(LAYOUT_KEY, {});
  const saved = { ...(stored.scopes as Record<string, SavedEntry | undefined> | undefined) };
  for (const key of new Set([...synced.keys(), ...Object.keys(scopes)])) {
    const entry = scopes[key] ? savedEntry(key, scopes[key]) : null;
    const text = entry ? JSON.stringify(entry) : undefined;
    const changed = text !== synced.get(key);
    if (!changed && key !== touched) continue;
    const kept = changed ? entry : saved[key];
    delete saved[key];
    if (kept) saved[key] = kept;
    if (text === undefined) synced.delete(key);
    else synced.set(key, text);
  }
  const windowOf = (key: string) => windowScopes.get(key) ?? saved[key]?.window;
  for (const key of Object.keys(saved)) if (deleted.has(windowOf(key) ?? key)) delete saved[key];
  const windows = Object.keys(saved).filter((key) => windowOf(key) !== undefined);
  for (const key of windows.slice(0, -MAX_WINDOWS)) delete saved[key];
  const own = Object.keys(saved).filter((key) => windowOf(key) === undefined);
  for (const key of own.slice(0, -MAX_SCOPES)) {
    delete saved[key];
    const entry = scopes[key];
    if (entry && ![...entry.right.tabs, ...entry.bottom.tabs].some((t) => !isPanelId(tabKey(t))))
      delete scopes[key];
  }
  const bottomRatio = ratio === syncedRatio ? (stored.bottomRatio ?? ratio) : ratio;
  syncedRatio = ratio;
  writeJson(LAYOUT_KEY, { scopes: saved, bottomRatio });
}

/** The conversation is deleted: what its docks showed goes from storage, and does not come back. */
export function forgetDockScope(sessionId: string): void {
  deleted.add(sessionId);
  writeScopes();
}

const listeners = new Set<() => void>();
let version = 0;
let instant = 0;

function notify(): void {
  version += 1;
  for (const listener of [...listeners]) listener();
}

/**
 * The tail of every mutation: the layout reaches storage, the fullscreen state is checked
 * against what the mutation left on screen, and the listeners hear about it. One place, so no
 * action has to remember the check — a new action that ends in commit() is covered.
 */
function commit(): void {
  // Whatever opened a dock, it is no longer put away.
  for (const area of [layout.right, layout.bottom]) if (area.open) area.putAway = false;
  if (!keptBack.has(layout) || !layout.right.open) layout.sidebarFirst = false;
  const conversation = windowScopes.get(scope);
  if (conversation !== undefined) {
    const target = scopes[conversation] ?? emptyScope();
    sharePutAway(layout, target);
    if (scopes[conversation] === undefined && !scopeIsEmpty(target))
      scopes = { ...scopes, [conversation]: target };
  }
  persist();
  reconcileFullscreen();
  notify();
}

/** Monotonic change counter — subscribe with this snapshot to re-render on ANY change. */
export function dockVersion(): number {
  return version;
}

/**
 * Counter of changes that must NOT animate: scope switches (a context swap, not a
 * collapse gesture) and cross-dock moves (the tab jumps to the other edge — animating
 * the source's collapse and the target's expansion would read as two motions for one
 * action), which includes a window that becomes narrow enough for one dock, or wide enough
 * for two again. The renderer compares it across updates: bumped together with the change ⇒
 * apply the new layout instantly; otherwise play the expand/collapse transition.
 */
export function instantVersion(): number {
  return instant;
}

export function subscribeDock(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// -------------------------------------------------------------------------------- scope

/**
 * Points the dock at a conversation (or a placeholder off one). Everything on screen
 * changes with it; the shells behind the terminal panel are untouched, so switching away and
 * back costs nothing. A dock arranged before a conversation was chosen (the `~none`
 * placeholder — /chat resolves to a Session a moment after it loads) is handed to the
 * conversation that is chosen, never clobbering one that has an arrangement of its own.
 */
export function setDockScope(next: string | null, windowKey?: string): void {
  const target = windowKey ?? next ?? NO_SCOPE;
  if (next && windowKey) windowScopes.set(windowKey, next);
  if (target !== scope) catchUp(target);
  if (next && windowKey) {
    const conversation = next === scope ? layout : scopes[next];
    const arrangement = scopes[windowKey] ?? emptyScope();
    if (conversation !== undefined) sharePutAway(conversation, arrangement);
    if (scopes[windowKey] === undefined && !scopeIsEmpty(arrangement))
      scopes = { ...scopes, [windowKey]: arrangement };
  }
  switchScope(target, !windowKey && scope === NO_SCOPE);
}

/**
 * Takes over what another window made of a conversation since this one last read or wrote it, as
 * it comes on screen; what was changed here and is not written yet stays. Of two windows showing
 * the same conversation, the last to change it decides.
 */
function catchUp(key: string): void {
  const saved = (s: ScopeLayout | undefined) => {
    const entry = s && savedEntry(key, s);
    return entry ? JSON.stringify(entry) : undefined;
  };
  const stored = readJson<Partial<StoredLayout>>(LAYOUT_KEY, {}).scopes?.[key];
  if (!stored || saved(scopes[key]) !== synced.get(key)) return;
  const theirs = sanitizeScope(key, stored);
  const text = saved(theirs);
  if (text === undefined || text === synced.get(key)) return;
  scopes = { ...scopes, [key]: theirs };
  synced.set(key, text);
}

/**
 * The draft `from` has become a real Session (or a Session's id self-healed into a new one):
 * its arrangement moves to the new id, never clobbering one the new id already has. Called at
 * the points that turn a draft into a Session (its send paths, and a self-heal renaming a
 * session id), not on any navigation away from the draft.
 *
 * Those points come after network round trips, and the person may have moved on meanwhile. True
 * when they are still on `from` — its docks are the ones on screen, and `stillOpen` (the page
 * that asked is still mounted) says it is the same page, not a new draft of the same Project
 * reusing the scope: the docks follow to the new id, and the caller takes the route there too.
 * False otherwise: the person stays where they are, the docks on screen are left alone, and
 * `from`'s stored arrangement moves to the new id unless the page on screen is using it.
 */
export function adoptDockScope(from: string, sessionId: string, stillOpen = true): boolean {
  if (from === scope) {
    if (!stillOpen) return false;
    switchScope(sessionId, true);
    return true;
  }
  const staged = scopes[from];
  if (from === sessionId || staged === undefined || scopes[sessionId] !== undefined) return false;
  const { [from]: _moved, ...rest } = scopes;
  scopes = { ...rest, [sessionId]: staged };
  writeScopes();
  // Already on the new id, with nothing arranged there yet: what moved is what it shows.
  if (sessionId === scope) {
    layout = staged;
    reconcileFullscreen();
    notify();
  }
  return false;
}

function switchScope(target: string, mayHandOver: boolean): void {
  if (target === scope) return;
  instant += 1;
  persist();
  const staged = scopes[scope];
  // Never clobbers: a target with an arrangement of its own keeps it.
  const handedOver = mayHandOver && staged !== undefined && scopes[target] === undefined;
  if (handedOver) {
    const { [scope]: _moved, ...rest } = scopes;
    scopes = { ...rest, [target]: staged };
    // The move has to reach storage here. persist() above wrote the map under the OLD
    // key; leaving it at that means a reload reads the arrangement back under a key
    // nothing routes to — and, for a draft, hands it to the next draft instead.
    writeScopes();
  }
  scope = target;
  layout = scopes[scope] ?? emptyScope();
  if (!handedOver) markBroughtBack(layout, "return");
  // The incoming arrangement's fullscreen is checked against what it holds now.
  reconcileFullscreen();
  if (!handedOver) {
    if (!atStart) settleKeptBack();
    else if (layout.sidebarFirst) keptBack.add(layout);
  }
  notify();
}

/**
 * The scope of the conversation a route names (`/chat/:sessionId`): a Session's id, or a draft's,
 * qualified by its Project. A route without one has none.
 */
export function dockScopeOf(routeId: string | null, projectId: string | null): string | null {
  const provisional = routeId === "new" || routeId?.startsWith("draft-");
  return provisional ? `${projectId ?? "~none"}:${routeId}` : routeId;
}

/** Whether the docks on screen are those of this scope, or of this page where it has its own. */
export function matchesDockOwner(owner: string | null, pageId?: string): boolean {
  return scope === (pageId?.startsWith("scoped-chat:") ? pageId : (owner ?? NO_SCOPE));
}

/** The scope on screen (tests and diagnostics; components never need it). */
export function currentDockScope(): string {
  return windowScopes.get(scope) ?? scope;
}

/** Whether the docks on screen are a conversation's: neither a draft's, nor those of no page. */
export function isSessionScope(): boolean {
  const on = currentDockScope();
  return on !== NO_SCOPE && !on.includes(":");
}

/**
 * Whether a page with docks is on screen. Pages without them (organization pages, login, the
 * standalone /terminal page) sit on the `~none` placeholder, where a dock command would act on
 * nothing visible — or worse, spawn shells into an arrangement the next conversation inherits.
 */
export function docksOnScreen(): boolean {
  return scope !== NO_SCOPE;
}

// ------------------------------------------------------------------------------- narrow

/** The window's width (px) from which the right dock and the bottom one are two. */
export const MERGED_BELOW = 1024;
/**
 * Below {@link MERGED_BELOW} the docks merge into one bottom surface. The store owns the media
 * query so every narrow-aware decision (merged active, toggle semantics, the view models) lives in
 * one place; components just render dockViews().
 */
let narrow = false;
if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
  const query = window.matchMedia(`(max-width: ${MERGED_BELOW - 0.02}px)`);
  narrow = query.matches;
  query.addEventListener("change", (event) => {
    narrow = event.matches;
    // Every tab changes its dock with this, as in a cross-dock move.
    instant += 1;
    // The surfaces are re-cut at the breakpoint (two docks ↔ one merged view), so the surface
    // that was fullscreen no longer exists as such; the user re-enters on the new one if wanted.
    fullscreenByLayout = new WeakMap();
    // Two docks again: the right one takes its place beside the page only where the sidebar stays.
    if (!narrow) settleKeptBack();
    notify();
  });
}

export function isNarrow(): boolean {
  return narrow;
}

// ------------------------------------------------------------------------------ getters

function area(position: DockPosition): DockAreaState {
  return layout[position];
}

function findTab(
  key: string,
  within: ScopeLayout = layout,
): { position: DockPosition; index: number } | null {
  for (const position of ["right", "bottom"] as const) {
    const index = within[position].tabs.findIndex((tab) => tabKey(tab) === key);
    if (index !== -1) return { position, index };
  }
  return null;
}

/** The dock a tab lives in (open or not), or null when no dock holds it. */
export function tabHome(key: string): DockPosition | null {
  return findTab(key)?.position ?? null;
}

/** Whether a dock occupies its edge. An open dock with no tabs shows its start page. */
export function isDockVisible(position: DockPosition): boolean {
  return opens(layout, position);
}

function opens(of: ScopeLayout, position: DockPosition): boolean {
  return of[position].open && !(position === "right" && keptBack.has(of));
}

export function dockTabs(position: DockPosition): DockTab[] {
  return area(position).tabs;
}

export function dockActiveKey(position: DockPosition): string | null {
  return area(position).active;
}

/** Whether a dock has anything to show at all — the closed merged view's counterpart to visibility. */
function hasTabs(position: DockPosition): boolean {
  return area(position).tabs.length > 0;
}

/**
 * The merged view's active tab: the focused dock's active when that dock counts, else the
 * other's. What "the shown tab" means below the breakpoint. `counts` is what being on
 * screen means for the view being built — visibility for the merged view the docks render,
 * having tabs at all for the closed one that only keeps its panels mounted.
 */
function mergedActiveKey(counts: (position: DockPosition) => boolean): string | null {
  const first = layout.focus;
  const second: DockPosition = first === "right" ? "bottom" : "right";
  if (counts(first) && area(first).active !== null) return area(first).active;
  if (counts(second)) return area(second).active;
  return null;
}

/** One renderable dock: where it sits, what its strip lists, which tab shows. */
export interface DockView {
  position: DockPosition;
  /** True for the narrow merged view (its strip spans both docks; its × hides both). */
  merged: boolean;
  tabs: DockTab[];
  activeKey: string | null;
}

/**
 * The docks to render right now. Wide: one view per open dock. Narrow: a single merged
 * bottom view listing every open dock's tabs (bottom's first — it is the surface the
 * merged view inherits). An open dock with no tabs renders its start page.
 */
function projectedView(position: DockPosition): DockView {
  const { tabs, active } = area(position);
  const loans = contextualPanels.get(layout);
  if (!loans?.size) return { position, merged: false, tabs, activeKey: active };
  const borrowed = new Set(
    [...loans.values()].filter((panel) => panel.borrowed).map((panel) => panel.id),
  );
  const shown = tabs.filter((tab) => !borrowed.has(tabKey(tab)));
  const activeKey = active && borrowed.has(active) ? (shown.at(-1)?.panel ?? null) : active;
  return { position, merged: false, tabs: shown, activeKey };
}

export function dockViews(): DockView[] {
  const views = (["right", "bottom"] as const)
    .filter(isDockVisible)
    .map(projectedView)
    .filter((view) => view.tabs.length || !hasTabs(view.position));
  if (!narrow || !views.length) return views;
  const selected =
    views.find((view) => view.position === layout.focus && view.activeKey) ?? views[0]!;
  return [
    {
      position: "bottom",
      merged: true,
      tabs: views.reverse().flatMap((view) => view.tabs),
      activeKey: selected.activeKey,
    },
  ];
}

/**
 * The view a CLOSED dock would render if it opened. The chat page keeps a collapsed dock's
 * node mounted on this, so hiding costs no panel state: the file preview, the editor draft
 * and the shell on screen are all still there on the way back. Null when there is nothing
 * to keep — the dock is open (dockViews() lists it then), it has no tabs, or it is the
 * narrow layout's right dock, whose tabs the merged bottom view carries. A dock that is only
 * kept back stays with its start page, too: the sidebar can turn back while the dock is still
 * on its way out, and one that is new then would stand in its place at once.
 */
export function closedDockView(position: DockPosition): DockView | null {
  if (narrow) {
    if (position === "right" || isDockVisible("right") || isDockVisible("bottom")) return null;
    const tabs = [...projectedView("bottom").tabs, ...projectedView("right").tabs];
    if (tabs.length === 0) return null;
    return { position: "bottom", merged: true, tabs, activeKey: mergedActiveKey(hasTabs) };
  }
  if (isDockVisible(position)) return null;
  const view = projectedView(position);
  const stays = !hasTabs(position) && position === "right" && isDockKeptBack();
  return view.tabs.length || stays ? view : null;
}

/** Whether a tab is the one actually on screen (narrow-aware — what a toggle closes). */
export function isTabShown(key: string): boolean {
  const home = tabHome(key);
  if (home === null || !isDockVisible(home)) return false;
  return narrow ? mergedActiveKey(isDockVisible) === key : area(home).active === key;
}

/** Whether a tab sits in a visible dock at all (shown or behind another tab). */
export function isTabOnScreen(key: string): boolean {
  const home = tabHome(key);
  return home !== null && isDockVisible(home);
}

// ------------------------------------------------------------------------------ actions

function activate(position: DockPosition, key: string): void {
  if (revealing?.key === key) revealing = null;
  const state = area(position);
  const shown = isDockVisible(position);
  state.active = key;
  state.open = true;
  // What the app opens by itself neither folds the sidebar nor undoes the person's own choice of it.
  if (position === "right" && !(offering && (shown || layout.sidebarFirst))) {
    keptBack.delete(layout);
    if (offering && sidebarRoom().folds) keptBack.add(layout);
  }
  layout.focus = position;
}

/** Brings an existing tab on screen: opens its dock, makes it active, focuses its dock. */
export function activateTab(key: string): void {
  const found = findTab(key);
  if (!found) return;
  activate(found.position, key);
  commit();
}

/** Adds a tab (moving it from the other dock) and shows it, or with `show` false only selects it. */
function insertTab(tab: DockTab, position: DockPosition, show = true): void {
  const key = tabKey(tab);
  if (!isPanelId(key)) {
    const area = layout[position];
    if (!area.active || isPanelId(area.active))
      beforePage.set(area, { active: area.active, open: area.open, putAway: area.putAway });
    if (!layout[layout.focus].active || isPanelId(layout[layout.focus].active!))
      beforePageFocus.set(layout, layout.focus);
  }
  const existing = findTab(key);
  if (existing && existing.position !== position) {
    layout[existing.position].tabs = layout[existing.position].tabs.filter(
      (t) => tabKey(t) !== key,
    );
    if (layout[existing.position].active === key) {
      const rest = layout[existing.position].tabs;
      layout[existing.position].active = rest.length > 0 ? tabKey(rest[rest.length - 1]!) : null;
    }
  }
  if (!existing || existing.position !== position) {
    layout[position].tabs = [...layout[position].tabs, tab];
  }
  if (!existing) broughtBack.get(layout)?.delete(key);
  if (show) activate(position, key);
  else layout[position].active = key;
}

/**
 * Removes window-local app tabs, keeping the conversation's own panel arrangement. A page that
 * leaves by moving (to another conversation) or by being discarded (the account or Project
 * changing) puts its dock back the way it was before the page came, as a reload would show it —
 * a dock it opened goes away again rather than staying behind empty. So does a page that stood
 * in for a panel this conversation already had (`openDockPage`'s borrowed panel): it was showing
 * the person's own saved arrangement, which its closing leaves exactly as it found it. Any
 * other page `closed` where it was shown (its tab's ×, its app closed, minimized or gone) leaves
 * its dock open, on the next tab or on the start page, as closing a panel's tab does.
 */
function detachPages(matches: (key: string) => boolean, except?: string, closed = false): void {
  let changed = false;
  for (const [owner, entry] of Object.entries({ ...scopes, [scope]: layout })) {
    if (owner === except) continue;
    const loans = contextualPanels.get(entry);
    const presented = new Set<string>();
    for (const key of loans?.keys() ?? []) {
      if (matches(key)) {
        if (loans!.get(key)!.borrowed) presented.add(key);
        loans!.delete(key);
        instant += 1;
      }
    }
    const focused = entry[entry.focus].active;
    // The dock that stays on screen stays the one touched last, so a full screen it holds holds.
    let focusStays = false;
    for (const area of [entry.right, entry.bottom]) {
      const tabs = area.tabs.filter((tab) => !matches(tabKey(tab)));
      if (tabs.length === area.tabs.length) continue;
      const stays =
        closed && !area.tabs.some((tab) => matches(tabKey(tab)) && presented.has(tabKey(tab)));
      if (stays && area === entry[entry.focus]) focusStays = true;
      area.tabs = tabs;
      if (area.active && matches(area.active)) {
        const previous = beforePage.get(area);
        const priorApp = tabs.findLast((tab) => !isPanelId(tabKey(tab)));
        const priorPanel = tabs.find((tab) => tabKey(tab) === previous?.active);
        const selected = priorApp ?? priorPanel ?? tabs.at(-1);
        area.active = selected ? tabKey(selected) : null;
        // A dock the user put away while the page showed stays away.
        if (!stays && !priorApp && previous && !area.putAway) {
          area.open = previous.open;
          area.putAway = previous.putAway;
        }
      }
      if (!stays && !tabs.length) area.open = false;
      changed = true;
    }
    if (!focusStays && focused && matches(focused) && !entry[entry.focus].active?.startsWith(":"))
      entry.focus = beforePageFocus.get(entry) ?? entry.focus;
  }
  if (changed) commit();
}
/** An app page moved off this window's other conversations (`except` keeps it where it went). */
export function detachDockPage(key: string, except?: string): void {
  if (key.startsWith(":")) detachPages((candidate) => candidate === key, except);
}
/**
 * An app page closed where it was shown: its dock stays, on its start page if it was the last tab
 * (unless the page stood in for a panel the conversation had, whose arrangement comes back).
 */
export function closeDockPage(key: string): void {
  if (key.startsWith(":")) detachPages((candidate) => candidate === key, undefined, true);
}
export function clearDockPages(): void {
  detachPages((key) => key.startsWith(":"));
  for (const key of windowScopes.keys()) delete scopes[key];
  if (windowScopes.has(scope)) {
    scope = NO_SCOPE;
    layout = scopes[scope] ?? emptyScope();
    reconcileFullscreen();
    notify();
  }
  windowScopes.clear();
}

/** Closes a tab. Its dock stays on screen, showing its start page once the last tab is gone. */
export function removeTab(key: string): void {
  if (isPageKey(key)) return closeDockPage(key);
  const found = findTab(key);
  if (!found) return;
  const state = area(found.position);
  state.tabs = state.tabs.filter((tab) => tabKey(tab) !== key);
  if (state.active === key)
    state.active = state.tabs.length > 0 ? tabKey(state.tabs[state.tabs.length - 1]!) : null;
  commit();
}

/**
 * Moves one tab to the other dock (drag), activating it there. A dock the move empties goes away
 * with it: the tab went somewhere, and a start page left behind would be a second surface for one.
 */
export function moveTab(key: string, to: DockPosition): void {
  const found = findTab(key);
  if (!found) return;
  instant += 1;
  const tab = layout[found.position].tabs[found.index]!;
  insertTab(tab, to);
  if (layout[found.position].tabs.length === 0) layout[found.position].open = false;
  commit();
}

/** Moves a whole dock's tabs onto the other edge, after any tabs already there. */
export function moveDock(from: DockPosition, to: DockPosition): void {
  if (from === to) return;
  const source = area(from);
  if (source.tabs.length === 0) return;
  instant += 1;
  const shown = source.active;
  const target = area(to);
  target.tabs = [...target.tabs, ...source.tabs];
  source.tabs = [];
  source.active = null;
  source.open = false;
  if (shown !== null) activate(to, shown);
  else layout.focus = to;
  target.open = true;
  commit();
}

/** Reorders one dock's strip; `keys` is the full new order of that dock's tabs. */
export function reorderDock(position: DockPosition, keys: readonly string[]): void {
  const state = area(position);
  const byKey = new Map(state.tabs.map((tab) => [tabKey(tab), tab]));
  const next = keys.map((key) => byKey.get(key)).filter((tab): tab is DockTab => tab !== undefined);
  if (next.length !== state.tabs.length) return; // a stale drag; keep the strip consistent
  if (next.every((tab, index) => tab === state.tabs[index])) return;
  state.tabs = next;
  commit();
}

/**
 * The toolbar's two pull-open buttons: an open dock goes away (its tabs stay for the next
 * open); a closed one comes on screen — showing its tabs, or its start page when it has none.
 */
export function toggleDock(position: DockPosition): void {
  const state = area(position);
  state.open = !isDockVisible(position);
  if (position === "right") keptBack.delete(layout);
  if (state.open) layout.focus = position;
  else state.putAway = true;
  commit();
}

/**
 * Below the breakpoint the two docks are one bottom surface, so the header has one toggle for
 * it: on screen while either dock is open. Pressing it when open puts both away (as the merged
 * view's ×); when closed it opens the bottom dock, the surface the merged view inherits, or
 * brings the right one that was kept back.
 */
export function mergedDockOpen(): boolean {
  return isDockVisible("right") || isDockVisible("bottom");
}

export function toggleMergedView(): void {
  if (mergedDockOpen()) {
    putAway("right", "bottom");
  } else if (isDockKeptBack()) {
    keptBack.delete(layout);
    layout.focus = "right";
  } else {
    layout.bottom.open = true;
    layout.focus = "bottom";
  }
  commit();
}

/** The user's own control closed these docks: they stay away until the user opens them. */
function putAway(...positions: DockPosition[]): void {
  for (const position of positions) {
    const state = area(position);
    if (!isDockVisible(position)) continue;
    state.open = false;
    state.putAway = true;
  }
}

/** The merged view's ×: both docks away (wide views pass their own position instead). */
export function hideView(view: DockView): void {
  if (view.merged) putAway("right", "bottom");
  else putAway(view.position);
  commit();
}

// --------------------------------------------------------------------------- fullscreen

/** The surface grown to its fullscreen cover ("bottom" for the narrow merged view), or null. */
export function fullscreenDock(): DockPosition | null {
  return fullscreenByLayout.get(layout) ?? null;
}

/** Whether the merged view is on screen, and with `withTabs`, with something in its strip. */
function mergedViewOpen(candidate: ScopeLayout, withTabs: boolean): boolean {
  return (["bottom", "right"] as const).some(
    (position) => opens(candidate, position) && (!withTabs || candidate[position].tabs.length > 0),
  );
}

/**
 * Whether a surface can be fullscreen as the layout stands. Entering takes a surface on screen
 * with tabs (an empty dock's start page has nothing to grow for); staying takes it on screen, so
 * the start page its last tab leaves keeps the size it had. Wide, the surface is one dock;
 * narrow, it is the merged view, which only exists at the bottom.
 */
function fullscreenEligible(
  position: DockPosition,
  candidate: ScopeLayout = layout,
  entering = false,
): boolean {
  if (narrow) return position === "bottom" && mergedViewOpen(candidate, entering);
  return candidate[position].open && (!entering || candidate[position].tabs.length > 0);
}

/** Reveal a newly focused dock underneath a cover. The right cover includes the bottom dock. */
function reconcileFullscreen(candidate: ScopeLayout = layout): void {
  const fullscreen = fullscreenByLayout.get(candidate) ?? null;
  if (fullscreen === null) return;
  const coveredTakesStage = !narrow && fullscreen === "right" && candidate.focus === "bottom";
  if (!fullscreenEligible(fullscreen, candidate) || coveredTakesStage)
    fullscreenByLayout.delete(candidate);
}

/**
 * Enters (a position) or leaves (null). Entering counts as touching that dock — it becomes the
 * focused one, so the header button works on a dock that was not touched last — and is a no-op
 * for a surface that is not on screen with tabs.
 */
export function setDockFullscreen(position: DockPosition | null): void {
  if (position !== null && !fullscreenEligible(position, layout, true)) return;
  if (position === "right") keptBack.delete(layout);
  if (position !== null && !narrow && layout.focus !== position) {
    layout.focus = position;
    persist();
  }
  if (position === fullscreenDock()) return;
  if (position === null) fullscreenByLayout.delete(layout);
  else fullscreenByLayout.set(layout, position);
  notify();
}

// ------------------------------------------------------------------------------- panels

/** The dock a panel's tab lives in (open or not), or null when the panel is closed. */
export function panelDock(id: PanelId): DockPosition | null {
  return tabHome(id);
}

/**
 * The key of the tab a panel has in this conversation, shown or not: its own, or that of a Session
 * workbench page standing in for it (`openDockPage`'s native id); null while it is closed. A panel
 * opened beside the Session, as its Shortcuts and `openPanel` do, sits in the dock under the
 * page's key rather than the panel's id, so `panelDock` alone reads it as closed.
 */
export function panelTabKey(id: PanelId): string | null {
  if (tabHome(id) !== null) return id;
  for (const [key, panel] of contextualPanels.get(layout) ?? []) {
    if (panel.id === id && tabHome(key) !== null) return key;
  }
  return null;
}

/** Whether this conversation has a panel open (shown or not): a body that loads with it asks this. */
export function isPanelOpen(id: PanelId): boolean {
  return panelTabKey(id) !== null;
}

let sessionPanelOpener: ((id: PanelId, position?: DockPosition) => boolean) | null = null;
export function setSessionPanelOpener(opener: typeof sessionPanelOpener): void {
  sessionPanelOpener = opener;
}

/**
 * Puts a panel on screen: adds its tab (to `position`, or where it already lives, or `fallback`,
 * the edge a plugin names for its own panel, else the right dock) and activates it. Idempotent when
 * already shown.
 */
export function openPanel(id: PanelId, position?: DockPosition, fallback?: DockPosition): void {
  if (isPanelId(id) && sessionPanelOpener?.(id, position)) return;
  openNativePanel(id, position, fallback);
}

/**
 * {@link openPanel} for a panel the person did not ask for (a subagent is at work, an agent opened
 * a page): only a press folds the sidebar, so where there is no room for both it is kept back.
 */
export function offerPanel(id: PanelId, position?: DockPosition, fallback?: DockPosition): void {
  offer(() => openPanel(id, position, fallback));
}

/** A user choosing a panel within a particular dock keeps that physical placement. */
export function openNativePanel(
  id: PanelId,
  position?: DockPosition,
  fallback?: DockPosition,
): void {
  // A live tool can open before its Chat context is ready after a reload. Reuse the
  // scoped tab even when the foreground opener is not yet available.
  if (isPanelId(id)) {
    for (const [key, panel] of contextualPanels.get(layout) ?? []) {
      const home = tabHome(key);
      if (panel.id === id && home && (!position || position === home)) {
        activateTab(key);
        return;
      }
    }
  }
  const target = position ?? panelDock(id) ?? fallback ?? "right";
  insertTab({ kind: "panel", panel: id }, target);
  commit();
}

export function closePanel(id: PanelId): void {
  removeTab(id);
}

// ---------------------------------------------------------------------------- terminals

/** The shell the terminal panel shows in this conversation; null for its default (the newest). */
export function shownShell(owner = scope): string | null {
  return owner === scope ? layout.shell : (scopes[owner]?.shell ?? null);
}

/** Makes `id` the terminal panel's shown shell here (null: back to the newest). */
export function setShownShell(id: string | null, owner = scope): void {
  const arrangement = owner === scope ? layout : (scopes[owner] ?? emptyScope());
  if (arrangement.shell === id) return;
  arrangement.shell = id;
  persist(owner, arrangement);
  notify();
}

/**
 * Ctrl+`'s toggle, for whichever panel it targets: a panel shown here goes away with its dock (the
 * merged view's both, below the breakpoint); one behind another tab, or in a hidden dock, comes
 * to the front. False when this conversation has no tab of it — the caller then opens it.
 */
export function togglePanelShown(id: PanelId): boolean {
  const key = panelTabKey(id);
  const home = key === null ? null : tabHome(key);
  if (key === null || home === null) return false;
  if (isTabShown(key)) {
    if (narrow) putAway("right", "bottom");
    else putAway(home);
    commit();
    return true;
  }
  activateTab(key);
  return true;
}

// -------------------------------------------------------------------------------- sizes

/** The bottom dock's height, as a ratio of the chat page column (a global preference). */
export function bottomRatio(): number {
  return ratio;
}

export function setBottomRatio(next: number): void {
  const clamped = clampRatio(next);
  if (clamped === ratio) return;
  ratio = clamped;
  commit();
}

export function resetBottomRatio(): void {
  ratio = DEFAULT_DOCK_HEIGHT_RATIO;
  commit();
}

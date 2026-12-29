/**
 * State of the dock system, as a module-level store: the toolbar, the hotkeys, the layout and the
 * chat page all read it.
 *
 * There are two docks, one at the right and one at the bottom of the chat page, and everything
 * beside a conversation is a TAB in one of them. An open dock with no tabs shows its start page. A
 * panel that holds several things (the browser's pages, the terminal's shells) draws its own strip.
 *
 * The arrangement belongs to the conversation it was made in, and is stored with it (one
 * localStorage entry for all windows, each writing what it changed); only the sizes are one
 * preference. A draft's, scoped per Project, is handed to the Session its first send creates
 * (adoptDockScope).
 *
 * Closing a tab leaves its dock where it is; only the dock's own controls put it away, its tabs
 * and what their bodies hold kept (closedDockView). Then it stays away until the user opens it: a
 * tool coming back with its Session takes its tab without bringing the dock forward
 * (attachDockPage, revealDockPage). Below the breakpoint the two render as one merged surface.
 *
 * The store knows panels by id alone; an id names something in panel-registry.ts.
 *
 * One dock at a time can be fullscreen, for as long as this window lives. It enters with tabs, and
 * holds while that dock is open and none it covers is brought forward (checked in commit()).
 */
import type { OpenPage } from "@prismshadow/penguin-web/internal";
import type { TileIconSource } from "@prismshadow/penguin-web/internal-hub";
import type { PanelId } from "./panel-registry";
import { DOCK_RATIO_MAX } from "./bottom-dock-size";
import {
  dropTab,
  emptyScope,
  findTab as findIn,
  isPageKey,
  isPanelId,
  lastKey,
  markBroughtBack,
  POSITIONS,
  sanitizeIcon,
  sanitizeScope,
  savedScope,
  scopeIsEmpty,
  tabKey,
  tabOf,
  type BroughtBack,
  type DockedPage,
  type DockPosition,
  type DockTab,
  type ScopeLayout,
} from "./dock-layout";

export { isPanelId, tabKey, type DockedPage, type DockPosition, type DockTab, type PanelId };

const LAYOUT_KEY = "penguin.dock.layout";
/** Scopes kept in storage; past that, the least recently touched conversations age out. */
const MAX_SCOPES = 40;
/** Windows' docks (`setDockScope`'s `windowKey`) are counted apart: neither ages the other out. */
const MAX_WINDOWS = 20;

/**
 * The bottom dock's height is stored as a ratio of the chat page column (bottom-dock-size.ts draws
 * it); the right dock's width is the shared side-panel width (use-panel-width.ts).
 */
export const DEFAULT_DOCK_HEIGHT_RATIO = 0.4;
const DOCK_RATIO_MIN = 0.15;

function clampRatio(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_DOCK_HEIGHT_RATIO;
  return Math.min(DOCK_RATIO_MAX, Math.max(DOCK_RATIO_MIN, value));
}

/** The scope of a page with no conversation. */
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

/** The native panel a page stands in for while that has a tab of its own, which stays intact. */
export function borrowedDockPanel(key: string): string | undefined {
  const panel = layout.loans.get(key);
  return panel?.borrowed ? panel.id : undefined;
}

function standIn(key: string, nativeId: string | null): void {
  if (!nativeId || !isPanelId(nativeId)) return;
  const borrowed = panelDock(nativeId) !== null;
  layout.loans.set(key, { id: nativeId, borrowed });
  if (borrowed) instant += 1;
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
 * The user asked for this page: when it pairs with its Session, its dock comes forward even if they
 * had put it away. Called before the navigation that pairs it. The page opens in the dock that
 * asked for it (`to`), else where it stands, else in the dock of the page it was asked from
 * (`beside`), else on the right.
 */
export function revealDockPage(key: string, asker: PageAsker = {}): void {
  revealing = { key, offered: offering, ...asker };
}

/**
 * A page paired with the Session on screen takes its place in the dock (DockScope); `sameScope` is
 * false when the conversation has just come on screen. It comes forward when the user asked for it,
 * or when its dock is not put away; else it only has its tab, for the next open. Unless it was
 * asked for, a right dock with no room beside the sidebar is kept back with it. False when the page
 * stays out of sight.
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
    if (tab === null) insertTab(tabOf(key), position, false);
    commit();
    return false;
  }
  const show = () => {
    // Shown already, as when a reload brought it back.
    if (tab === position && isTabShown(key)) {
      if (!layout.loans.has(key)) standIn(key, nativeId);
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
 * Keeps what a page tab shows, for the next time this window loads; without `shown` the icon kept
 * before stays. Says nothing to the listeners: nothing on screen reads it while the page is open.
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

/** The key of a panel's tab, or of the page standing in for it. */
function standingFor(panel: string): string {
  return [...layout.loans].find(([, loan]) => loan.id === panel)?.[0] ?? panel;
}

/**
 * What brought a panel's tab (or the page standing in for it) back; null for one opened since its
 * conversation came on screen.
 */
export function panelBroughtBack(panel: string): BroughtBack | null {
  return layout.broughtBack.get(standingFor(panel)) ?? null;
}

/** A panel that came back is in use: from now on it is like one opened by hand. */
export function panelInUse(panel: string): void {
  layout.broughtBack.delete(standingFor(panel));
}

/** A scope as storage keeps it: with the conversation it is a window of, if it is one. */
type SavedEntry = NonNullable<ReturnType<typeof savedScope>> & { window?: string };
function savedEntry(key: string, s: ScopeLayout): SavedEntry | null {
  const value = savedScope(s);
  const window = windowScopes.get(key);
  return value && { ...value, ...(window !== undefined && { window }) };
}

interface StoredLayout {
  /** Whose docks these are; absent in an entry written before anybody was asked. */
  user: unknown;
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
function noteLoaded(): void {
  synced.clear();
  for (const [key, s] of Object.entries(scopes)) {
    const entry = savedEntry(key, s);
    if (entry) synced.set(key, JSON.stringify(entry));
  }
}
noteLoaded();
/** Whose docks this window holds: the stored ones' account, until somebody else signs in. */
let user = readJson<Partial<StoredLayout>>(LAYOUT_KEY, {}).user;
/** Conversations deleted in this window: what their docks showed is not kept. */
const deleted = new Set<string>();
let scope = NO_SCOPE;
/** `scopes[scope]`, which every render reads. */
let layout: ScopeLayout = scopes[scope] ?? emptyScope();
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
  layout.keptBack = false;
  layout.keptBack = sidebarRoom().folds;
  if (!layout.keptBack) layout.sidebarFirst = false;
}

/** The right dock is on screen again. */
function bring(): void {
  layout.keptBack = false;
  layout.sidebarFirst = false;
  persist();
  notify();
}

/** What is kept back comes, unless there is still no room for it as an open dock. */
function bringUnless(noRoom: () => boolean): void {
  if (!layout.keptBack) return;
  layout.keptBack = false;
  if (noRoom()) layout.keptBack = true;
  else bring();
}
/** With room for both, and not as the window gets narrower. */
const bringIfRoom = () => bringUnless(() => !sidebarRoom().fits);

/**
 * The person opened the sidebar, and there is no room for it beside the right dock: the dock is
 * kept back, open in the record, with everything in it as it is.
 */
export function giveSidebarRoom(): void {
  if (!isDockVisible("right")) return;
  layout.keptBack = true;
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
  bringUnless(() => room().folds);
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

/**
 * A window of a conversation (a machine-qualified page of the same Session) keeps tabs of its
 * own, but which docks the user put away is the conversation's: each side takes the other's.
 */
function sharePutAway(from: ScopeLayout, to: ScopeLayout): void {
  for (const position of POSITIONS) {
    const away = from[position].putAway;
    if (away) to[position].open = false;
    to[position].putAway = away;
  }
  if (!to.right.open) to.sidebarFirst = false;
}

/** Writes the live layout back into the scope map and persists it. */
function persist(owner = scope, arrangement = layout): void {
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
  // Somebody else signed in in another window: nothing of this account's goes to them.
  if (stored.user !== undefined && stored.user !== user) return;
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
  writeJson(LAYOUT_KEY, { user, scopes: saved, bottomRatio });
}

/**
 * Who is signed in. The same account finds its docks as it left them, also after signing out and
 * in again; another one finds none of the pages in them, which name what the last one worked on.
 */
export function setDockUser(id: string): void {
  const { user: owner, ...stored } = readJson<Partial<StoredLayout>>(LAYOUT_KEY, {});
  const isAnother = (account: unknown) => account !== undefined && account !== id;
  const held = user;
  if (held === id && owner === id) return;
  user = id;
  writeJson(LAYOUT_KEY, { ...stored, user: id });
  if (!isAnother(held) && !isAnother(owner)) return;
  // What this window holds may be the last account's, and another window may have made room for
  // this one already: what is stored counts.
  windowScopes.clear();
  scopes = loadStored().scopes;
  noteLoaded();
  layout = scopes[scope] ?? emptyScope();
  if (isAnother(owner)) {
    clearDockPages();
    writeScopes();
  }
  reconcileFullscreen();
  notify();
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

/** The tail of every mutation: storage, the check of the fullscreen, the listeners. */
function commit(): void {
  // Whatever opened a dock, it is no longer put away.
  for (const area of [layout.right, layout.bottom]) if (area.open) area.putAway = false;
  if (!layout.keptBack || !layout.right.open) layout.sidebarFirst = false;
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
 * Counter of changes that must NOT animate, bumped together with the change: another conversation,
 * a tab moving to the other edge (two motions for one action), the breakpoint.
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
 * Points the dock at a conversation, or off one. What was arranged before a conversation was chosen
 * (/chat resolves to a Session a moment after it loads) is handed to it, unless it has its own.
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
function catchUp(
  key: string,
  storedScopes = readJson<Partial<StoredLayout>>(LAYOUT_KEY, {}).scopes,
): void {
  const saved = (s: ScopeLayout | undefined) => {
    const entry = s && savedEntry(key, s);
    return entry ? JSON.stringify(entry) : undefined;
  };
  const stored = storedScopes?.[key];
  if (!stored || saved(scopes[key]) !== synced.get(key)) return;
  const { window: conversation } = stored as { window?: unknown };
  if (typeof conversation === "string") windowScopes.set(key, conversation);
  const theirs = sanitizeScope(key, stored);
  const text = saved(theirs);
  if (text === undefined || text === synced.get(key)) return;
  scopes = { ...scopes, [key]: theirs };
  synced.set(key, text);
}

/**
 * The draft `from` has become a Session, or a Session has a new id: its arrangement moves there,
 * unless that has its own. The answer comes after network round trips. True when the person is
 * still on `from` (`stillOpen`: on the same page, not a new draft reusing the scope): the docks
 * follow, and the caller takes the route there too. False: they stay where they are.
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
    // persist() above wrote it under the old key, where the next draft would find it.
    writeScopes();
  }
  scope = target;
  layout = scopes[scope] ?? emptyScope();
  if (!handedOver) markBroughtBack(layout, "return");
  reconcileFullscreen();
  if (!handedOver) {
    if (!atStart) settleKeptBack();
    else if (layout.sidebarFirst) layout.keptBack = true;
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
 * Whether a page with docks is on screen: elsewhere a dock command would act on nothing visible, or
 * start shells in an arrangement the next conversation inherits.
 */
export function docksOnScreen(): boolean {
  return scope !== NO_SCOPE;
}

// ------------------------------------------------------------------------------- narrow

/** The window's width (px) from which the right dock and the bottom one are two. */
export const MERGED_BELOW = 1024;
/** Below it the docks are one bottom surface, which only the store has to know. */
let narrow = false;
if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
  const query = window.matchMedia(`(max-width: ${MERGED_BELOW - 0.02}px)`);
  narrow = query.matches;
  query.addEventListener("change", (event) => {
    narrow = event.matches;
    // Every tab changes its dock with this, as in a cross-dock move.
    instant += 1;
    // What was fullscreen no longer exists as such.
    for (const s of [layout, ...Object.values(scopes)]) s.fullscreen = null;
    // Two docks again: the right one takes its place beside the page only where the sidebar stays.
    if (!narrow) settleKeptBack();
    notify();
  });
}

export function isNarrow(): boolean {
  return narrow;
}

// ------------------------------------------------------------------------------ getters

const findTab = (key: string, within: ScopeLayout = layout) => findIn(key, within);

/** The dock a tab lives in (open or not), or null when no dock holds it. */
export function tabHome(key: string): DockPosition | null {
  return findTab(key)?.position ?? null;
}

/** Whether a dock occupies its edge. An open dock with no tabs shows its start page. */
export function isDockVisible(position: DockPosition): boolean {
  return layout[position].open && !(position === "right" && layout.keptBack);
}

export function dockTabs(position: DockPosition): DockTab[] {
  return layout[position].tabs;
}

export function dockActiveKey(position: DockPosition): string | null {
  return layout[position].active;
}

function hasTabs(position: DockPosition): boolean {
  return layout[position].tabs.length > 0;
}

/**
 * The merged view's active tab: the focused dock's when that dock `counts` (is on screen, or for a
 * closed view has tabs), else the other's.
 */
function mergedActiveKey(counts: (position: DockPosition) => boolean): string | null {
  const first = layout.focus;
  const second: DockPosition = first === "right" ? "bottom" : "right";
  if (counts(first) && layout[first].active !== null) return layout[first].active;
  if (counts(second)) return layout[second].active;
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

/** A dock as it is drawn: a panel that a page stands in for has no tab. */
function projectedView(position: DockPosition): DockView {
  const { tabs, active } = layout[position];
  const borrowed = new Set(
    [...layout.loans.values()].filter((panel) => panel.borrowed).map((panel) => panel.id),
  );
  if (!borrowed.size) return { position, merged: false, tabs, activeKey: active };
  const shown = tabs.filter((tab) => !borrowed.has(tabKey(tab)));
  const activeKey = active && borrowed.has(active) ? lastKey(shown) : active;
  return { position, merged: false, tabs: shown, activeKey };
}

/** The docks to render now: one per open dock, or the merged one with the tabs of both. */
export function dockViews(): DockView[] {
  const views = POSITIONS.filter(isDockVisible)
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
 * The view a CLOSED dock would render: the chat page keeps its node mounted on this, so hiding
 * costs no panel state. Null when there is nothing to keep. A dock that is only kept back stays
 * with its start page too: the sidebar can turn back while the dock is still on its way out.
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
  return narrow ? mergedActiveKey(isDockVisible) === key : layout[home].active === key;
}

// ------------------------------------------------------------------------------ actions

function activate(position: DockPosition, key: string): void {
  if (revealing?.key === key) revealing = null;
  const state = layout[position];
  const shown = isDockVisible(position);
  state.active = key;
  state.open = true;
  // What the app opens by itself neither folds the sidebar nor undoes the person's own choice of it.
  if (position === "right" && !(offering && (shown || layout.sidebarFirst))) {
    layout.keptBack = false;
    if (offering) layout.keptBack = sidebarRoom().folds;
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
  const target = layout[position];
  if (!isPanelId(key)) {
    if (!target.active || isPanelId(target.active))
      target.before = { active: target.active, open: target.open, putAway: target.putAway };
    const focused = layout[layout.focus].active;
    if (!focused || isPanelId(focused)) layout.focusBefore = layout.focus;
  }
  const home = tabHome(key);
  if (home === null) layout.broughtBack.delete(key);
  if (home !== position) {
    if (home) dropTab(layout[home], key);
    target.tabs = [...target.tabs, tab];
  }
  if (show) activate(position, key);
  else target.active = key;
}

/**
 * Removes app pages from every conversation but `except`. A page that moves off or is discarded puts
 * its dock back as it was before, as a reload would, and so does one that stood in for a panel the
 * conversation already had. Any other page `closed` where it was shown leaves its dock open.
 */
function detachPages(matches: (key: string) => boolean, except?: string, closed = false): void {
  // What is written back is the whole arrangement: take the page out of the one another window
  // saved, not out of this window's older copy.
  const stored = readJson<Partial<StoredLayout>>(LAYOUT_KEY, {}).scopes;
  for (const key of Object.keys(stored ?? {})) if (key !== scope) catchUp(key, stored);
  let changed = false;
  for (const [owner, entry] of Object.entries({ ...scopes, [scope]: layout })) {
    if (owner === except) continue;
    const presented = new Set<string>();
    for (const [key, { borrowed }] of entry.loans) {
      if (!matches(key)) continue;
      if (borrowed) presented.add(key);
      entry.loans.delete(key);
      instant += 1;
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
        const previous = area.before;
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
      entry.focus = entry.focusBefore ?? entry.focus;
  }
  if (changed) commit();
}
/** An app page moved off this window's other conversations (`except` keeps it where it went). */
export function detachDockPage(key: string, except?: string): void {
  if (isPageKey(key)) detachPages((candidate) => candidate === key, except);
}
/**
 * An app page closed where it was shown: its dock stays, on its start page if it was the last tab
 * (unless the page stood in for a panel the conversation had, whose arrangement comes back).
 */
export function closeDockPage(key: string): void {
  if (isPageKey(key)) detachPages((candidate) => candidate === key, undefined, true);
}
export function clearDockPages(): void {
  detachPages(isPageKey);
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
  const home = tabHome(key);
  if (!home) return;
  dropTab(layout[home], key);
  commit();
}

/** Moves one tab to the other dock and shows it there. A dock the move empties goes away. */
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
  const source = layout[from];
  if (source.tabs.length === 0) return;
  instant += 1;
  const shown = source.active;
  const target = layout[to];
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
  const state = layout[position];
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
  const state = layout[position];
  state.open = !isDockVisible(position);
  if (position === "right") layout.keptBack = false;
  if (state.open) layout.focus = position;
  else state.putAway = true;
  commit();
}

/** Whether the merged dock is on screen: while either one is open. */
export function mergedDockOpen(): boolean {
  return isDockVisible("right") || isDockVisible("bottom");
}

/** Puts both away, or opens the bottom one or the right one that was kept back. */
export function toggleMergedView(): void {
  if (mergedDockOpen()) {
    putAway("right", "bottom");
  } else if (isDockKeptBack()) {
    layout.keptBack = false;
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
    if (!isDockVisible(position)) continue;
    layout[position].open = false;
    layout[position].putAway = true;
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
  return layout.fullscreen;
}

/**
 * Whether a surface can be fullscreen: on screen, and for `entering` with tabs. Wide, it is one
 * dock; narrow, the merged view, which only exists at the bottom.
 */
function fullscreenEligible(position: DockPosition, entering = false): boolean {
  if (!narrow) return layout[position].open && (!entering || hasTabs(position));
  return (
    position === "bottom" && POSITIONS.some((at) => isDockVisible(at) && (!entering || hasTabs(at)))
  );
}

/** Reveals a newly focused dock underneath a cover: the right one's includes the bottom dock. */
function reconcileFullscreen(): void {
  const { fullscreen } = layout;
  if (fullscreen === null) return;
  const coveredTakesStage = !narrow && fullscreen === "right" && layout.focus === "bottom";
  if (!fullscreenEligible(fullscreen) || coveredTakesStage) layout.fullscreen = null;
}

/**
 * Enters (a position) or leaves (null). Entering counts as touching that dock, and does nothing for
 * one that is not on screen with tabs.
 */
export function setDockFullscreen(position: DockPosition | null): void {
  if (position !== null && !fullscreenEligible(position, true)) return;
  if (position === "right") layout.keptBack = false;
  if (position !== null && !narrow && layout.focus !== position) {
    layout.focus = position;
    persist();
  }
  if (position === fullscreenDock()) return;
  layout.fullscreen = position;
  notify();
}

// ------------------------------------------------------------------------------- panels

/** The dock a panel's tab lives in (open or not), or null when the panel is closed. */
export function panelDock(id: PanelId): DockPosition | null {
  return tabHome(id);
}

/**
 * The key of the tab a panel has in this conversation, shown or not: its own, or that of a page
 * standing in for it (`openDockPage`'s native id); null while it is closed.
 */
export function panelTabKey(id: PanelId): string | null {
  if (tabHome(id) !== null) return id;
  for (const [key, panel] of layout.loans) {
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
    for (const [key, panel] of layout.loans) {
      const home = tabHome(key);
      if (panel.id === id && home && (!position || position === home)) {
        activateTab(key);
        return;
      }
    }
  }
  const target = position ?? panelDock(id) ?? fallback ?? "right";
  insertTab(tabOf(id), target);
  commit();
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
 * Ctrl+`'s toggle: a panel shown here goes away with its dock, any other comes to the front. False
 * when this conversation has no tab of it.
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

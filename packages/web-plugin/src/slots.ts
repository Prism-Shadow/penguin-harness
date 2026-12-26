/**
 * The slots a plugin's web half contributes to, as the data its `@Module({ contributes })` literal
 * carries and the code its `@Bind` fields hold. The Web App declares its slots with these same
 * types, so the kernel's boot check and a plugin's compiler judge one shape.
 *
 * A contribution's data half is written out in the manifest literal and checked at boot; its code
 * half is the contributor's `@Bind("<id>")` field.
 */
import type { ComponentType, ReactNode } from "react";

/** The data half of every slot whose contributions only need a place: ascending `order`. */
export interface Ordered {
  order: number;
}

// ------------------------------------------------------------------ WebAppModule

/**
 * `WebAppModule.serverModules`: the contributing web module's contributions are drawn only while
 * the server module of this name runs (it is in `GET /api/contributions`' `modules`). A web
 * module whose server half is built into the platform declares none.
 */
export interface ServerModuleData {
  /** The server module's class name, as its manifest names it. */
  module: string;
}

// ------------------------------------------------------------------ DockModule

/** `DockModule.panels`, data half: the panel's identity wherever it is named. */
export interface DockPanelData {
  /** The tab's stored key — stable across versions, since layouts persist it. */
  kind: string;
  /** The panel's name on its tab and in the docks' menus, in English and in Chinese. */
  title: string;
  titleZh: string;
  /** Its icon, by name (`packages/web/src/lib/named-icons.ts`). */
  icon: string;
  /** Its place in the docks' menus, ascending. */
  order: number;
  /**
   * @deprecated Read by nothing: an empty dock's start page lists its panels in the "+" menu's
   * order, by `order`. Kept so a contribution that still sets it type-checks.
   */
  lead?: boolean;
}

/** The authorized Session that a host workbench was opened for. */
export interface SessionWorkbenchScope {
  projectId: string;
  machineId: string | null;
  agentId: string;
  sessionId: string;
  workspace?: string;
}

/** A panel's body; a host workbench receives the explicit Session that owns its tools. */
export type DockPanelBody = ComponentType<{ active: boolean; scope?: SessionWorkbenchScope }>;

/**
 * `DockModule.panels`, code half: the body itself, or `{ mainDefinitions }` when the panel names
 * itself in the active language and is offered only in some places.
 */
export interface DockPanelDefinition {
  /** The panel kind: the contribution's `kind`. */
  id: string;
  /** Its name, read at call time (the language on screen). */
  label: () => string;
  /** Its mark: an icon component sized by the slot it sits in. */
  icon: ComponentType<{ className?: string }>;
  order: number;
  /** @deprecated As `DockPanelData.lead`: read by nothing. */
  lead?: boolean;
  /** Whether it is offered here; always when absent. */
  offered?: () => boolean;
  /** Availability in a Session directory, where no conversation has been selected yet. */
  availableFromAppCenter?: (viewer: { isAdmin: boolean }) => boolean;
  subscribeAppCenterAvailability?: (listener: () => void) => () => void;
  /** The change feed of `offered`: followed from registration for good, so it must only listen. */
  subscribeOffered?: (listener: () => void) => () => void;
  Body: DockPanelBody;
}

/** `DockModule.scopeListeners`: what a listener is told when the conversation on screen changes. */
export interface DockScopeChange {
  /**
   * The docks' new scope: the Session on screen, a draft's own scope (`<projectId>:new` or
   * `<projectId>:draft-…`), or null on a page with no conversation.
   */
  scope: string | null;
  /** The Project on screen, or null. */
  projectId: string | null;
}

/** Called synchronously, before the docks switch to the new scope. */
export type DockScopeListener = (change: DockScopeChange) => void;

/**
 * `DockModule.layoutListeners`: called after each step of a dock surface entering or leaving
 * full screen has reached the DOM — what a layer drawn over a panel by coordinates re-measures on.
 */
export type DockLayoutListener = () => void;

// ------------------------------------------------------------------ SettingsModule

/** `SettingsModule.sections`, data half: one part of Settings, on a page of its own or a plugin's. */
export interface SettingsSectionData {
  /** The page's key: what `requestSettings({ section })` names. */
  key: string;
  /**
   * Whose settings they are: the viewer's own, the whole server's, or a plugin's — `plugin` joins
   * the page of the plugin `plugin` names, in its personal part (`visibility: "everyone"`) or its
   * server part (`"admin"`). The App Center opens that page.
   */
  group: "personal" | "server" | "plugin";
  /** With `group: "plugin"`: the npm package of the plugin whose page it joins. */
  plugin?: string;
  /** Who sees it: every signed-in viewer, or admins alone. */
  visibility: "everyone" | "admin";
  /**
   * Its icon, by name (`packages/web/src/lib/named-icons.ts`). In a plugin's page, the
   * page's glyph when the plugin library has no icon for the plugin.
   */
  icon: string;
  /** Its place among the parts of the page it is on, ascending. */
  order: number;
  /**
   * The Settings page it joins, drawn after that page's own cards: `appearance`, `chat`,
   * `keyboard`, `account`, `access` (Agent access), `storage`, `server` or `general`. The
   * names of the pages before those still work and mean the page that has their settings now
   * (`conversations` and `backup` are `storage`, `sandbox` is `access`). Without one, a `personal`
   * or `server` part is a page of its own, which a row of General & updates opens, and a `plugin`
   * part joins its plugin's page.
   */
  category?: string;
}

/** What Settings hands a contributed page. */
export interface SettingsPageProps {
  /**
   * Goes to another Settings page — by key, the app's own (`archived`) or a contributed one —
   * through the leave guard, as the sidebar does. A page the viewer may not open falls back to
   * their first.
   */
  openPage: (key: string) => void;
  /**
   * Goes to one of this page's own sub-pages (`SettingsSectionCode.pages`, by its name), through
   * the leave guard: a history entry like any other. With null, ends a sub-page whose task is done:
   * the page itself takes its place in the history. On a page that names no `category` it does
   * nothing.
   */
  openSubPage: (name: string | null) => void;
  /**
   * What the page and its sub-pages keep while the reader is on another page (a selection, a
   * filter), under names of their own. It lives until the app is loaded again or someone else
   * signs in; writing to it draws nothing.
   */
  kept: Map<string, unknown>;
  /**
   * Draws `content` under the page, outside what scrolls: what must stay in reach however long the
   * page is (how much is selected, and its Delete). Call it once in the page's render, with null
   * while there is nothing to show.
   */
  foot: (content: ReactNode) => ReactNode;
}

/**
 * A page under a contributed page, for a task that needs a page of its own (a review before a
 * delete): it has its own address, so back, forward and a link work, and Settings draws its top
 * (the icon, `label`, `info`) and the trail back. Its body is unmounted as the reader leaves it:
 * what must survive going back and forward (a selection) goes in `SettingsPageProps.kept`.
 */
export interface SettingsSubPageCode {
  /** Its name, read at render time. */
  label: () => string;
  /** What it is for, one line under the name. */
  info?: () => string;
  /** Its icon at the top, a key of the icon registry as `SettingsSectionData.icon`; the page's own when omitted. */
  icon?: string;
  Body: ComponentType<SettingsPageProps>;
}

/** One setting of a contributed page, as the Settings search and the search palette find it. */
export interface SettingsSearchEntry {
  /** Its name in each language: a query in either one finds it. */
  label: { en: string; zh: string };
  /** The row's `data-settings-anchor` on the page, which opening the result scrolls to and lights. */
  anchor?: string;
  /** The sub-page (`SettingsSectionCode.pages`) it opens, instead of a row of the page. */
  page?: string;
  /** Other words people look for it by, in either language. */
  also?: readonly string[];
  /** Whether the row is on the page now; asked at each search. Always there when omitted. */
  shown?: () => boolean;
}

/** `SettingsModule.sections`, code half. */
export interface SettingsSectionCode {
  /** The page's name in the lists and over the page, read at render time. */
  label: () => string;
  /** The page's explanation, one line under its name, when it has one. */
  info?: () => string;
  /** The page. */
  Body: ComponentType<SettingsPageProps>;
  /** Its sub-pages, by the name their address carries. Only for a page that joins a `category`. */
  pages?: Readonly<Record<string, SettingsSubPageCode>>;
  /** Its settings, for the search. */
  search?: readonly SettingsSearchEntry[];
}

// ------------------------------------------------------------------ ChatModule

/**
 * `ChatModule.sessionHandovers`: a conversation takes a new id — a draft's first send created its
 * Session, a Session healed into a new one, or a failed first send hands the draft its own back —
 * and whatever the contributor keeps under the old one moves to the new one. Awaited in `order`.
 */
export type SessionHandover = (fromScope: string, toSessionId: string) => Promise<void>;

/** One row of a web link's context menu. */
export interface LinkRow {
  /** Its icon's name, as a page names its own (`PageData.icon`). */
  icon?: string;
  /** Older plugins hand over the path data of a 24×24 line drawing instead. */
  glyph?: string;
  label: string;
  onSelect: () => void;
}

/**
 * `ChatModule.linkActions`, code half: the row a contributor offers for a web link in the stream,
 * or null when it offers none right now; `subscribe` is the feed of that answer's changes.
 * Contributed rows come before the Web App's own (open outside the app, copy the address).
 *
 * `open`, when given, is asked about a plain click on a web link in the stream (contributors in
 * `order`): true means it opened the link its own way and the app opens nothing; false leaves the
 * click to the next one, and in the end to the link's own new tab.
 */
export interface LinkAction {
  row(href: string): LinkRow | null;
  subscribe(listener: () => void): () => void;
  open?(href: string): boolean;
}

// ------------------------------------------------------------------ SessionsModule

/** `SessionsModule.userEvents`, code half: a feature's share of the user event stream. */
export interface UserEventHandler<E = unknown> {
  /** One event the session list did not keep; `source` is the machine it came from, null here. */
  event(ev: E, source: string | null): void;
  /** The stream reconnected past its replay buffer on `source`: events were lost. */
  resync?(source: string | null): void;
}

/**
 * The slots a plugin's web half contributes to, as the data its `@Module({ contributes })` literal
 * carries and the code its `@Bind` fields hold. The Web App declares its slots with these same
 * types, so the kernel's boot check and a plugin's compiler judge one shape.
 *
 * A contribution's data half is written out in the manifest literal and checked at boot; its code
 * half is the contributor's `@Bind("<id>")` field.
 */
import type { ComponentType } from "react";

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

/**
 * `pending`: cannot be told yet; `active`: on screen, leading the account to its first model;
 * `open`: on screen with other steps left; `idle`: finished, closed or not shown.
 */
export type FirstRunGuideStatus = "pending" | "active" | "open" | "idle";

/**
 * `WebAppModule.firstRunGuides`, code half: a guide through a new account's first run. While it is
 * `active` the app's own first-run prompt stays away, so a new user meets one prompt; while it is
 * `pending` that prompt waits a few seconds for it. Offers a user can do without (a plugin for an
 * older Agent) wait until it is `idle`.
 */
export interface FirstRunGuide {
  status(): FirstRunGuideStatus;
  subscribe(listener: () => void): () => void;
}

// ------------------------------------------------------------------ DockModule

/** `DockModule.panels`, data half: the panel's identity wherever it is named. */
export interface DockPanelData {
  /** The tab's stored key — stable across versions, since layouts persist it. */
  kind: string;
  /** The panel's name on its tab and in the docks' menus, in English and in Chinese. */
  title: string;
  titleZh: string;
  /** Its mark: a key of the UI package's icon registry (`ICONS`). */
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
  /** Its glyph's path (an `ICONS` value). */
  glyph: string;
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

/** `SettingsModule.sections`, data half: one page of the Settings dialog. */
export interface SettingsSectionData {
  /** The page's key: what `requestSettings({ section })` names. */
  key: string;
  /**
   * The rail heading it sits under: the viewer's own preferences, the whole server's, or a
   * plugin's — `plugin` joins the page of the plugin `plugin` names instead of taking a rail entry
   * of its own, in its personal part (`visibility: "everyone"`) or its server part (`"admin"`).
   */
  group: "personal" | "server" | "plugin";
  /** With `group: "plugin"`: the npm package of the plugin whose page it joins. */
  plugin?: string;
  /** Who sees it: every signed-in viewer, or admins alone. */
  visibility: "everyone" | "admin";
  /**
   * Its rail glyph: a key of the UI package's icon registry (`ICONS`). In a plugin's page, the
   * page's glyph when the plugin library has no icon for the plugin.
   */
  icon: string;
  /** Its place in the rail among every page, the Web App's own included, ascending; in a plugin's page, its place there. */
  order: number;
}

/** What the Settings dialog hands a contributed page. */
export interface SettingsPageProps {
  /**
   * Goes to another page of the same dialog — by key, the app's own (`archived`) or a contributed
   * one — through the dialog's leave guard, as the rail does. A page the viewer may not open
   * falls back to their first.
   */
  openPage: (key: string) => void;
}

/** `SettingsModule.sections`, code half. */
export interface SettingsSectionCode {
  /** The page's name on the rail and over the pane, read at render time. */
  label: () => string;
  /** The page's explanation behind the "?" beside its heading, when it has one. */
  info?: () => string;
  /** The page. */
  Body: ComponentType<SettingsPageProps>;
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
  /** Its glyph's path (an `ICONS` value). */
  glyph: string;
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

/**
 * What a turn holds before a reply that the model did not write: a message of the harness, or a
 * finished tool call. By it a language of blocks can tell what the model was given from what it
 * says. `rest` fetches a tool's whole output where the page holds only a part of it.
 */
export type ReplyTurnInput =
  | { kind: "harness"; text: string }
  | { kind: "tool"; name: string; arguments: string; output: string; rest?: () => void };

/** What a contributed reply body is handed: the reply's text so far, and how it is arriving. */
export interface ReplyBodyProps {
  text: string;
  /** What the reply's turn held before it, oldest first; the same array while nothing in it changes. */
  turn: readonly ReplyTurnInput[];
  /** More of the text may come, or its last runs are still fading in. */
  streaming: boolean;
  /** The runs of `text` that have just arrived, for a theme that fades text in. */
  arrivals?: readonly { readonly start: number; readonly at: number }[];
}

/**
 * `ChatModule.replyBlocks`, code half: a language of UI blocks a model may write in a reply. While
 * the contributor's server half runs, the first contributor in `order` draws every reply's body
 * through its `Body`, Markdown included (the host's own renderer is `Md`), so prose never
 * changes hands when a first block arrives. While it does not run, the host draws the reply's
 * Markdown itself and passes the text through `plain` first: what the blocks say, as Markdown a
 * person can read, never the tags.
 */
export interface ReplyBlocks {
  Body: ComponentType<ReplyBodyProps>;
  plain(text: string, lang: "zh" | "en", turn: readonly ReplyTurnInput[]): string;
}

/**
 * `ChatModule.pluginOffers`, data half: a preinstalled plugin that Agents made before it are
 * offered in the chat.
 */
export interface PluginOfferData extends Ordered {
  /** The library plugin's name. */
  plugin: string;
  /** The Skill it gives an Agent: an Agent that has it has the plugin. */
  skill: string;
}

/**
 * `ChatModule.pluginOffers`, code half: the plugin's words. The chat does the rest for every
 * plugin alike: it finds the Agents that existed before the plugin and lack it, places one notice
 * above the text box while nothing else stands there, installs on a click through the ordinary
 * plugin installation, and remembers "Not now" for the account.
 */
export interface PluginOffer {
  /** The plugin's name for people, read at render time. */
  title: () => string;
  /** What changes for the reader, as one whole sentence. */
  promise: () => string;
}

// ------------------------------------------------------------------ SessionsModule

/** `SessionsModule.userEvents`, code half: a feature's share of the user event stream. */
export interface UserEventHandler<E = unknown> {
  /** One event the session list did not keep; `source` is the machine it came from, null here. */
  event(ev: E, source: string | null): void;
  /** The stream reconnected past its replay buffer on `source`: events were lost. */
  resync?(source: string | null): void;
}

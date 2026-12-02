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
 */
export interface LinkAction {
  row(href: string): LinkRow | null;
  subscribe(listener: () => void): () => void;
}

/**
 * `ChatModule.composerNotices`, data half: a notice a contributor stands above a conversation's
 * composer whenever its subject is in play (a machine's server needing a restart, say). The
 * notice hides itself when there is nothing to say, so the app renders every contribution as it
 * stands.
 */
export interface ComposerNoticeProps {
  /** The machine the conversation on screen runs on; null while it is on this server. */
  machineId: string | null;
  /** The Project the conversation belongs to. */
  projectId: string | null;
}

/** `ChatModule.composerNotices`, code half: the notice itself. */
export type ChatComposerNotice = ComponentType<ComposerNoticeProps>;

/**
 * `ChatModule.sessionCovers`, code half: the cover a contributor lays over a conversation's
 * composer while its subject keeps the conversation from being written in (the machine out of
 * reach, say) — read for the conversation on screen; null when it has no cover for it. The
 * returned node stands over what is typed in the box, which stays as it was until the subject
 * clears; `drafted` says something is typed or staged under it. Covers read for the
 * conversation's own surfaces take this same shape.
 */
export type ChatComposerCover = (
  projectId: string | null,
  machineId: string | null,
) => ((drafted: boolean) => ReactNode) | null;

/**
 * What a conversation's own history read reports, as a contributor needs it to judge the
 * conversation's machine: the read is `loading` or `failed` (with its `failureCause` and the
 * reason the server is `waitingReason`), `held` while the conversation's machine is known to be
 * down, and `retry`/`reconnect` read it again. `sessionId` is the read's own conversation — a
 * consumer asks for another conversation's view and compares.
 */
export interface ChatOfflineRead {
  sessionId: string | null;
  /** The machine the read's history comes over from, as far as the read knows it. */
  machineId: string | null;
  held: boolean;
  loading: boolean;
  failed: boolean;
  failureCause: unknown;
  waitingReason: string | null;
  retry: () => void;
  reconnect: () => void;
}

/**
 * A conversation's offline view, as a contributor builds it for a consumer to render: the
 * machine by its alias, whether it is connected again, the copy of the conversation the hub
 * holds (`copy` is its items, `"miss"` when the hub has none, `"failed"` when its read failed,
 * null when the live transcript is showing), and the cover for the composer.
 */
export interface ChatOfflineView<Item> {
  alias: string;
  connected: boolean;
  copy: readonly Item[] | "miss" | "failed" | null;
  cover(drafted: boolean): ReactNode;
}

/**
 * A machine's standing while a conversation's history read stands still: the one sentence for
 * it (`headline`), and its own retry row (`retry`), null when nothing is known to be wrong
 * with the machine — a conversation whose history merely loads slowly says so for itself.
 *
 * The rest is the contributor's own wording for the notice the page stands the standing in:
 * `hint`, the sentence under the headline (the read's own error stands there when left out);
 * `action`, the one recovery press beside it (a Retry of the read when left out); `details`,
 * the title of the fold the read's error goes behind (plain "details" when left out).
 */
export interface ChatServerStanding {
  headline: string;
  retry: ReactNode;
  /** The sentence under the headline; the read's own error stands there when left out. */
  hint?: string;
  /** The recovery press offered beside it; a Retry of the read when left out. */
  action?: { label: string; onClick: () => void };
  /** The title of the fold the read's own error goes behind; plain "details" when left out. */
  details?: string;
}

/**
 * `ChatModule.offlineHistory`, code half: the hooks a conversation view calls to let a
 * contributor hold, cover and stand in for a conversation whose subject is out of reach. All
 * are plain hooks a consumer calls unconditionally in render order; the app's own is to show
 * the conversation for itself, and a consumer that gets `null` does exactly that.
 *
 * `Item` is the transcript item the consumer holds and the contributor's offline copy carries
 * — opaque to this contract, which never reads one: the consumer renders the copy it handed
 * over, or its own. Unknown unless both ends name it.
 */
export interface ChatConversationViews<Item = unknown> {
  /** Whether the conversation's reads wait for its machine (`held` in {@link ChatOfflineRead}). */
  useHold(
    projectId: string | null,
    userId: string | null,
    sessionId: string | null,
    ownerMachineId: string | null,
  ): boolean;
  /** The conversation's offline view; null while its live transcript is the one to show. */
  useOfflineView(
    projectId: string | null,
    userId: string | null,
    sessionId: string | null,
    read: ChatOfflineRead,
    items: readonly Item[],
    owner: { machineId: string; alias: string } | null,
  ): ChatOfflineView<Item> | null;
  /** The machine's standing while the history read stands still; null when nothing is wrong. */
  useStanding(projectId: string | null, machineId: string | null): ChatServerStanding | null;
}

// ------------------------------------------------------------------ SessionsModule

/** `SessionsModule.userEvents`, code half: a feature's share of the user event stream. */
export interface UserEventHandler<E = unknown> {
  /** One event the session list did not keep; `source` is the machine it came from, null here. */
  event(ev: E, source: string | null): void;
  /** The stream reconnected past its replay buffer on `source`: events were lost. */
  resync?(source: string | null): void;
}

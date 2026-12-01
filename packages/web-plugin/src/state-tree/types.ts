/**
 * The Web UI state tree's shape — the one tree the Web App's UI state hangs from, and what a
 * plugin's web half may read of it.
 *
 * Three regions, one direction of flow. `global` holds what no scope changes: the signed-in
 * identity (and nothing of what the host can do — that is `host`'s), the host's capabilities,
 * the single transport to the current entry server, and the navigation mirrored from the URL.
 * `scopes` holds the per-scope caches a switch between scopes keeps warm. `view` holds the
 * ephemeral state of the screen — panes, unsent drafts, overlays — keyed so it survives scope
 * switches. Data flows one way: the URL alone decides `navigation`, and everything else is
 * written through the store (`store.ts`), never back into the URL.
 *
 * Nothing here imports the Web App or a domain's library: this is L1, the layer the Web App and
 * every plugin slice stand on. The host app shapes the opaque payloads (`ActorState.user`,
 * `HostCapabilitiesState.uploadLimits`, a scope's `capabilities`) — the tree carries them
 * unread.
 */

/** The one transport's connection states, in the order they occur in a session's life. */
export type TransportStatus = "connecting" | "connected" | "reconnecting" | "offline";

/**
 * The state of the Web App's transport — strictly ONE connection, to the server this page was
 * served by (`currentServerId`). A remote machine's health is ordinary domain data a plugin
 * slice fetches over this connection; it never appears here, so there is no per-server map to
 * keep warm and no second socket to fall out of step with.
 */
export interface TransportState {
  readonly status: TransportStatus;
  /** The entry server this page connects to, or null until the server names itself. */
  readonly currentServerId: string | null;
  /** Last round trip measured on the connection, in milliseconds, or null before one was. */
  readonly rttMs: number | null;
  /** The protocol the connection speaks (e.g. "amsp/1"), or null before it is negotiated. */
  readonly protocolVersion: string | null;
  /** What the last connection attempt failed with, or null while nothing has failed. */
  readonly lastError: string | null;
}

/**
 * One event published on the transport's subscription registry — the hook PRFC-0031's
 * subscription registry will build its fan-out on. The registry carries what the state cannot:
 * facts that happen (a subscription was opened, a server took over) rather than facts that are.
 */
export interface TransportEvent {
  /** What happened, as the transport owner names it (e.g. "subscribe", "handover"). */
  readonly topic: string;
  /** The event's own payload, as the transport owner shapes it. */
  readonly payload?: unknown;
  /** When the event happened, as `Date.now()` reads at publish time. */
  readonly at: number;
}

/**
 * The signed-in identity, and only the identity. The user record is the host app's shape, read
 * by nobody here; `permissions` carries the access words the host derives from it (e.g.
 * "admin"), as plain strings.
 */
export interface ActorState {
  /** The signed-in identity record, as the host app shapes it; null when signed out. */
  readonly user: unknown;
  readonly authenticated: boolean;
  /** True while the identity is being read (a page load before /api/me has answered). */
  readonly loading: boolean;
  readonly permissions: readonly string[];
}

/**
 * What the host (the desktop shell, the server's deployment) lets this session do. Each field
 * is a capability of the HOST, never of the signed-in user — identity lives in `ActorState`.
 */
export interface HostCapabilitiesState {
  /** The server runs in desktop mode, spawned by the desktop shell. */
  readonly desktopMode: boolean;
  /** The server's upload limits, as the host app shapes them; null before the host names them. */
  readonly uploadLimits: unknown;
  /** Company mode is enabled server-wide. */
  readonly companyMode: boolean;
  /** Workspace HTML previews open on a separate origin. */
  readonly previewIsolated: boolean;
  /** Features the server's resolver turned on for this deployment (e.g. "org"). */
  readonly features: readonly string[];
  /** Plugins whose halves this session runs, as the plugin registry knows them. */
  readonly plugins: readonly string[];
}

/**
 * Where the user is, mirrored from the URL — and from nothing else. The URL is the single
 * source of truth: only the URL-sync layer writes this node, so a scope hydrating in the
 * background can never navigate the user away from where they are.
 */
export interface NavigationState {
  /** The URL path the app is at, as `window.location.pathname` reads (or a memory router does). */
  readonly pathname: string;
  /** The scope the URL opened (e.g. "chat/abc"), or null on a page that opens no scope. */
  readonly activeScopeKey: string | null;
  /** The resource inside the active scope the URL points at, or null when it names the scope itself. */
  readonly activeResourceQid: string | null;
  /** Which surface of the page is up (e.g. "chat", "machines"), or null before the first URL. */
  readonly activeView: string | null;
}

/** Where a scope's own hydration stands. */
export type ScopeStatus = "idle" | "hydrating" | "ready" | "error";

/** What a scope is: the dimensions it was opened from, its hydration, and the caps in force. */
export interface ScopeDescriptor {
  readonly scopeKey: string;
  /** The dimensions the scope was opened from (e.g. `{ family: "chat", id: "abc" }`). */
  readonly dimensions: Readonly<Record<string, string>>;
  readonly status: ScopeStatus;
  /** The scope's effective capabilities (PRFC-0030), as the host app shapes them; null until read. */
  readonly capabilities: Readonly<Record<string, unknown>> | null;
  /** Which dimensions a cached answer under this scope varies by (e.g. `["machine"]`). */
  readonly varyBy: readonly string[];
  /** What the scope's hydration failed with, or null while it has not failed. */
  readonly error: string | null;
}

/** Where one cached resource stands, addressed by its `(scopeKey, qid)` slot. */
export interface ResourceEntry {
  readonly qid: string;
  /** What the slot holds (e.g. "session", "machine"), as the fetcher names it. */
  readonly kind: string;
  readonly data: unknown;
  readonly status: ResourceStatus;
  readonly etag: string | null;
  /** The stream position the cached data was read at, for resuming a live stream. */
  readonly lastEventId: string | null;
  /** When the slot was last written, as the store's `now()` reads. */
  readonly updatedAt: number;
  readonly error: string | null;
}

/** Where one cached resource's fetch stands. */
export type ResourceStatus = "idle" | "loading" | "ready" | "error";

/** A resource slot write, as `setScopeResource` merges it: every field optional, qid addressed. */
export interface ResourcePatch {
  readonly kind?: string;
  readonly data?: unknown;
  readonly status?: ResourceStatus;
  readonly etag?: string | null;
  readonly lastEventId?: string | null;
  readonly error?: string | null;
}

/**
 * The ticket a resource request carries from `beginScopeResourceWrite` to its answer's
 * `setScopeResource` write. The write lands only while the ticket is still the newest one for
 * its slot and its scope instance still exists — a slow answer from a scope the user left, one
 * that was evicted and reopened, or one a newer request superseded, is rejected. The ids are
 * the store's own monotonic counters: no two minted tickets are equal, on one slot's two
 * requests or on two different slots.
 */
export interface ScopeResourceWriteToken {
  /** Which generation of the scope instance the request was minted on. */
  readonly scopeEpoch: number;
  /** Which request on the `(scope, qid)` slot the answer answers. */
  readonly requestEpoch: number;
}

/**
 * One scope: its descriptor, the resources cached under it, and the plugin slices open on it.
 * A scope is retained warm while the user switches between scopes, up to the store's
 * `maxScopes`; the scope the URL points at is never evicted.
 */
export interface ScopeEntry {
  readonly descriptor: ScopeDescriptor;
  readonly resources: ReadonlyMap<string, ResourceEntry>;
  /** The plugin slices' state by plugin id, as `registerScopeSlice`'s factories built them. */
  readonly slices: Readonly<Record<string, unknown>>;
}

/** The pane a workbench screen is laid out with, keyed by pane id. */
export interface PaneState {
  readonly openTabs: readonly string[];
  readonly activeTabId: string | null;
  readonly dockTab: string | null;
  readonly sidebarWidth: number | null;
  /** The pane's own layout extras, as the surface that owns the pane shapes them. */
  readonly layout: unknown;
}

/** One attachment held on an unsent draft, as the composer shapes it. */
export interface DraftAttachment {
  readonly [key: string]: unknown;
}

/** The unsent draft of one composer, keyed by the draft's qid — it survives scope switches. */
export interface DraftState {
  readonly text: string;
  readonly attachments: readonly DraftAttachment[];
  /** The message the composer's scroll is anchored to, or null when none is. */
  readonly scrollAnchor: string | null;
  /** When the draft was last edited, as the store's `now()` reads. */
  readonly updatedAt: number;
}

/** One modal or toast the overlays hold, as the surface that opened it names it. */
export interface OverlayEntry {
  readonly id: string;
  readonly kind: string;
  readonly payload?: unknown;
}

/** What the app floats above the page, keyed by nothing — at most one of each is on. */
export interface OverlaysState {
  readonly modals: readonly OverlayEntry[];
  readonly toasts: readonly OverlayEntry[];
  readonly commandPaletteOpen: boolean;
}

/** The ephemeral screen state — panes, drafts, overlays — that survives scope switches. */
export interface ViewState {
  readonly panes: Readonly<Record<string, PaneState>>;
  readonly drafts: Readonly<Record<string, DraftState>>;
  readonly overlays: OverlaysState;
}

/** Everything no scope changes: identity, host capabilities, the one transport, the navigation. */
export interface GlobalState {
  readonly actor: ActorState;
  readonly host: HostCapabilitiesState;
  readonly transport: TransportState;
  readonly navigation: NavigationState;
}

/** The whole tree, as `getState()` reads it: global, the scopes' warm caches, the view. */
export interface WebUiStateTree {
  readonly global: GlobalState;
  readonly scopes: Readonly<Record<string, ScopeEntry>>;
  readonly view: ViewState;
}

/** What a slice factory learns of the scope it is building its state for. */
export interface ScopeSliceContext {
  readonly scopeKey: string;
  readonly descriptor: ScopeDescriptor;
}

/** What a slice factory hands back: the slice's state, and what to run when it is dropped. */
export interface ScopeSliceInstance<S> {
  readonly state: S;
  /** Called once when the slice is unregistered or its scope is evicted. Must not throw. */
  dispose?(): void;
}

/**
 * Builds a plugin slice's per-scope state the first time the slice is opened on a scope.
 * The factory runs once per `(scope, plugin)`; it reads the context and returns the slice's
 * initial state — it does not call back into the store while building.
 */
export type ScopeSliceFactory<S = unknown> = (context: ScopeSliceContext) => ScopeSliceInstance<S>;

/** The options `createWebUiStateTree` takes; every field is optional. */
export interface CreateWebUiStateTreeOptions {
  /**
   * How many scopes stay warm, the active one included. The scope the URL points at is never
   * evicted, so at least one scope always survives. Must be a whole number of at least 1.
   */
  readonly maxScopes?: number;
  /** The clock the tree stamps writes with; `Date.now()` unless a test passes its own. */
  readonly now?: () => number;
  /** The tree's starting values, under the same defaults `types.ts` documents. */
  readonly initialNavigation?: Partial<NavigationState>;
  readonly initialActor?: Partial<ActorState>;
  readonly initialHost?: Partial<HostCapabilitiesState>;
  readonly initialTransport?: Partial<TransportState>;
}

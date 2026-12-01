/**
 * The Web UI state tree's store: one immutable tree, written through named slots, read through
 * fine-grained subscriptions.
 *
 * Every write goes through a method that addresses one slot — an actor field, a scope's
 * descriptor, a `(scopeKey, qid)` resource slot, a view draft — and replaces the tree with a
 * copy that shares every untouched node. That sharing is what keeps the invariants testable by
 * reference: a resource write into `scopes.a` leaves `scopes.b`, `global.navigation` and
 * `view` the same objects they were, so a slow answer addressed at the scope the user already
 * left can never clobber the scope they are on, and nothing a scope or a resource does ever
 * mutates the navigation.
 *
 * Subscriptions come in two grains. `subscribe` fires on every commit; `subscribeSelector`
 * re-evaluates its selector against the new tree and fires only when the selected value
 * changed under the caller's equality (shallow for objects, `Object.is` by default) — that is
 * what the React hooks build their per-field re-renders on.
 *
 * Scopes are retained warm up to `maxScopes`, least recently used first, and the scope the
 * URL points at (`navigation.activeScopeKey`) is never evicted. Evicting a scope disposes the
 * plugin slices opened on it; so does unregistering a slice's factory. A late write addressed
 * at an evicted scope is dropped (it reports `false`) unless the caller asked for the slot to
 * be created — the store never resurrects a cache the eviction just threw away.
 */
import type {
  ActorState,
  CreateWebUiStateTreeOptions,
  DraftState,
  HostCapabilitiesState,
  NavigationState,
  OverlaysState,
  PaneState,
  ResourceEntry,
  ResourcePatch,
  ScopeDescriptor,
  ScopeEntry,
  ScopeSliceFactory,
  ScopeSliceInstance,
  TransportEvent,
  TransportState,
  WebUiStateTree,
} from "./types";

/** The store handle: the tree's reads, its named writes, and the subscriptions on them. */
export interface WebUiStateTreeStore {
  /** The tree as it stands right now. Treat it as immutable — every write replaces it. */
  getState(): WebUiStateTree;
  /** How many commits the tree has taken; useful for memoizing against. */
  getVersion(): number;
  /** Fires after every commit. Returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
  /**
   * Fires when the value `select` reads changed since the last fire, under `isEqual`
   * (`Object.is` unless given). Returns the unsubscribe.
   */
  subscribeSelector<T>(
    select: (state: WebUiStateTree) => T,
    listener: (next: T) => void,
    isEqual?: (a: T, b: T) => boolean,
  ): () => void;

  /** Writes `global.actor`. */
  setActor(patch: Partial<ActorState>): void;
  /** Writes `global.host`. */
  setHostCapabilities(patch: Partial<HostCapabilitiesState>): void;
  /** Writes `global.transport` — the one connection's state, for the current entry server only. */
  setTransport(patch: Partial<TransportState>): void;
  /** Adds a listener to the transport's event registry (PRFC-0031 builds on this). */
  onTransportEvent(listener: (event: TransportEvent) => void): () => void;
  /** Publishes an event to the transport's registry; `at` is stamped with the store's clock. */
  publishTransportEvent(topic: string, payload?: unknown): void;

  /**
   * Writes `global.navigation`. The URL-sync layer is the only caller: navigation mirrors the
   * URL and nothing else, and no other write in the store touches this node.
   */
  setNavigation(patch: Partial<NavigationState>): void;

  /**
   * Returns the scope's descriptor, creating the scope (idle, empty) when it does not exist,
   * and marks the scope most recently used.
   */
  ensureScope(
    scopeKey: string,
    descriptor?: Partial<Omit<ScopeDescriptor, "scopeKey">>,
  ): ScopeDescriptor;
  /** Marks the scope most recently used, without writing anything. */
  touchScope(scopeKey: string): void;
  /** Writes the scope's descriptor. A scope that does not exist is left nonexistent. */
  setScopeDescriptor(scopeKey: string, patch: Partial<Omit<ScopeDescriptor, "scopeKey">>): void;
  /**
   * Writes the resource slot `(scopeKey, qid)`: an existing entry merges the patch (undefined
   * fields keep what they had), a missing one is created with the patch's fields. Always
   * targets its own slot, so a slow answer cannot clobber the active scope. Returns false —
   * and writes nothing — when the scope does not exist and `create` is not set.
   */
  setScopeResource(
    scopeKey: string,
    qid: string,
    patch: ResourcePatch,
    options?: { create?: boolean },
  ): boolean;
  /** Drops the resource slot `(scopeKey, qid)`; a missing scope or slot is left as it was. */
  removeScopeResource(scopeKey: string, qid: string): void;

  /**
   * Registers the factory that builds a plugin's slice state per scope. Throws when a factory
   * is already registered under the plugin id; the returned call unregisters it and disposes
   * every instance built from it.
   */
  registerScopeSlice(pluginId: string, factory: ScopeSliceFactory): () => void;
  /**
   * Returns the plugin slice's state on the scope, building it with the registered factory on
   * first call. Undefined when the scope or the factory does not exist.
   */
  getScopeSlice<S = unknown>(scopeKey: string, pluginId: string): S | undefined;
  /**
   * Updates the plugin slice's state on the scope, building the slice first when it has not
   * been opened yet. Returns false when the scope or the factory does not exist.
   */
  setScopeSliceState<S = unknown>(
    scopeKey: string,
    pluginId: string,
    update: (previous: S) => S,
  ): boolean;

  /** Writes one view pane, creating it with empty defaults when it does not exist. */
  setPane(paneId: string, patch: Partial<PaneState>): void;
  /** Writes one unsent draft, creating it empty when it does not exist; stamps `updatedAt`. */
  setDraft(qid: string, patch: Partial<Omit<DraftState, "updatedAt">>): void;
  /** Drops an unsent draft; a missing one is left as it was. */
  removeDraft(qid: string): void;
  /** Writes `view.overlays`. */
  setOverlays(patch: Partial<OverlaysState>): void;

  /**
   * Tears the store down: unregisters every slice (disposing the instances), and empties every
   * listener set. A test's `afterEach`, or a host swapping the tree, calls this.
   */
  dispose(): void;
}

/** How many scopes stay warm unless the caller bounds it lower. */
const DEFAULT_MAX_SCOPES = 8;

interface SelectorSub<T> {
  select: (state: WebUiStateTree) => T;
  listener: (next: T) => void;
  isEqual: (a: T, b: T) => boolean;
  /** The value last fired, or `has: false` before the first one. */
  last: { has: boolean; value: T };
}

/** What the store keeps of a live slice instance; the tree holds `instance.state` alone. */
interface LiveSliceInstance {
  state: unknown;
  dispose?(): void;
}

const EMPTY_PANE: PaneState = {
  openTabs: [],
  activeTabId: null,
  dockTab: null,
  sidebarWidth: null,
  layout: null,
};

const EMPTY_OVERLAYS: OverlaysState = {
  modals: [],
  toasts: [],
  commandPaletteOpen: false,
};

const EMPTY_TRANSPORT: TransportState = {
  status: "connecting",
  currentServerId: null,
  rttMs: null,
  protocolVersion: null,
  lastError: null,
};

/**
 * `createWebUiStateTree` — the L1 store. One instance per app; the React provider mounts one,
 * and a test builds its own.
 */
export function createWebUiStateTree(
  options: CreateWebUiStateTreeOptions = {},
): WebUiStateTreeStore {
  const maxScopes = options.maxScopes ?? DEFAULT_MAX_SCOPES;
  if (!Number.isInteger(maxScopes) || maxScopes < 1) {
    throw new Error(
      `createWebUiStateTree: maxScopes must be a whole number of at least 1, got ${String(options.maxScopes)}`,
    );
  }
  const now = options.now ?? Date.now;

  let tree: WebUiStateTree = {
    global: {
      actor: {
        user: null,
        authenticated: false,
        loading: true,
        permissions: [],
        ...withoutUndefined(options.initialActor ?? {}),
      },
      host: {
        desktopMode: false,
        uploadLimits: null,
        companyMode: false,
        previewIsolated: false,
        features: [],
        plugins: [],
        ...withoutUndefined(options.initialHost ?? {}),
      },
      transport: { ...EMPTY_TRANSPORT, ...withoutUndefined(options.initialTransport ?? {}) },
      navigation: {
        pathname: "",
        activeScopeKey: null,
        activeResourceQid: null,
        activeView: null,
        ...withoutUndefined(options.initialNavigation ?? {}),
      },
    },
    scopes: {},
    view: { panes: {}, drafts: {}, overlays: { ...EMPTY_OVERLAYS } },
  };
  let version = 0;

  const listeners = new Set<() => void>();
  const selectorSubs = new Set<SelectorSub<unknown>>();
  const transportListeners = new Set<(event: TransportEvent) => void>();
  const sliceFactories = new Map<string, ScopeSliceFactory>();
  /** The live slice instances, per scope: the tree holds their state, this holds their dispose. */
  const sliceInstances = new Map<string, Map<string, LiveSliceInstance>>();
  /** The scopes' LRU order, least recently used first. Not part of the tree. */
  let lru: string[] = [];

  const commit = (next: WebUiStateTree): void => {
    if (next === tree) return;
    tree = next;
    version += 1;
    // Selector subscriptions first: their listeners are what React schedules a re-render with,
    // and by the time they run the tree has already been swapped, so a read inside a listener
    // sees the committed state.
    for (const sub of [...selectorSubs]) {
      const value = sub.select(tree);
      if (!sub.last.has || !sub.isEqual(sub.last.value, value)) {
        sub.last = { has: true, value };
        sub.listener(value);
      }
    }
    for (const listener of [...listeners]) listener();
  };

  /**
   * Commits `next` after evicting scopes over the limit, and disposes the evicted scopes'
   * slice instances only once the tree (and the notifications) has settled — a dispose that
   * writes back through the store then lands on the committed tree, not on a stale draft.
   */
  const commitWithEviction = (candidate: WebUiStateTree): void => {
    let next = candidate;
    const dropped: LiveSliceInstance[] = [];
    const active = next.global.navigation.activeScopeKey;
    if (Object.keys(next.scopes).length > maxScopes) {
      let scopes = next.scopes;
      for (const key of lru) {
        if (Object.keys(scopes).length <= maxScopes) break;
        if (key === active || !(key in scopes)) continue;
        const instances = sliceInstances.get(key);
        if (instances !== undefined) {
          for (const instance of instances.values()) dropped.push(instance);
          sliceInstances.delete(key);
        }
        const { [key]: _evicted, ...rest } = scopes;
        scopes = rest;
      }
      lru = lru.filter((key) => key in scopes);
      next = scopes === next.scopes ? next : { ...next, scopes };
    }
    commit(next);
    for (const instance of dropped) instance.dispose?.();
  };

  const touch = (scopeKey: string): void => {
    lru = lru.filter((key) => key !== scopeKey);
    lru.push(scopeKey);
  };

  const withScope = (scopeKey: string, scope: ScopeEntry): WebUiStateTree => ({
    ...tree,
    scopes: { ...tree.scopes, [scopeKey]: scope },
  });

  const ensureScope = (
    scopeKey: string,
    descriptor?: Partial<Omit<ScopeDescriptor, "scopeKey">>,
  ): ScopeDescriptor => {
    const existing = tree.scopes[scopeKey];
    if (existing !== undefined) {
      touch(scopeKey);
      return existing.descriptor;
    }
    const full: ScopeDescriptor = {
      scopeKey,
      dimensions: {},
      status: "idle",
      capabilities: null,
      varyBy: [],
      error: null,
      ...withoutUndefined(descriptor ?? {}),
    };
    touch(scopeKey);
    commitWithEviction(withScope(scopeKey, { descriptor: full, resources: new Map(), slices: {} }));
    return full;
  };

  const setScopeDescriptor = (
    scopeKey: string,
    patch: Partial<Omit<ScopeDescriptor, "scopeKey">>,
  ): void => {
    const scope = tree.scopes[scopeKey];
    if (scope === undefined) return;
    touch(scopeKey);
    commit(
      withScope(scopeKey, {
        ...scope,
        descriptor: { ...scope.descriptor, ...withoutUndefined(patch) },
      }),
    );
  };

  const setScopeResource = (
    scopeKey: string,
    qid: string,
    patch: ResourcePatch,
    writeOptions?: { create?: boolean },
  ): boolean => {
    let scope = tree.scopes[scopeKey];
    if (scope === undefined) {
      if (writeOptions?.create !== true) return false;
      ensureScope(scopeKey);
      scope = tree.scopes[scopeKey];
      if (scope === undefined) return false; // the factory of a slice could not evict it, but stay safe
    }
    const clean = withoutUndefined(patch);
    const previous = scope.resources.get(qid);
    const entry: ResourceEntry =
      previous === undefined
        ? {
            qid,
            kind: clean.kind ?? "unknown",
            data: clean.data,
            status: clean.status ?? "idle",
            etag: clean.etag ?? null,
            lastEventId: clean.lastEventId ?? null,
            error: clean.error ?? null,
            updatedAt: now(),
          }
        : { ...previous, ...clean, updatedAt: now() };
    const resources = new Map(scope.resources);
    resources.set(qid, entry);
    touch(scopeKey);
    commit(withScope(scopeKey, { ...scope, resources }));
    return true;
  };

  const removeScopeResource = (scopeKey: string, qid: string): void => {
    const scope = tree.scopes[scopeKey];
    if (scope === undefined || !scope.resources.has(qid)) return;
    const resources = new Map(scope.resources);
    resources.delete(qid);
    touch(scopeKey);
    commit(withScope(scopeKey, { ...scope, resources }));
  };

  const stripSliceState = (scopeKey: string, pluginId: string): void => {
    const scope = tree.scopes[scopeKey];
    if (scope === undefined || !(pluginId in scope.slices)) return;
    const { [pluginId]: _stripped, ...slices } = scope.slices;
    commit(withScope(scopeKey, { ...scope, slices }));
  };

  const unregisterScopeSlice = (pluginId: string): void => {
    if (sliceFactories.get(pluginId) === undefined) return;
    sliceFactories.delete(pluginId);
    const dropped: { scopeKey: string; instance: LiveSliceInstance }[] = [];
    for (const [scopeKey, instances] of [...sliceInstances]) {
      const instance = instances.get(pluginId);
      if (instance === undefined) continue;
      instances.delete(pluginId);
      if (instances.size === 0) sliceInstances.delete(scopeKey);
      dropped.push({ scopeKey, instance });
      stripSliceState(scopeKey, pluginId);
    }
    for (const { instance } of dropped) instance.dispose?.();
  };

  const getScopeSlice = <S>(scopeKey: string, pluginId: string): S | undefined => {
    const live = sliceInstances.get(scopeKey)?.get(pluginId);
    if (live !== undefined) return live.state as S;
    const scope = tree.scopes[scopeKey];
    const factory = sliceFactories.get(pluginId);
    if (scope === undefined || factory === undefined) return undefined;
    const instance = factory({ scopeKey, descriptor: scope.descriptor }) as LiveSliceInstance;
    if (instance === null || typeof instance !== "object") {
      throw new Error(
        `registerScopeSlice: the factory of plugin "${pluginId}" did not return a slice instance`,
      );
    }
    let perScope = sliceInstances.get(scopeKey);
    if (perScope === undefined) {
      perScope = new Map();
      sliceInstances.set(scopeKey, perScope);
    }
    perScope.set(pluginId, instance);
    // The factory may not call back into the store, but it runs synchronously inside this read,
    // so take the scope again before writing: the tree may have moved underneath.
    const current = tree.scopes[scopeKey];
    if (current === undefined) {
      instance.dispose?.();
      perScope.delete(pluginId);
      if (perScope.size === 0) sliceInstances.delete(scopeKey);
      return undefined;
    }
    touch(scopeKey);
    commit(
      withScope(scopeKey, {
        ...current,
        slices: { ...current.slices, [pluginId]: instance.state },
      }),
    );
    return instance.state as S;
  };

  const setScopeSliceState = <S>(
    scopeKey: string,
    pluginId: string,
    update: (previous: S) => S,
  ): boolean => {
    if (tree.scopes[scopeKey] === undefined || !sliceFactories.has(pluginId)) return false;
    let live = sliceInstances.get(scopeKey)?.get(pluginId);
    if (live === undefined) {
      getScopeSlice(scopeKey, pluginId);
      live = sliceInstances.get(scopeKey)?.get(pluginId);
      if (live === undefined) return false;
    }
    const next = update(live.state as S);
    if (Object.is(next, live.state)) return true;
    live.state = next;
    const scope = tree.scopes[scopeKey];
    if (scope === undefined) return true; // an update callback evicted the scope; keep the state it left
    touch(scopeKey);
    commit(
      withScope(scopeKey, {
        ...scope,
        slices: { ...scope.slices, [pluginId]: next },
      }),
    );
    return true;
  };

  const store: WebUiStateTreeStore = {
    getState: () => tree,
    getVersion: () => version,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    subscribeSelector<T>(select, listener, isEqual = Object.is) {
      const sub: SelectorSub<T> = {
        select,
        listener,
        isEqual,
        last: { has: true, value: select(tree) },
      };
      selectorSubs.add(sub as SelectorSub<unknown>);
      return () => selectorSubs.delete(sub as SelectorSub<unknown>);
    },

    setActor(patch) {
      commit({
        ...tree,
        global: {
          ...tree.global,
          actor: { ...tree.global.actor, ...withoutUndefined(patch) },
        },
      });
    },

    setHostCapabilities(patch) {
      commit({
        ...tree,
        global: {
          ...tree.global,
          host: { ...tree.global.host, ...withoutUndefined(patch) },
        },
      });
    },

    setTransport(patch) {
      commit({
        ...tree,
        global: {
          ...tree.global,
          transport: { ...tree.global.transport, ...withoutUndefined(patch) },
        },
      });
    },

    onTransportEvent(listener) {
      transportListeners.add(listener);
      return () => transportListeners.delete(listener);
    },

    publishTransportEvent(topic, payload) {
      const event: TransportEvent = { topic, payload, at: now() };
      for (const listener of [...transportListeners]) listener(event);
    },

    setNavigation(patch) {
      commit({
        ...tree,
        global: {
          ...tree.global,
          navigation: { ...tree.global.navigation, ...withoutUndefined(patch) },
        },
      });
    },

    ensureScope,

    /** Marks the scope most recently used; a scope that does not exist is left alone. */
    touchScope(scopeKey) {
      if (tree.scopes[scopeKey] !== undefined) touch(scopeKey);
    },

    setScopeDescriptor,
    setScopeResource,
    removeScopeResource,

    registerScopeSlice(pluginId, factory) {
      if (sliceFactories.has(pluginId)) {
        throw new Error(
          `registerScopeSlice: a factory is already registered for plugin "${pluginId}"`,
        );
      }
      sliceFactories.set(pluginId, factory);
      return () => {
        if (sliceFactories.get(pluginId) === factory) unregisterScopeSlice(pluginId);
      };
    },

    getScopeSlice,
    setScopeSliceState,

    setPane(paneId, patch) {
      const panes = tree.view.panes;
      const previous = panes[paneId];
      const pane: PaneState =
        previous === undefined
          ? { ...EMPTY_PANE, ...withoutUndefined(patch) }
          : { ...previous, ...withoutUndefined(patch) };
      commit({
        ...tree,
        view: { ...tree.view, panes: { ...panes, [paneId]: pane } },
      });
    },

    setDraft(qid, patch) {
      const drafts = tree.view.drafts;
      const previous = drafts[qid];
      const clean = withoutUndefined(patch);
      const draft: DraftState =
        previous === undefined
          ? {
              text: clean.text ?? "",
              attachments: clean.attachments ?? [],
              scrollAnchor: clean.scrollAnchor ?? null,
              updatedAt: now(),
            }
          : { ...previous, ...clean, updatedAt: now() };
      commit({ ...tree, view: { ...tree.view, drafts: { ...drafts, [qid]: draft } } });
    },

    removeDraft(qid) {
      const drafts = tree.view.drafts;
      if (drafts[qid] === undefined) return;
      const { [qid]: _removed, ...rest } = drafts;
      commit({ ...tree, view: { ...tree.view, drafts: rest } });
    },

    setOverlays(patch) {
      commit({
        ...tree,
        view: {
          ...tree.view,
          overlays: { ...tree.view.overlays, ...withoutUndefined(patch) },
        },
      });
    },

    dispose() {
      // The listeners go first: stripping the slices below commits, and those commits must not
      // reach anyone — after dispose, nothing on this store fires.
      listeners.clear();
      selectorSubs.clear();
      transportListeners.clear();
      for (const pluginId of [...sliceFactories.keys()]) unregisterScopeSlice(pluginId);
      lru = [];
    },
  };
  return store;
}

/**
 * `Object.is` over an object's own fields — the equality a selector that rebuilds a small
 * record (a hook's derived view, a component's props bundle) passes to `subscribeSelector` so
 * it re-renders on a real change and not on every commit.
 */
export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysOfA = Object.keys(a as object);
  const keysOfB = Object.keys(b as object);
  if (keysOfA.length !== keysOfB.length) return false;
  return keysOfA.every((key) =>
    Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  );
}

/** A copy of `patch` without its undefined fields, so a partial write never clears a field. */
function withoutUndefined<T extends object>(patch: T): Partial<T> {
  const clean: { [K in keyof T]?: T[K] } = {};
  for (const key of Object.keys(patch) as (keyof T & string)[]) {
    if (patch[key] !== undefined) clean[key] = patch[key];
  }
  return clean;
}

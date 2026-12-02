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
 * Keyed records (`scopes`, a scope's `slices`, the panes, the drafts) carry no
 * `Object.prototype`, so a key like `"constructor"` or `"__proto__"` is only ever a key.
 *
 * Subscriptions come in two grains. `subscribe` fires on every commit and whenever the slice
 * registry moves; `subscribeSelector` re-evaluates its selector against the new tree and fires
 * only when the selected value changed under the caller's equality (shallow for objects,
 * `Object.is` by default) — that is what non-React readers build their per-field updates on
 * (the React hooks subscribe to `subscribe` directly and re-read through their own selection).
 *
 * Scopes are retained warm up to `maxScopes`, least recently used first, and the scope the
 * URL points at (`navigation.activeScopeKey`) is never evicted. Evicting a scope disposes the
 * plugin slices opened on it; so does unregistering a slice's factory. A late write addressed
 * at an evicted scope is dropped (it reports `false`) unless the caller asked for the slot to
 * be created — the store never resurrects a cache the eviction just threw away — and a write
 * carrying a `beginScopeResourceWrite` token lands only while its scope instance still exists
 * and no newer request took the slot. The token's ids are the store's own monotonic counters:
 * no two minted tokens are equal, on one slot's two requests or on two different slots.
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
  ScopeResourceWriteToken,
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
  /**
   * Fires after every commit, and whenever the registry epoch moves (a scope or a slice
   * factory came or went). Returns the unsubscribe.
   */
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

  /**
   * A number that moves whenever the set of scopes or slice factories changes — a scope is
   * created or evicted, a factory registers or unregisters. `subscribe`'s listeners hear
   * every move, so a view can key a slice-opening effect on it.
   */
  getRegistryEpoch(): number;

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
   * URL and nothing else, and no other write in the store touches this node. A write that
   * would change nothing writes nothing.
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
   * and writes nothing — when the scope does not exist and `create` is not set, or when a
   * `token` is given that no longer matches: its scope instance is gone or was evicted and
   * reopened, or a newer request began for the same slot.
   */
  setScopeResource(
    scopeKey: string,
    qid: string,
    patch: ResourcePatch,
    options?: { create?: boolean; token?: ScopeResourceWriteToken },
  ): boolean;
  /**
   * Mints the write ticket a resource request carries: pass it back as `setScopeResource`'s
   * `token` so the answer lands only while nothing superseded it. Null when the scope does
   * not exist — there is nothing to attach the request to.
   */
  beginScopeResourceWrite(scopeKey: string, qid: string): ScopeResourceWriteToken | null;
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

/**
 * What the store keeps of a live slice instance. Store-owned, never the factory's own object:
 * the state is copied here so the store's updates never mutate what a factory handed back
 * (possibly frozen), and `disposed` keeps a second dispose call a no-op.
 */
interface LiveSliceInstance {
  state: unknown;
  dispose?(): void;
  disposed: boolean;
}

/** A keyed record without `Object.prototype`, so a key like `"constructor"` is only a key. */
function keyed<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

/** `record` with `key` set, keeping the null prototype. */
function withKey<T>(record: Readonly<Record<string, T>>, key: string, value: T): Record<string, T> {
  const next = keyed<T>();
  for (const own of Object.keys(record)) next[own] = record[own]!;
  next[key] = value;
  return next;
}

/** `record` without `key`, keeping the null prototype. */
function withoutKey<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const next = keyed<T>();
  for (const own of Object.keys(record)) {
    if (own !== key) next[own] = record[own]!;
  }
  return next;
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
    scopes: keyed(),
    view: { panes: keyed(), drafts: keyed(), overlays: { ...EMPTY_OVERLAYS } },
  };
  let version = 0;

  const listeners = new Set<() => void>();
  const selectorSubs = new Set<SelectorSub<unknown>>();
  const transportListeners = new Set<(event: TransportEvent) => void>();
  const sliceFactories = new Map<string, ScopeSliceFactory>();
  /** One token per registration, so an old cleanup never unregisters a newer registration. */
  const sliceFactoryTokens = new Map<string, number>();
  let registrationSeq = 0;
  /**
   * The live slice instances, per scope: the tree holds their state, this holds their dispose.
   * The instances are the store's own wrappers, never the factory's returned object.
   */
  const sliceInstances = new Map<string, Map<string, LiveSliceInstance>>();
  /** Each scope key's current generation: the store's next generation id at its creation. */
  const scopeEpochs = new Map<string, number>();
  /** Each slot's newest request, per scope: `beginScopeResourceWrite` mints against it. */
  const requestEpochs = new Map<string, Map<string, number>>();
  /**
   * The store's next scope generation id. Monotonic across the store's whole life — creations,
   * evictions and reopens — never reset or reused, so no two scope instances ever share one and
   * a token minted on an earlier instance can never match a later one.
   */
  let nextScopeGen = 0;
  /**
   * The store's next request id. Monotonic across every slot of every scope — two slots' first
   * requests never mint the same token, and nothing an eviction or a reopen resets can repeat
   * one.
   */
  let nextRequestGen = 0;
  /** Moves when the set of scopes or slice factories changes; `subscribe` hears every move. */
  let registryEpoch = 0;
  /** The scopes' LRU order, least recently used first. Not part of the tree. */
  let lru: string[] = [];

  const notify = (): void => {
    // Selector subscriptions first: their listeners are what React schedules a re-render with,
    // and by the time they run the tree has already been swapped, so a read inside a listener
    // sees the committed state. Deliver to EVERY subscriber before rethrowing the first error so
    // one throwing listener never skips remaining subscribers.
    let firstError: unknown;
    let hasError = false;
    for (const sub of [...selectorSubs]) {
      try {
        const value = sub.select(tree);
        if (!sub.last.has || !sub.isEqual(sub.last.value, value)) {
          sub.last = { has: true, value };
          sub.listener(value);
        }
      } catch (err) {
        if (!hasError) {
          firstError = err;
          hasError = true;
        }
      }
    }
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (err) {
        if (!hasError) {
          firstError = err;
          hasError = true;
        }
      }
    }
    if (hasError) throw firstError;
  };

  const commit = (next: WebUiStateTree): void => {
    if (next === tree) return;
    tree = next;
    version += 1;
    notify();
  };

  /** Disposes a detached slice instance, at most once. */
  const disposeInstance = (instance: LiveSliceInstance): void => {
    if (instance.disposed) return;
    instance.disposed = true;
    instance.dispose?.();
  };

  /**
   * Commits `next` after evicting scopes over the limit, and disposes the evicted scopes'
   * slice instances only once the tree (and the notifications) has settled — a dispose that
   * writes back through the store then lands on the committed tree, not on a stale draft. A
   * subscriber that throws does not skip the disposals.
   */
  const commitWithEviction = (candidate: WebUiStateTree): void => {
    let next = candidate;
    const dropped: LiveSliceInstance[] = [];
    const active = next.global.navigation.activeScopeKey;
    if (Object.keys(next.scopes).length > maxScopes) {
      let scopes = next.scopes;
      for (const key of lru) {
        if (Object.keys(scopes).length <= maxScopes) break;
        if (key === active || !Object.hasOwn(scopes, key)) continue;
        const instances = sliceInstances.get(key);
        if (instances !== undefined) {
          for (const instance of instances.values()) dropped.push(instance);
          sliceInstances.delete(key);
        }
        // The write-token metadata goes with the scope: the ids are the store's own monotonic
        // counter, so the deleted entries can never collide with the key's next instance —
        // and the store holds no token bookkeeping for scopes it no longer keeps.
        scopeEpochs.delete(key);
        requestEpochs.delete(key);
        scopes = withoutKey(scopes, key);
        registryEpoch += 1;
      }
      lru = lru.filter((key) => Object.hasOwn(scopes, key));
      next = scopes === next.scopes ? next : { ...next, scopes };
    }
    try {
      commit(next);
    } finally {
      for (const instance of dropped) disposeInstance(instance);
    }
  };

  const touch = (scopeKey: string): void => {
    lru = lru.filter((key) => key !== scopeKey);
    lru.push(scopeKey);
  };

  const withScope = (scopeKey: string, scope: ScopeEntry): WebUiStateTree => ({
    ...tree,
    scopes: withKey(tree.scopes, scopeKey, scope),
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
    // A new scope instance is a generation the store has never handed out before, so a write
    // token minted on an earlier instance of the same key can never land on this one. The
    // id is the store's own monotonic counter, not a per-key counter a delete could reset.
    nextScopeGen += 1;
    scopeEpochs.set(scopeKey, nextScopeGen);
    registryEpoch += 1;
    commitWithEviction(
      withScope(scopeKey, { descriptor: full, resources: new Map(), slices: keyed() }),
    );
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
    writeOptions?: { create?: boolean; token?: ScopeResourceWriteToken },
  ): boolean => {
    // A token-guarded write addresses the scope instance its request was minted on: one that
    // has since vanished is rejected, and `create` never resurrects it.
    if (writeOptions?.token !== undefined && tree.scopes[scopeKey] === undefined) return false;
    let scope = tree.scopes[scopeKey];
    if (scope === undefined) {
      if (writeOptions?.create !== true) return false;
      ensureScope(scopeKey);
      scope = tree.scopes[scopeKey];
      if (scope === undefined) return false; // the factory of a slice could not evict it, but stay safe
    }
    if (writeOptions?.token !== undefined) {
      const token = writeOptions.token;
      const superseded =
        scopeEpochs.get(scopeKey) !== token.scopeEpoch ||
        requestEpochs.get(scopeKey)?.get(qid) !== token.requestEpoch;
      if (superseded) return false;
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
        : // The addressed qid stays authoritative: a patch never re-addresses the entry.
          { ...previous, ...clean, qid, updatedAt: now() };
    const resources = new Map(scope.resources);
    resources.set(qid, entry);
    touch(scopeKey);
    commit(withScope(scopeKey, { ...scope, resources }));
    return true;
  };

  const beginScopeResourceWrite = (
    scopeKey: string,
    qid: string,
  ): ScopeResourceWriteToken | null => {
    const scopeEpoch = scopeEpochs.get(scopeKey);
    if (scopeEpoch === undefined || tree.scopes[scopeKey] === undefined) return null;
    // The request id is the store's own monotonic counter: two slots' first requests — even on
    // the same scope, even after an eviction and a reopen — never mint the same token.
    nextRequestGen += 1;
    let perScope = requestEpochs.get(scopeKey);
    if (perScope === undefined) {
      perScope = new Map();
      requestEpochs.set(scopeKey, perScope);
    }
    perScope.set(qid, nextRequestGen);
    return { scopeEpoch, requestEpoch: nextRequestGen };
  };

  const removeScopeResource = (scopeKey: string, qid: string): void => {
    const scope = tree.scopes[scopeKey];
    if (scope === undefined || !scope.resources.has(qid)) return;
    const resources = new Map(scope.resources);
    resources.delete(qid);
    touch(scopeKey);
    commit(withScope(scopeKey, { ...scope, resources }));
  };

  const unregisterScopeSlice = (pluginId: string): void => {
    if (!sliceFactoryTokens.has(pluginId)) return;
    sliceFactories.delete(pluginId);
    sliceFactoryTokens.delete(pluginId);
    // The registry moved: the epoch moves with it, and the store's subscribers hear it even
    // when no tree commit follows.
    registryEpoch += 1;
    const detached: LiveSliceInstance[] = [];
    let scopes = tree.scopes;
    let stripped = false;
    for (const [scopeKey, instances] of [...sliceInstances]) {
      const instance = instances.get(pluginId);
      if (instance === undefined) continue;
      instances.delete(pluginId);
      if (instances.size === 0) sliceInstances.delete(scopeKey);
      detached.push(instance);
      const scope = scopes[scopeKey];
      if (scope !== undefined && Object.hasOwn(scope.slices, pluginId)) {
        scopes = withKey(scopes, scopeKey, {
          ...scope,
          slices: withoutKey(scope.slices, pluginId),
        });
        stripped = true;
      }
    }
    try {
      // One commit for every scope the slice was on — and the disposals run even if a
      // subscriber threw:
      if (stripped) commit({ ...tree, scopes });
      else notify();
    } finally {
      for (const instance of detached) disposeInstance(instance);
    }
  };

  const getScopeSlice = <S>(scopeKey: string, pluginId: string): S | undefined => {
    const live = sliceInstances.get(scopeKey)?.get(pluginId);
    if (live !== undefined) return live.state as S;
    const scope = tree.scopes[scopeKey];
    const factory = sliceFactories.get(pluginId);
    if (scope === undefined || factory === undefined) return undefined;
    const produced = factory({ scopeKey, descriptor: scope.descriptor });
    if (produced === null || typeof produced !== "object") {
      throw new Error(
        `registerScopeSlice: the factory of plugin "${pluginId}" did not return a slice instance`,
      );
    }
    // The store wraps what the factory handed back: its state and dispose are copied onto a
    // store-owned record, so the store's bookkeeping — and a later update — never mutates the
    // factory's, possibly frozen, object.
    const instance: LiveSliceInstance = {
      state: produced.state,
      dispose: produced.dispose?.bind(produced),
      disposed: false,
    };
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
      perScope.delete(pluginId);
      if (perScope.size === 0) sliceInstances.delete(scopeKey);
      disposeInstance(instance);
      return undefined;
    }
    touch(scopeKey);
    commit(
      withScope(scopeKey, {
        ...current,
        slices: withKey(current.slices, pluginId, instance.state),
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
    const generationAtStart = scopeEpochs.get(scopeKey);
    const next = update(live.state as S);
    if (Object.is(next, live.state)) return true;
    // The updater may have called back into the store: only the same instance, on the same
    // scope generation, still owns the slot. A superseded or reopened scope keeps what the
    // store has; the updater's result is dropped.
    if (sliceInstances.get(scopeKey)?.get(pluginId) !== live) return true;
    if (scopeEpochs.get(scopeKey) !== generationAtStart) return true;
    live.state = next;
    const scope = tree.scopes[scopeKey];
    if (scope === undefined) return true; // an update callback evicted the scope; keep the state it left
    touch(scopeKey);
    commit(withScope(scopeKey, { ...scope, slices: withKey(scope.slices, pluginId, next) }));
    return true;
  };

  const store: WebUiStateTreeStore = {
    getState: () => tree,
    getVersion: () => version,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    subscribeSelector<T>(
      select: (state: WebUiStateTree) => T,
      listener: (next: T) => void,
      isEqual: (a: T, b: T) => boolean = Object.is,
    ) {
      const sub: SelectorSub<T> = {
        select,
        listener,
        isEqual,
        last: { has: true, value: select(tree) },
      };
      selectorSubs.add(sub as SelectorSub<unknown>);
      return () => selectorSubs.delete(sub as SelectorSub<unknown>);
    },

    getRegistryEpoch: () => registryEpoch,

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
      const merged = { ...tree.global.navigation, ...withoutUndefined(patch) };
      // The URL-sync layer may mirror while rendering; a write that would change nothing
      // writes nothing, so a replayed render is a no-op.
      if (shallowEqual(merged, tree.global.navigation)) return;
      commit({ ...tree, global: { ...tree.global, navigation: merged } });
    },

    ensureScope,

    /** Marks the scope most recently used; a scope that does not exist is left alone. */
    touchScope(scopeKey) {
      if (tree.scopes[scopeKey] !== undefined) touch(scopeKey);
    },

    setScopeDescriptor,
    setScopeResource,
    beginScopeResourceWrite,
    removeScopeResource,

    registerScopeSlice(pluginId, factory) {
      if (sliceFactories.has(pluginId)) {
        throw new Error(
          `registerScopeSlice: a factory is already registered for plugin "${pluginId}"`,
        );
      }
      // One token per registration: an old cleanup's second call — or a cleanup racing a
      // re-registration of the same function — never unregisters a newer registration.
      const token = ++registrationSeq;
      sliceFactories.set(pluginId, factory);
      sliceFactoryTokens.set(pluginId, token);
      registryEpoch += 1;
      try {
        notify();
      } catch (err) {
        if (sliceFactoryTokens.get(pluginId) === token) {
          sliceFactories.delete(pluginId);
          sliceFactoryTokens.delete(pluginId);
        }
        throw err;
      }
      return () => {
        if (sliceFactoryTokens.get(pluginId) === token) unregisterScopeSlice(pluginId);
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
      commit({ ...tree, view: { ...tree.view, panes: withKey(panes, paneId, pane) } });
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
      commit({ ...tree, view: { ...tree.view, drafts: withKey(drafts, qid, draft) } });
    },

    removeDraft(qid) {
      const drafts = tree.view.drafts;
      if (drafts[qid] === undefined) return;
      commit({ ...tree, view: { ...tree.view, drafts: withoutKey(drafts, qid) } });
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
      // The listeners go first: unregistering the slices below commits, and those commits must
      // not reach anyone — after dispose, nothing on this store fires.
      listeners.clear();
      selectorSubs.clear();
      transportListeners.clear();
      for (const pluginId of [...sliceFactoryTokens.keys()]) unregisterScopeSlice(pluginId);
      // The bookkeeping maps go too: a disposed store mints no write tokens and holds no
      // metadata for anything.
      sliceFactories.clear();
      sliceFactoryTokens.clear();
      sliceInstances.clear();
      scopeEpochs.clear();
      requestEpochs.clear();
      lru = [];
    },
  };
  return store;
}

/**
 * `Object.is` over an object's own fields — the equality a selector that rebuilds a small
 * record (a hook's derived view, a component's props bundle) passes to `subscribeSelector` so
 * it re-renders on a real change and not on every commit. A field one side lacks and the other
 * holds as `undefined` is a difference, not a match.
 */
export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysOfA = Object.keys(a as object);
  const keysOfB = Object.keys(b as object);
  if (keysOfA.length !== keysOfB.length) return false;
  return keysOfA.every((key) => {
    const record = b as Record<string, unknown>;
    return (
      Object.hasOwn(record, key) && Object.is((a as Record<string, unknown>)[key], record[key])
    );
  });
}

/** A copy of `patch` without its undefined fields, so a partial write never clears a field. */
function withoutUndefined<T extends object>(patch: T): Partial<T> {
  const clean: { [K in keyof T]?: T[K] } = {};
  for (const key of Object.keys(patch) as (keyof T & string)[]) {
    if (patch[key] !== undefined) clean[key] = patch[key];
  }
  return clean;
}

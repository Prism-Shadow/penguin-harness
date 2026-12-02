/**
 * React bindings for the Web UI state tree: the provider that owns the store, and the hooks
 * that read it.
 *
 * The provider is mounted once, at the app's root; every hook below it reads through
 * `useStateTreeSelector`, which keeps the reference it last returned until the value it reads
 * really changed — a selector that rebuilds a record on every call passes `shallowEqual` so
 * the record's reference stands while its fields do. The selection is cached against the
 * immutable root snapshot it was read from, and the subscription is the store's raw one, so a
 * selector whose closure changed (a different qid, say) is re-read on the next store event
 * with no stale baseline left behind.
 *
 * The navigation is mirrored in from the URL and never the other way: the provider mirrors
 * what a `navigationSource` reports — the store is created with the URL as its first
 * navigation snapshot, and every move is mirrored from a layout effect, so every child's
 * effects find it in place — and the host app may instead mount its own mirror from its router
 * (packages/web does — see its `state/web-ui-tree.tsx`). No hook here navigates.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createWebUiStateTree, shallowEqual } from "./store";
import type { WebUiStateTreeStore } from "./store";
import type {
  ActorState,
  CreateWebUiStateTreeOptions,
  DraftState,
  HostCapabilitiesState,
  NavigationState,
  ResourceEntry,
  TransportState,
  WebUiStateTree,
} from "./types";

const StateTreeContext = createContext<WebUiStateTreeStore | null>(null);
const NavigationOverrideContext = createContext<NavigationState | null>(null);

/**
 * Provides a React-priority navigation snapshot synchronized with the router's committed render
 * (including inside `React.startTransition` and deferred view transitions) so hooks below read the
 * exact navigation paired with the rendered route.
 */
export function WebUiNavigationOverrideProvider({
  navigation,
  children,
}: {
  navigation: NavigationState | null;
  children?: ReactNode;
}) {
  return (
    <NavigationOverrideContext.Provider value={navigation}>
      {children}
    </NavigationOverrideContext.Provider>
  );
}

/** Where the URL comes from, as the host app reports it: what to read, and when it moved. */
export interface NavigationSource {
  /** The URL pathname the app is at right now. */
  read(): string;
  /** Subscribes to the URL's moves; the returned call unsubscribes. */
  subscribe(onChange: () => void): () => void;
  /**
   * Derives the navigation fields beyond the pathname from a pathname. Fields it returns
   * replace what the tree holds; fields it omits keep what they had; to clear one, return
   * null for it. Absent: only the pathname is mirrored.
   */
  parse?(pathname: string): Partial<Omit<NavigationState, "pathname">> | undefined;
}

export interface WebUiStateTreeProviderProps {
  children?: ReactNode;
  /**
   * An existing store — a test's, or a host that owns the tree's lifetime. When absent the
   * provider creates one from the options below and disposes it when the provider unmounts
   * for good (a StrictMode mount → cleanup → mount replay cancels the disposal).
   */
  store?: WebUiStateTreeStore;
  /** Store options, used only when `store` is not given. */
  maxScopes?: number;
  now?: () => number;
  initialNavigation?: Partial<NavigationState>;
  initialActor?: Partial<ActorState>;
  initialHost?: Partial<HostCapabilitiesState>;
  initialTransport?: Partial<TransportState>;
  /**
   * The URL the navigation mirrors, when the host does not mount its own mirror. The store is
   * created with the URL as its first navigation snapshot — so the first render of every child
   * already sees the address — and every move the source's subscription reports is mirrored
   * from a layout effect, a commit-phase write before the browser paints. One direction, URL
   * into the tree, never a navigation back out.
   */
  navigationSource?: NavigationSource;
}

/** Writes what a navigation source reports into the store's navigation. One direction. */
function mirrorNavigation(store: WebUiStateTreeStore, source: NavigationSource): void {
  const pathname = source.read();
  const parsed = source.parse?.(pathname);
  store.setNavigation({ pathname, ...parsed });
}

/**
 * The store options with the URL the source reports as the tree's first navigation snapshot.
 * The provider's store is born with the address, so the first render of every child already
 * sees it and no state update runs during a render; the fields the source's parse decides
 * replace the options' — an explicit null clears — the way `setNavigation` merges them.
 */
function stripUndefined<T extends Record<string, unknown>>(obj: T | undefined): Partial<T> {
  if (obj === undefined) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as Partial<T>;
}

function withNavigationSnapshot<O extends CreateWebUiStateTreeOptions>(
  options: O,
  source: NavigationSource | undefined,
): O {
  if (source === undefined) return options;
  const pathname = source.read();
  const parsed = stripUndefined(source.parse?.(pathname) as Record<string, unknown> | undefined);
  return {
    ...options,
    initialNavigation: { ...options.initialNavigation, pathname, ...parsed },
  };
}

/**
 * First-sibling layout-effect bridge for navigationSource: React runs sibling layout effects in
 * tree order, so this commits before any descendant child's layout effect can open scopes or
 * trigger LRU eviction (even when the caller supplied an external store).
 */
function NavigationSourceBridge({
  store,
  source,
}: {
  store: WebUiStateTreeStore;
  source: NavigationSource;
}): null {
  useLayoutEffect(() => {
    const unsubscribe = source.subscribe(() => mirrorNavigation(store, source));
    try {
      mirrorNavigation(store, source);
    } catch (err) {
      unsubscribe();
      throw err;
    }
    return unsubscribe;
  }, [store, source]);
  return null;
}

export function WebUiStateTreeProvider(props: WebUiStateTreeProviderProps) {
  const { store: existing, navigationSource, children, ...options } = props;
  const lazy = useRef<WebUiStateTreeStore | null>(null);
  if (existing === undefined && lazy.current === null) {
    lazy.current = createWebUiStateTree(withNavigationSnapshot(options, navigationSource));
  }
  const store = existing ?? lazy.current!;

  // The provider-owned store is disposed when the provider goes away for good. StrictMode
  // replays mount → cleanup → mount on one instance: the replayed mount cancels the disposal
  // the cleanup scheduled, and only an unmount that stays unmounted disposes.
  const existingRef = useRef(existing);
  useLayoutEffect(() => {
    existingRef.current = existing;
  }, [existing]);
  const pendingDisposals = useRef(new Map<WebUiStateTreeStore, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const cancelDisposal = (target: WebUiStateTreeStore | null) => {
      if (target === null) return;
      const timer = pendingDisposals.current.get(target);
      if (timer !== undefined) {
        clearTimeout(timer);
        pendingDisposals.current.delete(target);
      }
    };
    if (existing !== undefined) {
      // Cancel any pending disposal targeting the actively supplied store across arbitrary
      // owned A -> supplied B -> owned C -> supplied A switches.
      cancelDisposal(existing);
      if (existing === lazy.current) {
        lazy.current = null;
      }
      return;
    }
    // StrictMode mount replay for the exact same owned store cancels its pending disposal.
    cancelDisposal(lazy.current);
    return () => {
      const owned = lazy.current;
      if (owned === null || existingRef.current === owned) {
        if (existingRef.current === owned) lazy.current = null;
        return;
      }
      if (existingRef.current !== undefined) {
        lazy.current = null;
      }
      cancelDisposal(owned);
      const timer = setTimeout(() => {
        if (pendingDisposals.current.get(owned) === timer) {
          pendingDisposals.current.delete(owned);
        }
        if (lazy.current === owned) lazy.current = null;
        owned.dispose();
      }, 0);
      pendingDisposals.current.set(owned, timer);
    };
  }, [existing]);

  return (
    <StateTreeContext.Provider value={store}>
      {navigationSource === undefined ? null : (
        <NavigationSourceBridge store={store} source={navigationSource} />
      )}
      {children}
    </StateTreeContext.Provider>
  );
}

/** The store itself — its reads are the hooks below; this is the handle for its writes. */
export function useStateTree(): WebUiStateTreeStore {
  const store = useContext(StateTreeContext);
  if (store === null) {
    throw new Error("useStateTree must be used within <WebUiStateTreeProvider>");
  }
  return store;
}

/** The store's raw subscription, stable across renders: React subscribes once per component. */
function useStoreSubscription(): (onStoreChange: () => void) => () => void {
  const store = useStateTree();
  return useCallback((onStoreChange: () => void) => store.subscribe(onStoreChange), [store]);
}

/**
 * Reads any value the tree holds, re-rendering the component only when that value changed
 * under `isEqual` (`Object.is` unless given). The selector must be pure over the tree; one
 * that rebuilds a record on every call passes `shallowEqual` so the reference it last
 * returned stands until the record really changed.
 *
 * The selection is cached against the immutable root snapshot, the selector and the equality
 * it was read with, and a value that is equal across snapshots — or across a selector whose
 * closure moved — keeps the reference it last handed out. So `useSyncExternalStore` never
 * sees a value that changed while the tree stood still, which is what would loop a selector
 * that rebuilds a record under the default equality. The subscription is the store's raw one:
 * React re-reads through the current selection on every store event, so a selector whose key
 * changed is re-read with no second baseline left in the store to drop an update.
 */
export function useStateTreeSelector<T>(
  select: (state: WebUiStateTree) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const store = useStateTree();
  const navOverride = useContext(NavigationOverrideContext);
  const cache = useRef<{
    snapshot: WebUiStateTree;
    navOverride: NavigationState | null;
    select: (state: WebUiStateTree) => T;
    isEqual: (a: T, b: T) => boolean;
    value: T;
  } | null>(null);

  const getSelection = useMemo(() => {
    const read = (snapshot: WebUiStateTree): T => {
      const cached = cache.current;
      if (
        cached !== null &&
        cached.snapshot === snapshot &&
        cached.navOverride === navOverride &&
        cached.select === select &&
        cached.isEqual === isEqual
      ) {
        return cached.value;
      }
      const effective =
        navOverride === null || snapshot.global.navigation === navOverride
          ? snapshot
          : {
              ...snapshot,
              global: { ...snapshot.global, navigation: navOverride },
            };
      const next = select(effective);
      if (cached !== null && isEqual(cached.value, next)) {
        cache.current = { snapshot, navOverride, select, isEqual, value: cached.value };
        return cached.value;
      }
      cache.current = { snapshot, navOverride, select, isEqual, value: next };
      return next;
    };
    return () => read(store.getState());
  }, [store, navOverride, select, isEqual]);

  const subscribe = useStoreSubscription();
  return useSyncExternalStore(subscribe, getSelection, getSelection);
}

const selectActor = (state: WebUiStateTree): ActorState => state.global.actor;
const selectHost = (state: WebUiStateTree): HostCapabilitiesState => state.global.host;
const selectTransport = (state: WebUiStateTree): TransportState => state.global.transport;
const selectNavigation = (state: WebUiStateTree): NavigationState => state.global.navigation;
const selectActiveScope = (state: WebUiStateTree): string | null =>
  state.global.navigation.activeScopeKey;
const selectNothing = (): undefined => undefined;

/** The signed-in identity (and only the identity) — `global.actor`. */
export function useActor(): ActorState {
  return useStateTreeSelector(selectActor);
}

/** What the host lets this session do — `global.host`. */
export function useHostCapabilities(): HostCapabilitiesState {
  return useStateTreeSelector(selectHost);
}

/** The one connection to the current entry server — `global.transport`. */
export function useTransport(): TransportState {
  return useStateTreeSelector(selectTransport);
}

/** Where the user is, mirrored from the URL — `global.navigation`. */
export function useNavigation(): NavigationState {
  return useStateTreeSelector(selectNavigation);
}

/** The scope the URL points at, or null on a page that opens no scope. */
export function useActiveScope(): string | null {
  return useStateTreeSelector(selectActiveScope);
}

/** The resource slot `(scopeKey, qid)` — undefined while the scope or the slot does not exist. */
export function useScopeResource(
  scopeKey: string | null,
  qid: string | null,
): ResourceEntry | undefined {
  const select = useMemo(
    () =>
      scopeKey === null || qid === null
        ? selectNothing
        : (state: WebUiStateTree) => state.scopes[scopeKey]?.resources.get(qid),
    [scopeKey, qid],
  );
  return useStateTreeSelector(select);
}

/**
 * A plugin slice's state on a scope — built with the slice's registered factory the first
 * render after both the scope and the factory exist (in a layout effect, so the slice is
 * there before the paint), and undefined while the scope is null or not yet open. The state
 * persists per scope: a switch away keeps it warm, an eviction disposes it. The layout effect
 * is keyed on the store's registry epoch, so a scope or a factory that appeared after this
 * component mounted still opens its slice; construction stays strictly out of render.
 */
export function useScopeSlice<S = unknown>(
  pluginId: string,
  scopeKey: string | null,
): S | undefined {
  const store = useStateTree();
  const subscribe = useStoreSubscription();
  const registryEpoch = useSyncExternalStore(
    subscribe,
    () => store.getRegistryEpoch(),
    () => store.getRegistryEpoch(),
  );
  useLayoutEffect(() => {
    if (scopeKey !== null) store.getScopeSlice(scopeKey, pluginId);
  }, [store, pluginId, scopeKey, registryEpoch]);
  const select = useMemo(
    () =>
      scopeKey === null
        ? selectNothing
        : (state: WebUiStateTree) => state.scopes[scopeKey]?.slices[pluginId] as S | undefined,
    [scopeKey, pluginId],
  );
  return useStateTreeSelector(select);
}

/** One unsent view draft by qid — undefined until the first write made it. */
export function useViewDraft(qid: string | null): DraftState | undefined {
  const select = useMemo(
    () => (qid === null ? selectNothing : (state: WebUiStateTree) => state.view.drafts[qid]),
    [qid],
  );
  return useStateTreeSelector(select);
}

/** Re-exported for a selector that reads a small record out of the tree. */
export { shallowEqual };

/**
 * React bindings for the Web UI state tree: the provider that owns the store, and the hooks
 * that read it.
 *
 * The provider is mounted once, at the app's root; every hook below it subscribes with
 * `subscribeSelector`, so a component re-renders when the value it reads changed and not when
 * some other region of the tree did. A hook's selector runs against the committed tree on
 * every check and keeps the reference it last returned when the value is equal under its
 * equality — the same contract `useSyncExternalStore` requires, which is why a selector that
 * rebuilds a record should pass `shallowEqual` rather than leave it to `Object.is`.
 *
 * The navigation is mirrored in from the URL and never the other way: the provider mirrors
 * what a `navigationSource` reports, and the host app may instead mount its own mirror from
 * its router (packages/web does — see its `state/web-ui-tree.tsx`). No hook here navigates.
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
   * provider creates one from the options below and keeps it for the provider's lifetime.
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
   * The URL the navigation mirrors, when the host does not mount its own mirror. Reported
   * once on mount and again on every move the source's subscription reports — one direction,
   * URL into the tree, never a navigation back out.
   */
  navigationSource?: NavigationSource;
}

export function WebUiStateTreeProvider(props: WebUiStateTreeProviderProps) {
  const { store: existing, navigationSource, children, ...options } = props;
  const lazy = useRef<WebUiStateTreeStore | null>(null);
  const store =
    existing ?? (lazy.current ??= createWebUiStateTree(options as CreateWebUiStateTreeOptions));

  useEffect(() => {
    if (navigationSource === undefined) return;
    const sync = (): void => {
      const pathname = navigationSource.read();
      const parsed = navigationSource.parse?.(pathname);
      store.setNavigation({ pathname, ...parsed });
    };
    sync();
    return navigationSource.subscribe(sync);
  }, [store, navigationSource]);

  return <StateTreeContext.Provider value={store}>{children}</StateTreeContext.Provider>;
}

/** The store itself — its reads are the hooks below; this is the handle for its writes. */
export function useStateTree(): WebUiStateTreeStore {
  const store = useContext(StateTreeContext);
  if (store === null) {
    throw new Error("useStateTree must be used within <WebUiStateTreeProvider>");
  }
  return store;
}

/**
 * Reads any value the tree holds, re-rendering the component only when that value changed
 * under `isEqual` (`Object.is` unless given). The selector must be pure over the tree; one
 * that rebuilds a record on every call passes `shallowEqual` so the reference it last
 * returned stands until the record really changed.
 */
export function useStateTreeSelector<T>(
  select: (state: WebUiStateTree) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const store = useStateTree();
  const latest = useRef({ select, isEqual });
  latest.current = { select, isEqual };
  const lastRef = useRef<{ value: T } | null>(null);

  const getSnapshot = useCallback((): T => {
    const value = latest.current.select(store.getState());
    const last = lastRef.current;
    if (last !== null && latest.current.isEqual(last.value, value)) return last.value;
    lastRef.current = { value };
    return value;
  }, [store]);

  // The subscription stays for the store's lifetime and reads the current selector and
  // equality through the ref, so a selector whose closure changed (a different qid, say)
  // keeps firing on the values it now reads.
  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      store.subscribeSelector(
        (state) => latest.current.select(state),
        onStoreChange,
        (a, b) => latest.current.isEqual(a, b),
      ),
    [store],
  );

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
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
 * render after the scope exists (in a layout effect, so the slice is there before the paint),
 * and undefined while the scope is null or not yet open. The state persists per scope: a
 * switch away keeps it warm, an eviction disposes it.
 */
export function useScopeSlice<S = unknown>(
  pluginId: string,
  scopeKey: string | null,
): S | undefined {
  const store = useStateTree();
  useLayoutEffect(() => {
    if (scopeKey !== null) store.getScopeSlice(scopeKey, pluginId);
  }, [store, pluginId, scopeKey]);
  return useStateTreeSelector(
    scopeKey === null
      ? selectNothing
      : (state: WebUiStateTree) => state.scopes[scopeKey]?.slices[pluginId] as S | undefined,
  );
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

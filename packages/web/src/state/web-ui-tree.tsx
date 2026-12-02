/**
 * The Web App's bridge onto the L1 Web UI state tree (`@prismshadow/penguin-web-plugin/state-tree`):
 * the tree mounts at the app's root, and what already exists is mirrored into it — write-only.
 *
 * Two mirrors, both one-directional. `WebUiIdentityBridge` writes the auth context's identity
 * and host capabilities into `global.actor` and `global.host`; `WebUiNavigationMirror`, mounted
 * inside the router, writes the URL into `global.navigation` — the URL is the one writer of the
 * navigation, so a scope hydrating or a resource arriving can never navigate the user. Nothing
 * here reads the tree back: AuthContext, ProjectContext and MachinesContext keep working exactly
 * as they did, and PR-W2 migrates their consumers onto the tree.
 *
 * The URL's fields beyond the pathname come from `navigationFromPathname`, a pure mapping kept
 * provisional on purpose: it names the page family and the instance the URL opened, and PR-W2
 * owns the real scope grammar once the tree carries the Project and Machines state.
 */
import {
  Children,
  cloneElement,
  isValidElement,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactElement,
  type ReactNode,
} from "react";
import { useLocation } from "react-router";
import {
  useStateTree,
  WebUiNavigationOverrideProvider,
  type ActorState,
  type HostCapabilitiesState,
  type NavigationState,
} from "@prismshadow/penguin-web-plugin/state-tree";
import { useAuth } from "./auth";

/** The signed-in user as the auth context holds it (`undefined` while reading /api/me). */
type AuthUser = ReturnType<typeof useAuth>["user"];

/**
 * The tree's actor from what the auth context holds: the identity record as-is, the flags
 * derived from it, and the permission words the app knows today ("admin" for the built-in
 * admin). PR-W2 widens this as identity moves onto the tree.
 */
export function actorFromAuth(user: AuthUser): ActorState {
  return {
    user: user ?? null,
    authenticated: user != null,
    loading: user === undefined,
    permissions: user?.isAdmin ? ["admin"] : [],
  };
}

/**
 * The tree's host capabilities from what the auth context holds: the server's deployment flags
 * it read with /api/me. `features` and `plugins` stay empty until their registries have a
 * source at this layer (the feature resolver and the running modules) — an honest empty beats a
 * half-read list.
 */
export function hostFromAuth(auth: {
  desktopMode: boolean;
  uploadLimits: unknown;
  companyMode: boolean;
  previewIsolated: boolean;
}): HostCapabilitiesState {
  return {
    desktopMode: auth.desktopMode,
    uploadLimits: auth.uploadLimits,
    companyMode: auth.companyMode,
    previewIsolated: auth.previewIsolated,
    features: [],
    plugins: [],
  };
}

/**
 * The navigation fields a URL pathname names, provisionally: the first segment is the page
 * family (`chat`, `machines`, `org`, `settings`, …); with an instance segment the scope is the
 * family and that instance (`chat/abc` — the session the URL opened), and a third segment names
 * a resource inside it. Only the fields a pathname decides are returned; the mirror keeps the
 * rest.
 */
export function navigationFromPathname(pathname: string): NavigationState {
  const segments = pathname
    .split("/")
    .filter((segment) => segment !== "")
    .map(decodeSegment);
  const family = segments[0] ?? null;
  const instance = segments[1] ?? null;
  return {
    pathname,
    activeView: family,
    activeScopeKey: family !== null && instance !== null ? `${family}/${instance}` : null,
    activeResourceQid: family !== null && instance !== null ? (segments[2] ?? null) : null,
  };
}

/** A segment as the router wrote it; one that is not valid percent-encoding stays as it is. */
function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Mirrors the auth context's identity and the host's capabilities into the tree. Renders nothing. */
export function WebUiIdentityBridge(): null {
  const store = useStateTree();
  const auth = useAuth();
  const actor = useMemo(() => actorFromAuth(auth.user), [auth.user]);
  const host = useMemo(
    () => hostFromAuth(auth),
    [auth.desktopMode, auth.uploadLimits, auth.companyMode, auth.previewIsolated],
  );
  useEffect(() => {
    store.setActor(actor);
    store.setHostCapabilities(host);
  }, [store, actor, host]);
  return null;
}

/**
 * Mirrors the router's URL into the tree's navigation — the one writer of that node, mounted
 * inside the router so every route's address (a memory router's included) lands in the tree.
 * The write runs in the commit phase, from a layout effect: React state is never updated during
 * a render, and — the mirror being the first sibling ahead of the route children — its layout
 * effect runs before any route's, the layout effects that open slices and can evict included,
 * on the first mount as on every navigation. A write that would change nothing is a no-op in
 * the store, so a replayed render writes nothing. Renders nothing.
 */
export function WebUiNavigationMirror(): null {
  const store = useStateTree();
  const location = useLocation();
  const navigation = useMemo(() => navigationFromPathname(location.pathname), [location.pathname]);
  useLayoutEffect(() => {
    store.setNavigation(navigation);
  }, [store, navigation]);
  return null;
}

/** Minimal contract of a React Router data router (`createBrowserRouter` / `createMemoryRouter`). */
export interface NavigationRouter {
  readonly state: { readonly location: { readonly pathname: string } };
  readonly window?: Window;
  subscribe(
    listener: (
      state: { readonly location: { readonly pathname: string } },
      opts?: { readonly viewTransitionOpts?: unknown },
    ) => void,
  ): () => void;
}

/**
 * Mirrors a React Router data router into `global.navigation` via `router.subscribe`:
 * - On initial mount (mounted as first sibling ahead of `<RouterProvider>`), its layout effect
 *   subscribes and syncs the initial pathname before route layout effects run.
 * - On every subsequent navigation (including transitions into `errorElement` / `RouteCrash`),
 *   `router.subscribe` runs synchronously BEFORE React renders the next route, so `useActiveScope()`
 *   and other navigation hooks already reflect the new route during render and layout effects.
 */
type RouterListener = (
  state: { readonly location: { readonly pathname: string } },
  opts?: { readonly viewTransitionOpts?: unknown },
) => void;

type StartViewTransitionHook = (
  realStartVt: Document["startViewTransition"],
  cbOrOpts?: ViewTransitionUpdateCallback | StartViewTransitionOptions,
) => ViewTransition;

interface BridgeHooks {
  onSubscribe: (rrListener: RouterListener) => () => void;
  onStartViewTransition: StartViewTransitionHook;
}

/**
 * Proxies `router.subscribe` and `router.window.document.startViewTransition` on a thin router
 * handle passed exclusively to `<RouterProvider>`:
 * - Global `document.startViewTransition` is never mutated, so unrelated page transitions cannot
 *   intercept router navigation state.
 * - There is only ONE `router.subscribe` registration (React Router's own), eliminating competing
 *   subscriber races during initial mount and reentrant navigations.
 */
function createBridgedRouter(
  router: NavigationRouter,
  hooksRef: MutableRefObject<BridgeHooks | null>,
): NavigationRouter {
  const realWindow = router.window;
  let windowProxy: Window | undefined;
  if (realWindow != null) {
    const docProxy = new Proxy(
      {},
      {
        get(_target, prop) {
          const realDoc = realWindow.document;
          if (prop === "startViewTransition") {
            const realStartVt = realDoc.startViewTransition;
            if (typeof realStartVt !== "function") return realStartVt;
            const boundStartVt = realStartVt.bind(realDoc);
            return (cbOrOpts?: ViewTransitionUpdateCallback | StartViewTransitionOptions) => {
              const hooks = hooksRef.current;
              return hooks !== null
                ? hooks.onStartViewTransition(boundStartVt, cbOrOpts)
                : boundStartVt(cbOrOpts);
            };
          }
          const value = Reflect.get(realDoc, prop, realDoc);
          return typeof value === "function" ? value.bind(realDoc) : value;
        },
        set(_target, prop, value) {
          return Reflect.set(realWindow.document, prop, value, realWindow.document);
        },
        has(_target, prop) {
          return prop in realWindow.document;
        },
      },
    ) as Document;
    windowProxy = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "document") return docProxy;
          const value = Reflect.get(realWindow, prop, realWindow);
          return typeof value === "function" ? value.bind(realWindow) : value;
        },
        set(_target, prop, value) {
          return Reflect.set(realWindow, prop, value, realWindow);
        },
        has(_target, prop) {
          return prop in realWindow;
        },
      },
    ) as Window;
  }
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "window" && windowProxy !== undefined) return windowProxy;
        if (prop === "subscribe") {
          return (listener: RouterListener) => {
            const hooks = hooksRef.current;
            return hooks !== null ? hooks.onSubscribe(listener) : router.subscribe(listener);
          };
        }
        const value = Reflect.get(router, prop, router);
        return typeof value === "function" ? value.bind(router) : value;
      },
      set(_target, prop, value) {
        return Reflect.set(router, prop, value, router);
      },
      has(_target, prop) {
        return prop in router;
      },
    },
  ) as NavigationRouter;
}

function injectBridgedRouter(
  node: ReactNode,
  rawRouter: NavigationRouter,
  bridgedRouter: NavigationRouter,
): ReactNode {
  return Children.map(node, (child) => {
    if (!isValidElement(child)) return child;
    const props = child.props as { router?: unknown; children?: ReactNode };
    if (props.router === rawRouter) {
      return cloneElement(child as ReactElement<{ router: NavigationRouter }>, {
        router: bridgedRouter,
      });
    }
    if (props.children !== undefined) {
      const nextChildren = injectBridgedRouter(props.children, rawRouter, bridgedRouter);
      if (nextChildren !== props.children) {
        return cloneElement(
          child as ReactElement<{ children?: ReactNode }>,
          undefined,
          nextChildren,
        );
      }
    }
    return child;
  });
}

/**
 * Mirrors the committed router navigation into the external store in commit phase, mounted as
 * the first sibling ahead of `<RouterProvider>` so route children's layout effects observe the
 * updated store (including active-scope LRU protection), while never running early during
 * `React.startTransition` or deferred view transitions and always copying the committed route
 * (never a pending VT destination) when `store` is replaced.
 */
function RouterCommittedMirror({ navigation }: { navigation: NavigationState }): null {
  const store = useStateTree();
  useLayoutEffect(() => {
    try {
      store.setNavigation(navigation);
    } catch (err) {
      queueMicrotask(() => {
        throw err;
      });
    }
  }, [store, navigation]);
  return null;
}

export function WebUiRouterNavigationBridge({
  router,
  children,
}: {
  router: NavigationRouter;
  children?: ReactNode;
}) {
  const [committedNav, setCommittedNav] = useState<NavigationState>(() =>
    navigationFromPathname(router.state.location.pathname),
  );
  const lastRouterRef = useRef(router);
  const committedPathnameRef = useRef(committedNav.pathname);
  if (lastRouterRef.current !== router) {
    lastRouterRef.current = router;
    const nextNav = navigationFromPathname(router.state.location.pathname);
    committedPathnameRef.current = nextNav.pathname;
    setCommittedNav(nextNav);
  }
  const hooksRef = useRef<BridgeHooks | null>(null);
  const vtStateRef = useRef({
    disposed: false,
    hasSubscribedOnce: false,
    activeVtToken: 0,
    pendingVtToken: 0,
    pendingVtPathname: null as string | null,
  });

  // Update the synchronous hook handlers for this router instance.
  hooksRef.current = {
    onSubscribe(rrListener) {
      const vt = vtStateRef.current;
      vt.disposed = false;
      const unsubscribe = router.subscribe((state, opts) => {
        const hasRouterVt =
          opts?.viewTransitionOpts != null &&
          router.window?.document != null &&
          typeof router.window.document.startViewTransition === "function";
        if (hasRouterVt) {
          vt.activeVtToken += 1;
          vt.pendingVtToken = vt.activeVtToken;
          vt.pendingVtPathname = state.location.pathname;
          rrListener(state, opts);
          return;
        }
        vt.pendingVtPathname = null;
        vt.activeVtToken += 1;
        const nextPathname = state.location.pathname;
        committedPathnameRef.current = nextPathname;
        // Shares the exact React priority (urgent or startTransition) with rrListener's setState!
        setCommittedNav(navigationFromPathname(nextPathname));
        rrListener(state, opts);
      });
      // Catch up ONLY on the first RouterProvider subscribe if a pre-registered store listener
      // navigated synchronously during initial RouterCommittedMirror sync (never on re-subscribes
      // while a deferred view transition is pending!).
      const isInitialSub = !vt.hasSubscribedOnce;
      vt.hasSubscribedOnce = true;
      if (isInitialSub && router.state.location.pathname !== committedPathnameRef.current) {
        const catchupPathname = router.state.location.pathname;
        committedPathnameRef.current = catchupPathname;
        setCommittedNav(navigationFromPathname(catchupPathname));
        (
          rrListener as (
            state: { readonly location: { readonly pathname: string } },
            opts: { readonly deletedFetchers: readonly string[]; readonly flushSync: boolean },
          ) => void
        )(router.state, { deletedFetchers: [], flushSync: false });
      }
      return () => {
        unsubscribe();
      };
    },
    onStartViewTransition(boundStartVt, cbOrOpts) {
      const vt = vtStateRef.current;
      const capturedPathname = vt.pendingVtPathname;
      const capturedToken = vt.pendingVtToken;
      vt.pendingVtPathname = null;
      const commitVtNav = () => {
        if (vt.disposed || capturedPathname === null || capturedToken !== vt.activeVtToken) {
          return false;
        }
        committedPathnameRef.current = capturedPathname;
        setCommittedNav(navigationFromPathname(capturedPathname));
        return true;
      };
      const wrapUpdate =
        (updateFn: ViewTransitionUpdateCallback): ViewTransitionUpdateCallback =>
        () => {
          if (!commitVtNav()) return;
          return updateFn();
        };
      if (typeof cbOrOpts === "function") {
        return boundStartVt(wrapUpdate(cbOrOpts));
      }
      if (cbOrOpts !== undefined && typeof cbOrOpts.update === "function") {
        return boundStartVt({
          ...cbOrOpts,
          update: wrapUpdate(cbOrOpts.update),
        });
      }
      commitVtNav();
      return boundStartVt(cbOrOpts);
    },
  };

  useLayoutEffect(() => {
    const vt = vtStateRef.current;
    vt.disposed = false;
    return () => {
      vt.hasSubscribedOnce = false;
      vt.disposed = true;
      vt.activeVtToken += 1;
      vt.pendingVtPathname = null;
    };
  }, [router]);

  const bridgedRouter = useMemo(() => createBridgedRouter(router, hooksRef), [router]);
  const bridgedChildren = useMemo(
    () => injectBridgedRouter(children, router, bridgedRouter),
    [children, router, bridgedRouter],
  );
  return (
    <WebUiNavigationOverrideProvider navigation={committedNav}>
      <RouterCommittedMirror navigation={committedNav} />
      {bridgedChildren}
    </WebUiNavigationOverrideProvider>
  );
}

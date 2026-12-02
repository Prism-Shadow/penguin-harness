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
  type MutableRefObject,
  type ReactElement,
  type ReactNode,
} from "react";
import { useLocation } from "react-router";
import {
  useStateTree,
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
/**
 * Report subscriber exceptions asynchronously so a throwing store listener neither aborts
 * React Router's subscriber fan-out, rejects native ViewTransition.finished, nor breaks mount
 * cleanup registration.
 */
function syncStoreSafely(store: ReturnType<typeof useStateTree>, pathname: string): void {
  try {
    store.setNavigation(navigationFromPathname(pathname));
  } catch (err) {
    queueMicrotask(() => {
      throw err;
    });
  }
}

type StartViewTransitionHook = (
  realStartVt: Document["startViewTransition"],
  cbOrOpts?: ViewTransitionUpdateCallback | StartViewTransitionOptions,
) => ViewTransition;

/**
 * Wraps only `router.window.document.startViewTransition` on a thin router proxy handed to
 * `<RouterProvider>` so global `document.startViewTransition` is never mutated and unrelated
 * view transitions elsewhere in the page can never intercept router navigation state.
 */
function createBridgedRouter(
  router: NavigationRouter,
  vtHookRef: MutableRefObject<StartViewTransitionHook | null>,
): NavigationRouter {
  const realWindow = router.window;
  if (realWindow == null) return router;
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
            const hook = vtHookRef.current;
            return hook !== null ? hook(boundStartVt, cbOrOpts) : boundStartVt(cbOrOpts);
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
  const windowProxy = new Proxy(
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
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "window") return windowProxy;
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
  if (rawRouter === bridgedRouter) return node;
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
 * Mounted as the FIRST sibling ahead of `<RouterProvider>` so:
 * 1. Its layout effect syncs the initial pathname before route children layout effects run.
 * 2. Its `router.subscribe` listener registers BEFORE `<RouterProvider>`'s listener, so both
 *    non-VT navigations and synchronous `flushSync: true` view transitions record their token
 *    before React Router renders or invokes `startViewTransition`.
 * 3. Transition lifetime is keyed strictly on `router`, not `store`, so swapping the supplied
 *    store while a view transition is in flight never drops a valid pending route commit.
 */
function RouterBridgeEffect({
  router,
  vtHookRef,
}: {
  router: NavigationRouter;
  vtHookRef: MutableRefObject<StartViewTransitionHook | null>;
}): null {
  const store = useStateTree();
  const storeRef = useRef(store);
  useLayoutEffect(() => {
    storeRef.current = store;
    syncStoreSafely(store, router.state.location.pathname);
  }, [store, router]);

  useLayoutEffect(() => {
    let disposed = false;
    let pendingVtPathname: string | null = null;
    let pendingVtToken = 0;
    let activeVtToken = 0;

    vtHookRef.current = (boundStartVt, cbOrOpts) => {
      // Snapshot the pathname and sequence token issued by router.subscribe for THIS router view
      // transition. If a later navigation, re-entrant subscriber navigation, or unmount supersedes
      // it before updateFn runs, skip both the store write and React Router's stale state update.
      const capturedPathname = pendingVtPathname;
      const capturedToken = pendingVtToken;
      pendingVtPathname = null;
      const wrapUpdate =
        (updateFn: ViewTransitionUpdateCallback): ViewTransitionUpdateCallback =>
        () => {
          if (disposed || capturedPathname === null || capturedToken !== activeVtToken) {
            return;
          }
          syncStoreSafely(storeRef.current, capturedPathname);
          // Re-check after notifying store listeners: a subscriber may have triggered a synchronous
          // navigation that invalidated this transition before updateFn runs.
          if (disposed || capturedToken !== activeVtToken) {
            return;
          }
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
      if (!disposed && capturedPathname !== null && capturedToken === activeVtToken) {
        syncStoreSafely(storeRef.current, capturedPathname);
      }
      return boundStartVt(cbOrOpts);
    };

    const unsubscribe = router.subscribe((state, opts) => {
      const hasRouterVt =
        opts?.viewTransitionOpts != null &&
        router.window?.document != null &&
        typeof router.window.document.startViewTransition === "function";
      if (hasRouterVt) {
        activeVtToken += 1;
        pendingVtToken = activeVtToken;
        pendingVtPathname = state.location.pathname;
        return;
      }
      pendingVtPathname = null;
      activeVtToken += 1;
      syncStoreSafely(storeRef.current, state.location.pathname);
    });
    return () => {
      disposed = true;
      activeVtToken += 1;
      pendingVtPathname = null;
      vtHookRef.current = null;
      unsubscribe();
    };
  }, [router, vtHookRef]);
  return null;
}

export function WebUiRouterNavigationBridge({
  router,
  children,
}: {
  router: NavigationRouter;
  children?: ReactNode;
}) {
  const vtHookRef = useRef<StartViewTransitionHook | null>(null);
  const bridgedRouter = useMemo(() => createBridgedRouter(router, vtHookRef), [router]);
  const bridgedChildren = useMemo(
    () => injectBridgedRouter(children, router, bridgedRouter),
    [children, router, bridgedRouter],
  );
  return (
    <>
      <RouterBridgeEffect router={router} vtHookRef={vtHookRef} />
      {bridgedChildren}
    </>
  );
}

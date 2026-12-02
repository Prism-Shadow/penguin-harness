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
import { useEffect, useLayoutEffect, useMemo } from "react";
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
function RouterInitialSync({ router }: { router: NavigationRouter }): null {
  const store = useStateTree();
  useLayoutEffect(() => {
    store.setNavigation(navigationFromPathname(router.state.location.pathname));
  }, [store, router]);
  return null;
}

function RouterTransitionSub({ router }: { router: NavigationRouter }): null {
  const store = useStateTree();
  useLayoutEffect(() => {
    let disposed = false;
    let pendingVtPathname: string | null = null;
    let activeVtToken = 0;
    const doc = router.window?.document ?? (typeof document !== "undefined" ? document : undefined);
    const origStartVt = doc?.startViewTransition;
    if (doc !== undefined && typeof origStartVt === "function") {
      const boundStartVt = origStartVt.bind(doc);
      doc.startViewTransition = ((
        cbOrOpts?: ViewTransitionUpdateCallback | StartViewTransitionOptions,
      ) => {
        // Snapshot the pathname and sequence token for THIS specific view transition so an
        // overlapping/interrupted transition cannot hijack an earlier callback, an unrelated
        // non-router startViewTransition leaves pending router state untouched, and unmount
        // invalidates all deferred callbacks already handed to the browser.
        const capturedPathname = pendingVtPathname;
        pendingVtPathname = null;
        const token = capturedPathname !== null ? ++activeVtToken : -1;
        const wrapUpdate =
          <T,>(updateFn: () => T): (() => T) =>
          () => {
            if (disposed || capturedPathname === null || token !== activeVtToken) {
              return updateFn();
            }
            let syncError: unknown;
            let hasSyncError = false;
            try {
              store.setNavigation(navigationFromPathname(capturedPathname));
            } catch (err) {
              syncError = err;
              hasSyncError = true;
            }
            const result = updateFn();
            if (hasSyncError) throw syncError;
            return result;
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
        if (!disposed && capturedPathname !== null && token === activeVtToken) {
          let syncError: unknown;
          let hasSyncError = false;
          try {
            store.setNavigation(navigationFromPathname(capturedPathname));
          } catch (err) {
            syncError = err;
            hasSyncError = true;
          }
          const result = boundStartVt(cbOrOpts);
          if (hasSyncError) throw syncError;
          return result;
        }
        return boundStartVt(cbOrOpts);
      }) as Document["startViewTransition"];
    }
    const unsubscribe = router.subscribe((state, opts) => {
      if (
        opts?.viewTransitionOpts != null &&
        doc !== undefined &&
        typeof origStartVt === "function"
      ) {
        // React Router defers applying the new route until startViewTransition's callback runs;
        // hold the navigation update until that exact callback so outgoing routes never tear.
        pendingVtPathname = state.location.pathname;
        return;
      }
      pendingVtPathname = null;
      activeVtToken += 1;
      store.setNavigation(navigationFromPathname(state.location.pathname));
    });
    store.setNavigation(navigationFromPathname(router.state.location.pathname));
    return () => {
      disposed = true;
      activeVtToken += 1;
      pendingVtPathname = null;
      unsubscribe();
      if (doc !== undefined && origStartVt !== undefined) {
        doc.startViewTransition = origStartVt;
      }
    };
  }, [store, router]);
  return null;
}

export function WebUiRouterNavigationBridge({
  router,
  children,
}: {
  router: NavigationRouter;
  children?: React.ReactNode;
}) {
  return (
    <>
      <RouterInitialSync router={router} />
      {children}
      <RouterTransitionSub router={router} />
    </>
  );
}

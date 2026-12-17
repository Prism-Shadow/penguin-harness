import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Outlet, useLocation, type Location } from "react-router";
import {
  ErrorBoundary,
  RescuePanel,
  S,
  PageSlot,
  useRunningAppRecords,
  usePageReloads,
  usePageWorkspace,
} from "@prismshadow/penguin-web/internal";
import { WorkbenchExitBall } from "@prismshadow/penguin-library-workbench/web";
import { ScopedChat } from "./scoped-chat";
import { useAppDockDrop } from "./app-dock-drop";
import { WorkbenchDirectory } from "./workbench-directory";
import { fadeIn, leaveInPlace, usePresence, useSwapFade } from "../motion";

/** A hidden page keeps its own history entry. DraftView uses that entry's key to
 * distinguish an explicit New chat from resuming the already-open draft. */
function PageRoute({
  path,
  active,
  location,
  renderRoute,
}: {
  path: string;
  active: boolean;
  location: Location;
  renderRoute: (location: string | Location) => ReactNode;
}) {
  const entry = useRef<Location | null>(null);
  if (active) {
    const resumeDraft = location.pathname === "/chat/new" && location.state?.workspaceRequest;
    if (!resumeDraft || !entry.current) {
      const address = new URL(path, window.location.origin);
      entry.current = {
        ...location,
        pathname: address.pathname,
        search: address.search,
        hash: address.hash,
      };
    }
  }
  return renderRoute(entry.current ?? path);
}

/** The id of the page area's <main>: where the shell's skip link moves focus. */
export const PAGE_MAIN_ID = "page-main";

let mountedPageViewports = 0;

export function PageArea({
  renderRoute,
  layers,
}: {
  renderRoute: (location: string | Location) => ReactNode;
  layers: ReactNode;
}) {
  useLayoutEffect(() => {
    mountedPageViewports += 1;
    document.documentElement.setAttribute("data-has-page-viewport", "");
    return () => {
      mountedPageViewports = Math.max(0, mountedPageViewports - 1);
      if (mountedPageViewports === 0) {
        document.documentElement.removeAttribute("data-has-page-viewport");
      }
    };
  }, []);
  const workspace = usePageWorkspace()!;
  const location = useLocation();
  const apps = useRunningAppRecords();
  const appDrop = useAppDockDrop();
  const reloads = usePageReloads();
  const { current, layout } = workspace;
  // A pointer landing inside a live frame transfers focus to its browsing context, so
  // its pointer event never reaches the wrapper in this document.
  const blurCtxRef = useRef({ workspace, layout });
  blurCtxRef.current = { workspace, layout };
  useEffect(() => {
    const onBlur = () => {
      window.setTimeout(() => {
        const target = document.activeElement;
        if (!(target instanceof HTMLIFrameElement)) return;
        const id = target.closest<HTMLElement>("[data-pane][data-workspace-page]")?.dataset
          .workspacePage;
        const { workspace: ws, layout: lo } = blurCtxRef.current;
        const page = lo.pages.find((item) => item.id === id);
        if (page && page.id !== lo.focus) ws.focus(page);
      }, 0);
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, []);
  const here = location.pathname + location.search + location.hash;
  // A page that is not a workspace page renders through the Outlet: a change of route fades the
  // new page in on its box (DESIGN.md §Motion, ML5), unless a view transition is already playing.
  const routeBox = useRef<HTMLDivElement>(null);
  const routeBoxRef = useCallback((el: HTMLDivElement | null) => {
    routeBox.current = el;
    if (el === null) return;
    return () => {
      routeBox.current = null;
      leaveInPlace(el);
    };
  }, []);
  useSwapFade(routeBox, current ? null : location.pathname);
  // Between such a page and a workspace page (a conversation, an app) the whole area fades, once:
  // a slot that fades itself in as it is shown (PageSlot) gives its fade to the area's, so the
  // page arriving is not faded twice and the page leaving goes under the same fade.
  const mainRef = useRef<HTMLElement>(null);
  const routeShown = useRef(current === null);
  useLayoutEffect(() => {
    const route = current === null;
    if (route === routeShown.current) return;
    routeShown.current = route;
    // Towards a workspace page the route's page fades out where it stood (the route box's ref
    // cleanup) while the slot fades itself in: a cross-fade, so the area is not faded as well.
    if (!route) return;
    const el = mainRef.current;
    if (el === null || typeof el.getAnimations !== "function") return;
    for (const slot of el.querySelectorAll(":scope > [data-workspace-page]")) {
      for (const a of slot.getAnimations()) {
        const frames = a.effect instanceof KeyframeEffect ? a.effect.getKeyframes() : [];
        if (frames.some((frame) => "opacity" in frame)) a.cancel();
      }
    }
    fadeIn(el);
  });
  // The full-page exit fades in with the full page and out when it ends; it keeps its last way
  // out while it leaves.
  const ballBox = useRef<HTMLDivElement>(null);
  const exitFullScreen = workspace.exitFullScreen;
  const lastExit = useRef(exitFullScreen);
  if (exitFullScreen) lastExit.current = exitFullScreen;
  const ballShown = usePresence(ballBox, !!exitFullScreen);
  const pages = layout.pages.filter(
    (page) =>
      page.kind !== "window" ||
      (current?.id === page.id && !apps.some((app) => "app:" + app.key === page.id)),
  );
  return (
    <main
      ref={mainRef}
      id={PAGE_MAIN_ID}
      // The shell's skip link lands here; a container that holds focus, not a stop in the Tab order.
      tabIndex={-1}
      data-page-viewport
      {...appDrop.events}
      className={`relative min-h-0 min-w-0 flex-1 overflow-hidden outline-none ${appDrop.draggingId ? "[&_iframe]:pointer-events-none" : ""}`}
    >
      {!current && (
        <div ref={routeBoxRef} data-page-route="" className="h-full">
          <ErrorBoundary
            key={location.pathname}
            fallback={(error) => <RescuePanel error={error} />}
          >
            <Outlet />
          </ErrorBoundary>
        </div>
      )}
      {pages.map((page) => (
        <PageSlot
          key={JSON.stringify([
            page.kind === "system" ? workspace.accountScope : workspace.scope,
            page.id,
          ])}
          id={page.id}
        >
          {/* Keyed on its reloads: a reload mounts the page afresh in the slot it keeps. */}
          <ErrorBoundary
            key={reloads.get(page.id) ?? 0}
            fallback={(error) => <RescuePanel error={error} />}
          >
            {page.kind === "workbenches" ? (
              <WorkbenchDirectory path={page.path} />
            ) : (
              <ScopedChat page={page}>
                <PageRoute
                  path={page.path}
                  active={page.path === here || page.id === current?.id}
                  location={location}
                  renderRoute={renderRoute}
                />
              </ScopedChat>
            )}
          </ErrorBoundary>
        </PageSlot>
      ))}
      {layers}
      {appDrop.indicator}
      {ballShown && lastExit.current && (
        <div
          ref={ballBox}
          inert={!exitFullScreen}
          // Leaving, the ball fades where it stands: the page resizing under it does not slide it.
          className={`pointer-events-none absolute inset-0 ${exitFullScreen ? "" : "[&_*]:transition-none!"}`}
        >
          <WorkbenchExitBall label={S.workbenches.exitFullPageButton} onExit={lastExit.current} />
        </div>
      )}
    </main>
  );
}

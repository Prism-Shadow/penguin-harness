import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Outlet, useLocation, type Location } from "react-router";
import {
  ErrorBoundary,
  RescuePanel,
  S,
  PageSlot,
  leaveInPlace,
  pageSessionId,
  useRunningAppRecords,
  usePageReloads,
  usePageWorkspace,
} from "@prismshadow/penguin-web/internal";
import { WorkbenchExitBall } from "@prismshadow/penguin-library-workbench/web";
import {
  evictParkedControllersForSession,
  registerAppViewport,
} from "@prismshadow/penguin-library-session/web/chat/use-session-stream";
import { ScopedChat } from "./scoped-chat";
import { useAppDockDrop } from "./app-dock-drop";
import { WorkbenchDirectory } from "./workbench-directory";
import { fadeIn, fadeThroughDelay, timing, usePresence } from "../motion";
import { MAX_MOUNTED_SESSIONS, selectMountedPages } from "./session-mount-cap";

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
  // Release all parked session streams when the app viewport unmounts (parent useEffect cleanup
  // runs before child useSessionStream cleanups, preventing the active session from re-parking).
  useEffect(() => registerAppViewport(), []);
  const workspace = usePageWorkspace()!;
  const location = useLocation();
  const apps = useRunningAppRecords();
  const appDrop = useAppDockDrop();
  const reloads = usePageReloads();
  const { current, layout } = workspace;
  // Release any session's parked stream when its page leaves the open workspace layout (e.g.
  // page closed or project/account switched).
  const openSessionIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const next = new Set<string>();
    for (const page of layout.pages) {
      if (page.kind === "session") {
        const sid = pageSessionId(page);
        if (sid) next.add(sid);
      }
    }
    for (const prevSid of openSessionIdsRef.current) {
      if (!next.has(prevSid)) {
        evictParkedControllersForSession(prevSid);
      }
    }
    openSessionIdsRef.current = next;
  }, [layout.pages]);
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
  // A page that is not a workspace page renders through the Outlet. A change of page fades
  // through (DESIGN.md §Motion): the box (or slot) leaving fades out on effects.fast where it stood
  // (the route box's ref cleanup, a slot's own SLOT_FADE), and the route box arriving waits for it
  // (`fadeThroughDelay`) before it fades in on effects.default, so two pages are never drawn over
  // each other. The page area's first render does not fade: nothing animates on load.
  const routeBox = useRef<HTMLDivElement>(null);
  const areaMounted = useRef(false);
  useLayoutEffect(() => {
    areaMounted.current = true;
  }, []);
  const routeBoxRef = useCallback((el: HTMLDivElement | null) => {
    routeBox.current = el;
    if (el === null) return;
    if (areaMounted.current) fadeIn(el, fadeThroughDelay(el));
    return () => {
      routeBox.current = null;
      leaveInPlace(el);
    };
  }, []);
  // A switch from one conversation to another, which the slots time as the frequent case it is
  // (PageSlot's SLOT_FADE): marked on the area until the next change of page.
  const [shownPage, setShownPage] = useState(() => current && { id: current.id, kind: current.kind });
  const [pageSwitch, setPageSwitch] = useState<"conversation" | undefined>(undefined);
  if ((shownPage?.id ?? null) !== (current?.id ?? null)) {
    setShownPage(current && { id: current.id, kind: current.kind });
    setPageSwitch(
      shownPage?.kind === "session" && current?.kind === "session" ? "conversation" : undefined,
    );
  }
  const mainRef = useRef<HTMLElement>(null);
  // The full-page exit fades in with the full page and out when it ends; it keeps its last way
  // out while it leaves.
  const ballBox = useRef<HTMLDivElement>(null);
  const exitFullScreen = workspace.exitFullScreen;
  const lastExit = useRef(exitFullScreen);
  if (exitFullScreen) lastExit.current = exitFullScreen;
  const ballShown = usePresence(ballBox, !!exitFullScreen);
  const visibleCandidates = layout.pages.filter(
    (page) =>
      page.kind !== "window" ||
      (current?.id === page.id && !apps.some((app) => "app:" + app.key === page.id)),
  );
  // Retain outgoing sessions only until each slot's SLOT_LEAVE transition completes so
  // even rapid A -> B -> C switches finish fading smoothly while resting heap stays capped at 1.
  const activeSessionId =
    current?.kind === "session"
      ? current.id
      : (visibleCandidates.find((p) => p.kind === "session" && layout.visible.includes(p.id))?.id ??
        null);
  const [prevActiveSessionId, setPrevActiveSessionId] = useState<string | null>(activeSessionId);
  const [lingeringSessionIds, setLingeringSessionIds] = useState<readonly string[]>([]);
  if (prevActiveSessionId !== activeSessionId) {
    const leaving = prevActiveSessionId;
    setPrevActiveSessionId(activeSessionId);
    const shouldAddLeaving =
      leaving !== null &&
      leaving !== activeSessionId &&
      visibleCandidates.some((p) => p.kind === "session" && p.id === leaving);
    const shouldRemoveActive =
      activeSessionId !== null && lingeringSessionIds.includes(activeSessionId);
    if (shouldAddLeaving || shouldRemoveActive) {
      const next = lingeringSessionIds.filter((id) => id !== activeSessionId);
      if (shouldAddLeaving && !next.includes(leaving)) next.push(leaving);
      setLingeringSessionIds(next);
    }
  }
  const lingeringCleanupsRef = useRef(new Map<string, () => void>());
  useEffect(() => {
    const cleanups = lingeringCleanupsRef.current;
    const activeSet = new Set(lingeringSessionIds);
    for (const [id, cleanup] of [...cleanups]) {
      if (!activeSet.has(id) || id === activeSessionId) {
        cleanup();
        cleanups.delete(id);
      }
    }
    // A slot leaves on effects.fast (PageSlot's SLOT_LEAVE).
    const dur = Number(timing("effects-fast").duration) || 0;
    for (const id of lingeringSessionIds) {
      if (id === activeSessionId || cleanups.has(id)) continue;
      const clear = () => {
        const stop = cleanups.get(id);
        if (stop) {
          cleanups.delete(id);
          stop();
        }
        setLingeringSessionIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur));
      };
      const slot = mainRef.current?.querySelector<HTMLElement>(
        `[data-workspace-page="${CSS.escape(id)}"]`,
      );
      if (!slot || typeof CSSTransition !== "function" || dur <= 0) {
        const timer = window.setTimeout(clear, 0);
        cleanups.set(id, () => window.clearTimeout(timer));
        continue;
      }
      const onDone = (event: TransitionEvent) => {
        if (event.target === slot && event.propertyName === "opacity") clear();
      };
      slot.addEventListener("transitionend", onDone);
      slot.addEventListener("transitioncancel", onDone);
      const fallback = window.setTimeout(clear, dur + 80);
      cleanups.set(id, () => {
        slot.removeEventListener("transitionend", onDone);
        slot.removeEventListener("transitioncancel", onDone);
        window.clearTimeout(fallback);
      });
    }
  }, [lingeringSessionIds, activeSessionId]);
  useEffect(
    () => () => {
      for (const stop of lingeringCleanupsRef.current.values()) stop();
      lingeringCleanupsRef.current.clear();
    },
    [],
  );
  const pages = selectMountedPages(
    visibleCandidates,
    layout,
    current?.id ?? null,
    MAX_MOUNTED_SESSIONS,
    lingeringSessionIds,
  );
  return (
    <main
      ref={mainRef}
      id={PAGE_MAIN_ID}
      // The shell's skip link lands here; a container that holds focus, not a stop in the Tab order.
      tabIndex={-1}
      data-page-viewport
      data-page-switch={pageSwitch}
      {...appDrop.events}
      className={`relative min-h-0 min-w-0 flex-1 overflow-hidden outline-none ${appDrop.draggingId ? "[&_iframe]:pointer-events-none" : ""}`}
    >
      {!current && (
        <div key={location.pathname} ref={routeBoxRef} data-page-route="" className="h-full">
          <ErrorBoundary fallback={(error) => <RescuePanel error={error} />}>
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

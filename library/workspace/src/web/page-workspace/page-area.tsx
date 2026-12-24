import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Outlet, useLocation, type Location } from "react-router";
import {
  ErrorBoundary,
  ListFailedState,
  RescuePanel,
  S,
  PageSlot,
  PageUnderRow,
  onceLeft,
  useEscapeLeaves,
  usePaletteActions,
  type PaletteAction,
  slotDomId,
  pageSessionId,
  useRunningAppRecords,
  usePageReloads,
  usePageWorkspace,
  useProjectIfAny,
} from "@prismshadow/penguin-web/internal";
import { WorkbenchExitBall } from "@prismshadow/penguin-library-workbench/web";
import {
  evictParkedControllersForSession,
  registerAppViewport,
} from "@prismshadow/penguin-library-session/web/chat/use-session-stream";
import { ScopedChat } from "./scoped-chat";
import { useAppDockDrop } from "./app-dock-drop";
import { WorkbenchDirectory } from "./workbench-directory";
import { timing, usePresence } from "../motion";
import { HOLDING } from "./composer-hold";
import { pageOnScreen, usePageSwitch } from "./page-switch";
import { MAX_MOUNTED_SESSIONS, selectMountedPages, staysOpen } from "./session-mount-cap";

/** A hidden page keeps its own history entry. DraftView uses that entry's key to
 * distinguish an explicit New chat from resuming the already-open draft. The page area renders for
 * much that no page shows (a page left is let go, a drag over it): a page whose address stands
 * is not rendered again for it. */
export const PageRoute = memo(function PageRoute({
  path,
  location,
  renderRoute,
}: {
  path: string;
  /** Where the app is, for the page that shows it; null for the others. */
  location: Location | null;
  renderRoute: (location: string | Location) => ReactNode;
}) {
  const entry = useRef<Location | null>(null);
  if (location) {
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
});

/** The id of the page area's <main>: where the shell's skip link moves focus. */
export const PAGE_MAIN_ID = "page-main";

/** The pages that work without a Project. */
const OUTSIDE_PROJECTS = /^\/(settings|tasks)(\/|$)/;

let mountedPageViewports = 0;

/** The way out of a system app's full screen, as the command palette lists it. */
function useFullPageExit(exit: (() => void) | undefined): PaletteAction[] {
  const latest = useRef(exit);
  latest.current = exit;
  const active = exit !== undefined;
  return useMemo(
    () =>
      active
        ? [
            {
              id: "exit-full-page",
              label: S.workbenches.exitToWindow,
              keywords: ["exit", "leave", "full page", "app", "window"],
              run: () => latest.current?.(),
            },
          ]
        : [],
    [active],
  );
}

export function PageArea({
  renderRoute,
  layers,
  mended = 0,
}: {
  renderRoute: (location: string | Location) => ReactNode;
  layers: ReactNode;
  /** Counts the mendings of the Project's config file: the pages it was refused to start over. */
  mended?: number;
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
  const mainRef = useRef<HTMLElement>(null);
  usePageSwitch(
    mainRef,
    workspace.exitFullScreen ? current : pageOnScreen(layout, current),
    location.pathname,
  );
  // The full-page exit fades in with the full page and out when it ends; it keeps its last way
  // out while it leaves.
  // The list of Projects could not be read: no page that works inside one can stand, so the shell
  // says it in their place. The address stays, and with the list the page opens as if it had been
  // there at once.
  const lists = useProjectIfAny();
  const unread = OUTSIDE_PROJECTS.test(location.pathname) ? null : (lists?.projectsFailure ?? null);
  const wasUnread = useRef(false);
  useLayoutEffect(() => {
    // Retry goes with the message: the focus it leaves on nothing goes to the page.
    if (wasUnread.current && unread === null && document.activeElement === document.body)
      mainRef.current?.focus({ preventScroll: true });
    wasUnread.current = unread !== null;
  }, [unread]);
  const ballBox = useRef<HTMLDivElement>(null);
  const exitFullScreen = workspace.exitFullScreen;
  const lastExit = useRef(exitFullScreen);
  if (exitFullScreen) lastExit.current = exitFullScreen;
  const ballShown = usePresence(ballBox, !!exitFullScreen);
  const leave = () => exitFullScreen?.();
  useEscapeLeaves(leave, !!exitFullScreen);
  // The keyboard goes back with the page: to what held it before the way out was pressed, else to
  // the page itself, and not to the conversation beside it.
  const wholePage = exitFullScreen ? (current?.id ?? null) : null;
  const wasWhole = useRef(wholePage);
  const heldBefore = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const left = wholePage === null ? wasWhole.current : null;
    wasWhole.current = wholePage;
    const slot = left && document.getElementById(slotDomId(left));
    if (!slot) return;
    const before = heldBefore.current;
    heldBefore.current = null;
    let frame = 0;
    /** `tries` frames for a panel that is laid out only after the shell is back: its page takes no
     * focus until then. */
    const giveBack = (tries: number) => {
      // The page was alone on screen: a message box that has the keyboard by now took it on arriving.
      const holder = document.activeElement;
      if (slot.contains(holder) || holder?.closest('[role="dialog"]')) return;
      if (before instanceof HTMLElement && slot.contains(before))
        before.focus({ preventScroll: true });
      if (slot.contains(document.activeElement)) return;
      slot.tabIndex = -1;
      slot.focus({ preventScroll: true });
      if (document.activeElement !== slot && tries > 0)
        frame = requestAnimationFrame(() => giveBack(tries - 1));
    };
    giveBack(10);
    return () => cancelAnimationFrame(frame);
  }, [wholePage]);
  // An app's window offers its own way out in the palette (app-center-window.tsx).
  usePaletteActions(useFullPageExit(current?.kind === "system" ? exitFullScreen : undefined));
  const visibleCandidates = layout.pages.filter(
    (page) =>
      page.kind !== "window" ||
      (current?.id === page.id && !apps.some((app) => "app:" + app.key === page.id)),
  );
  // A conversation left stays mounted while it stands in for one that loads (page-switch.ts), and
  // until the page arriving is settled, so that unmounting its transcript does not land in that
  // page's frames; at rest only MAX_MOUNTED_SESSIONS are kept.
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
    const wait = Number(timing("effects-default").duration) || 0;
    for (const id of lingeringSessionIds) {
      if (id === activeSessionId || cleanups.has(id)) continue;
      const stop = onceLeft(
        () => document.getElementById(slotDomId(id)),
        wait,
        () => {
          cleanups.delete(id);
          setLingeringSessionIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur));
        },
      );
      cleanups.set(id, stop);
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
      {...appDrop.events}
      // Clipped rather than hidden: hidden can still be scrolled, and focus going into a page that
      // stands a pixel over its panel's edge would move every page.
      // ui-allow hand-reach: while an app is dragged, a frame under the pointer would take the drag
      className={`relative isolate min-h-0 min-w-0 flex-1 overflow-clip outline-none ${HOLDING} ${appDrop.draggingId ? "[&_iframe]:pointer-events-none" : ""}`}
    >
      {unread !== null && (
        <div data-page-route="" className="relative h-full">
          <PageUnderRow>
            <ListFailedState
              failure={{
                of: "projects",
                cause: unread.cause,
                retry: async () => lists?.reloadProjects().catch(() => undefined),
              }}
            />
          </PageUnderRow>
        </div>
      )}
      {unread === null && !current && (
        <div key={`${mended}:${location.pathname}`} data-page-route="" className="relative h-full">
          <PageUnderRow>
            <ErrorBoundary fallback={(error) => <RescuePanel error={error} />}>
              <Outlet />
            </ErrorBoundary>
          </PageUnderRow>
        </div>
      )}
      {(unread === null ? pages : []).map((page) => (
        <PageSlot
          key={JSON.stringify([
            page.kind === "system" ? workspace.accountScope : workspace.scope,
            page.id,
          ])}
          id={page.id}
        >
          {/* Keyed on its reloads: a reload mounts the page afresh in the slot it keeps. */}
          <ErrorBoundary
            key={`${reloads.get(page.id) ?? 0}:${staysOpen(page) ? 0 : mended}`}
            fallback={(error) => <RescuePanel error={error} />}
          >
            {page.kind === "workbenches" ? (
              <WorkbenchDirectory path={page.path} />
            ) : (
              <ScopedChat page={page}>
                <PageRoute
                  path={page.path}
                  location={page.path === here || page.id === current?.id ? location : null}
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
          onPointerDownCapture={() => (heldBefore.current = document.activeElement)}
          inert={!exitFullScreen}
          // ui-allow hand-reach, hand-forced: for the length of one change
          // Leaving, the ball fades where it stands: the page resizing under it does not slide it.
          className={`pointer-events-none absolute inset-0 ${exitFullScreen ? "" : "[&_*]:transition-none!"}`}
        >
          <WorkbenchExitBall label={S.workbenches.exitFullPageButton} onExit={lastExit.current} />
        </div>
      )}
    </main>
  );
}

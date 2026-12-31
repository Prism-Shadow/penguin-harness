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
import { giveKeyboard } from "./give-keyboard";
import { pageOnScreen, usePageSwitch } from "./page-switch";
import { selectMountedPages, staysOpen } from "./session-mount-cap";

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
  const openSessions = useRef<string[]>([]);
  useEffect(() => {
    const next = layout.pages.flatMap((page) => {
      const id = page.kind === "session" ? pageSessionId(page) : null;
      return id ? [id] : [];
    });
    for (const id of openSessions.current)
      if (!next.includes(id)) evictParkedControllersForSession(id);
    openSessions.current = next;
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
  // The full-page exit fades in with the full page and out when it ends; it keeps its last way
  // out while it leaves.
  const ballBox = useRef<HTMLDivElement>(null);
  const exitFullScreen = workspace.exitFullScreen;
  const lastExit = useRef(exitFullScreen);
  if (exitFullScreen) lastExit.current = exitFullScreen;
  const ballShown = usePresence(ballBox, !!exitFullScreen);
  const leave = () => exitFullScreen?.();
  useEscapeLeaves(leave, !!exitFullScreen);
  // The keyboard is the app's as its full screen begins and as it ends: with what held it before the
  // way out was pressed, else with the page itself, and not with the conversation beside it.
  const wholePage = exitFullScreen ? (current?.id ?? null) : null;
  const wasWhole = useRef<string | null>(null);
  const heldBefore = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const app = wholePage ?? wasWhole.current;
    wasWhole.current = wholePage;
    const before = heldBefore.current;
    heldBefore.current = null;
    if (app === null) return;
    return giveKeyboard(app, before);
  }, [wholePage]);
  // An app's window offers its own way out in the palette (app-center-window.tsx).
  usePaletteActions(useFullPageExit(current?.kind === "system" ? exitFullScreen : undefined));
  // An app has its page here until its window is up: that page starts it, also in a panel that the
  // address does not name. Out of sight it is idle, and starts nothing. An app still in the layout
  // that the address has left was closed just now, and its page would start it again.
  const visibleCandidates = layout.pages.filter(
    (page) =>
      page.kind !== "window" ||
      ((page.id === current?.id || !layout.visible.includes(page.id)) &&
        !apps.some((app) => "app:" + app.key === page.id)),
  );
  // A conversation left stays mounted while it stands in for one that loads (page-switch.ts), and
  // until the page arriving is settled, so that unmounting its transcript does not land in that
  // page's frames; at rest one conversation is kept.
  const activeSessionId =
    current?.kind === "session"
      ? current.id
      : (visibleCandidates.find((p) => p.kind === "session" && layout.visible.includes(p.id))?.id ??
        null);
  const [lastActive, setLastActive] = useState(activeSessionId);
  const [lingering, setLingering] = useState<readonly string[]>([]);
  if (lastActive !== activeSessionId) {
    setLastActive(activeSessionId);
    setLingering([...lingering, lastActive ?? ""].filter((id) => id && id !== activeSessionId));
  }
  useEffect(() => {
    if (lingering.length === 0) return;
    return onceLeft(
      () => mainRef.current?.querySelector("[data-stands]") ?? null,
      Number(timing("effects-default").duration) || 0,
      () => setLingering([]),
    );
  }, [lingering]);
  const pages = selectMountedPages(visibleCandidates, layout, current?.id ?? null, lingering);
  return (
    <main
      ref={mainRef}
      id={PAGE_MAIN_ID}
      // The shell's skip link lands here; a container that holds focus, not a stop in the Tab order.
      tabIndex={-1}
      data-page-viewport
      // Clipped rather than hidden: hidden can still be scrolled, and focus going into a page that
      // stands a pixel over its panel's edge would move every page.
      className={`relative isolate min-h-0 min-w-0 flex-1 overflow-clip outline-none ${HOLDING}`}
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
      {appDrop}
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

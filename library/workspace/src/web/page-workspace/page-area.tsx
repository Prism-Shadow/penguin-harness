import { useEffect, useRef, type ReactNode } from "react";
import { Outlet, useLocation, type Location } from "react-router";
import {
  ErrorBoundary,
  ListFailedState,
  RescuePanel,
  S,
  PageSlot,
  useRunningAppRecords,
  usePageReloads,
  usePageWorkspace,
  useProjectIfAny,
} from "@prismshadow/penguin-web/internal";
import { WorkbenchExitBall } from "@prismshadow/penguin-library-workbench/web";
import { ScopedChat } from "./scoped-chat";
import { useAppDockDrop } from "./app-dock-drop";
import { WorkbenchDirectory } from "./workbench-directory";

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

/** The pages that work without a Project. */
const OUTSIDE_PROJECTS = /^\/tasks(\/|$)/;

export function PageArea({
  renderRoute,
  layers,
}: {
  renderRoute: (location: string | Location) => ReactNode;
  layers: ReactNode;
}) {
  const workspace = usePageWorkspace()!;
  const location = useLocation();
  const apps = useRunningAppRecords();
  const appDrop = useAppDockDrop();
  const reloads = usePageReloads();
  const { current, layout } = workspace;
  // A pointer landing inside a live frame transfers focus to its browsing context, so
  // its pointer event never reaches the wrapper in this document.
  useEffect(() => {
    const onBlur = () => {
      window.setTimeout(() => {
        const target = document.activeElement;
        if (!(target instanceof HTMLIFrameElement)) return;
        const id = target.closest<HTMLElement>("[data-pane][data-workspace-page]")?.dataset
          .workspacePage;
        const page = layout.pages.find((item) => item.id === id);
        if (page && page.id !== layout.focus) workspace.focus(page);
      }, 0);
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [workspace, layout]);
  // The list of Projects could not be read: no page that works inside one can stand, so this is said
  // in their place. The address stays, and with the list the page opens as if it had been there at
  // once.
  const lists = useProjectIfAny();
  const unread = OUTSIDE_PROJECTS.test(location.pathname) ? null : (lists?.projectsFailure ?? null);
  const here = location.pathname + location.search + location.hash;
  // An app has its page here until its window is up. Out of sight that page is idle, and starts nothing.
  const pages = layout.pages.filter(
    (page) => page.kind !== "window" || !apps.some((app) => "app:" + app.key === page.id),
  );
  return (
    <main
      data-page-viewport
      {...appDrop.events}
      className={`relative min-h-0 min-w-0 flex-1 overflow-hidden ${appDrop.draggingId ? "[&_iframe]:pointer-events-none" : ""}`}
    >
      {unread !== null && (
        <ListFailedState
          failure={{
            of: "projects",
            cause: unread.cause,
            retry: async () => lists?.reloadProjects().catch(() => undefined),
          }}
        />
      )}
      {unread === null && !current && (
        <ErrorBoundary key={location.pathname} fallback={(error) => <RescuePanel error={error} />}>
          <Outlet />
        </ErrorBoundary>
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
      {workspace.exitFullScreen && (
        <WorkbenchExitBall
          label={S.workbenches.exitFullPageButton}
          onExit={workspace.exitFullScreen}
        />
      )}
    </main>
  );
}

/**
 * Each running app keeps one live window in the shell across route changes, including when
 * minimized or moved between panes. Closing its page ends the app and removes its frame;
 * closing a Session page beside it leaves it running. Switching Project or leaving the shell
 * releases these windows.
 */
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { AppWindow } from "../app-window";
import {
  APP_CENTER_PATH,
  leaveWindow,
  windowAt,
  windowInFront,
  openFullPage,
  closeAllApps,
  closeApp,
  dockPageKey,
  setCloseGuard,
  keepProjectApps,
  useRunningAppRecords,
  type RunningAppRecord,
  localizedText,
  systemAppFullPage,
  useLocale,
  useProject,
  PageSlot,
  sessionAppPair,
  slotDomId,
  usePageReloads,
  usePageWorkspace,
  usePanelPlace,
  useDocumentTitle,
  S,
} from "@prismshadow/penguin-web/internal";

import { appTriggerId } from "./app-tile";
import { AppCenterWindow } from "./app-center-window";
import { useWarmAppCenter } from "./use-app-center";

/** The window in front names the browser tab: "<app> · App Center". */
function FrontWindowTitle({ title }: { title: string }) {
  useDocumentTitle(`${title} · ${S.appCenter.title}`);
  return null;
}

/** An app's window: the page area's, or laid over the panel it stands in. */
function RunningWindow({
  id,
  front,
  children,
}: {
  id: string;
  front: boolean;
  children: ReactNode;
}) {
  const standing = usePanelPlace(id) !== null;
  return (
    <AppWindow shown={front || standing} className="style-penguin">
      {children}
    </AppWindow>
  );
}

export function AppCenterWindows() {
  const workspace = usePageWorkspace();
  const apps = useRunningAppRecords();
  const reloads = usePageReloads();
  const projectId = useProject().currentProject?.projectId ?? null;
  useWarmAppCenter(projectId);
  const { locale } = useLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const front = windowInFront(location);
  const previousFront = useRef<string | null>(null);
  useLayoutEffect(() => {
    const previous = previousFront.current;
    previousFront.current = front;
    if (previous !== null && front === null && location.pathname === APP_CENTER_PATH) {
      const ticket = requestAnimationFrame(() => {
        // The window may still stand in the conversation's other panel: nothing was left, and the
        // focus is where the reader has just put it.
        if (document.getElementById(slotDomId("app:" + previous))?.hasAttribute("inert") === false)
          return;
        document.getElementById(appTriggerId(previous))?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(ticket);
    }
  }, [front, location.pathname]);

  useEffect(() => {
    if (projectId !== null) keepProjectApps(projectId);
  }, [projectId]);
  useEffect(() => closeAllApps, []);

  const leave = () => leaveWindow(navigate, location);
  const docked = workspace && sessionAppPair(workspace.layout)?.app;
  /** The app's full page: a system app drawn in an iframe opens there where its window was. */
  const fullPageOf = ({ projectId: project, shortcut }: RunningAppRecord) =>
    shortcut.system?.frame !== undefined
      ? systemAppFullPage(project, shortcut.workbenchId, windowAt(location))
      : shortcut.path;
  return (
    <>
      {apps.map((app) => {
        if (app.projectId !== projectId) return null;
        const shown = workspace
          ? !!workspace.current && workspace.layout.visible.includes("app:" + app.key)
          : app.key === front;
        const fullScreen =
          workspace?.current?.id === "app:" + app.key && !!workspace.exitFullScreen;
        return (
          <PageSlot key={app.key} id={"app:" + app.key} keepRunning>
            <RunningWindow id={"app:" + app.key} front={shown}>
              {/* Full screen names the tab after the app alone (AppCenterWindow). */}
              {shown && !fullScreen && (
                <FrontWindowTitle
                  title={localizedText(locale, app.shortcut.title, app.shortcut.titleZh)}
                />
              )}
              {/* Keyed on its reloads: a reload mounts the window's content, and its frame, afresh. */}
              <AppCenterWindow
                key={reloads.get("app:" + app.key) ?? 0}
                appKey={app.key}
                projectId={app.projectId}
                shortcut={app.shortcut}
                title={localizedText(locale, app.shortcut.title, app.shortcut.titleZh)}
                exitFullScreen={
                  workspace?.current?.id === "app:" + app.key ? workspace.exitFullScreen : undefined
                }
                onFullScreen={(path) => {
                  if (workspace) {
                    const page = docked?.id === "app:" + app.key ? docked : workspace.current;
                    if (!workspace.exitFullScreen && page?.id === "app:" + app.key)
                      workspace.fullScreen(page);
                    return;
                  }
                  openFullPage(
                    navigate,
                    app.shortcut.system?.frame !== undefined ? fullPageOf(app) : path,
                    `${APP_CENTER_PATH}${location.search}`,
                    {
                      fromWindow: true,
                    },
                  );
                }}
                onGone={() => {
                  // It is gone already: nothing to ask.
                  setCloseGuard(dockPageKey("app:" + app.key), null);
                  closeApp(app.key);
                  if (workspace) workspace.close("app:" + app.key);
                  else if (app.key === front) leave();
                }}
              />
            </RunningWindow>
          </PageSlot>
        );
      })}
    </>
  );
}

import {
  dockPageKey,
  existingDockPanel,
  pageSessionId,
  panelHost,
  sessionAppPair,
  useEscapeLeaves,
  subscribeUserEvents,
  useNarrow,
  usePageWorkspace,
  useProject,
  useRunningAppRecords,
} from "@prismshadow/penguin-web/internal";
/**
 * Keeps the dock's scope on the conversation on screen (`WebAppModule.layers`, mounted once beside
 * every page). The docks belong to the conversation they were arranged in, so switching Sessions
 * switches the arrangement with it (dock-state.ts). The draft page's route id ("new" / a parked
 * draft id), qualified by its Project, is a scope of its own, handed to the Session the first
 * send creates; pages with no Session scope to a placeholder. A Session's paired tool page takes
 * its tab here; it brings a dock the user put away back only when the user asked for it. The
 * modules listening on `DockModule.scopeListeners` hear of each change first (dock-listeners.ts).
 * A deleted conversation's docks are forgotten, wherever it was deleted.
 * Layout effect, not a plain one: it has to land before the chat page's docks paint, or the
 * outgoing conversation's docks flash on the incoming one.
 */
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useLocation, useMatch, useNavigationType } from "react-router";

import { announceDockScope } from "./dock-listeners";

import {
  attachDockPage,
  detachDockPage,
  dockScopeOf,
  dockVersion,
  forgetDockScope,
  frontDockPages,
  fullscreenDock,
  keepDockPage,
  leaveStart,
  setDockFullscreen,
  setDockScope,
  subscribeDock,
  tabHome,
} from "./dock-state";

export function DockScope() {
  const sessionRoute = useMatch("/chat/:sessionId")?.params.sessionId;
  const workspace = usePageWorkspace();
  const location = useLocation();
  const narrow = useNarrow();
  const pair = workspace?.current && sessionAppPair(workspace.layout);
  // The router arrives one render before the workspace publishes its new Session/app pair.
  // Keep the visible host across that handoff so opening the dock is an ordinary size change.
  const beside =
    location.state?.workspaceRequest && new URLSearchParams(location.search).get("beside");
  const pendingHost =
    !pair && beside
      ? workspace?.layout.pages.find(
          (page) =>
            page.kind === "session" &&
            workspace.layout.visible.includes(page.id) &&
            pageSessionId(page) === beside,
        )
      : undefined;
  const host = pair?.session ?? pendingHost;
  const scope = host ? pageSessionId(host) : (sessionRoute ?? null);
  const visibleSession = host ?? workspace?.current;
  const windowKey = visibleSession?.id.startsWith("scoped-chat:") ? visibleSession.id : undefined;
  const appId = pair ? pair.app.id : null;
  const existingPanel = pair ? existingDockPanel(pair.app) : null;
  const previousScope = useRef<string | null>(null);
  const paired = useRef({ workspace, session: pair ? pair.session : undefined });
  paired.current = { workspace, session: pair ? pair.session : undefined };
  const { currentProject } = useProject();
  // Coming up, the app may send itself on (`replace`) to the conversation it was left at. Once one
  // is on screen, another address of the same one is no going anywhere either.
  const start = useRef({ key: location.key, scope });
  const sent = useNavigationType() === "REPLACE";
  useLayoutEffect(() => {
    const { key, scope: first } = start.current;
    if (location.key === key || (sent && (first === null || first === scope)))
      start.current = { key: location.key, scope };
    else leaveStart();
  }, [location.key, scope, sent]);
  useLayoutEffect(() => {
    const projectId = currentProject?.projectId ?? null;
    const dockScope = dockScopeOf(scope, projectId);
    announceDockScope({ scope: dockScope, projectId });
    setDockScope(dockScope, windowKey);
  }, [scope, windowKey, currentProject?.projectId]);
  useLayoutEffect(() => {
    const owner = windowKey ?? scope;
    const sameScope = previousScope.current === owner;
    previousScope.current = owner;
    if (!appId || !scope) return;
    const key = dockPageKey(appId);
    detachDockPage(key, owner!);
    if (attachDockPage(key, existingPanel, sameScope)) return;
    // The tool stays in a dock the user put away, so its pane is out of sight: the conversation
    // keeps the focus, and with it the floating button that opens the dock again.
    const { workspace: shell, session } = paired.current;
    if (shell && session && shell.layout.focus !== session.id) shell.focus(session);
  }, [appId, existingPanel, scope, windowKey]);
  // What the tab shows, kept as it changes: a quit or a crash gives no last chance to.
  const app = pair ? pair.app : null;
  const projectId = currentProject?.projectId;
  const running = useRunningAppRecords();
  const shortcut = running.find(({ key }) => app?.id === "app:" + key)?.shortcut;
  useLayoutEffect(() => {
    if (app && scope && projectId) keepDockPage(app, projectId, shortcut);
  }, [app, scope, windowKey, projectId, shortcut]);
  // A tab brought back by a reload opens its page once it is in front, not before. With a page in
  // each panel the address names one: the other joins it, once the address is free. An app needs it
  // to start from, so the next page waits for the one that is starting. And all wait for their own
  // conversation: the docks and the address go to the next one first, and the one still on screen
  // would get them, and keep the page that no address names.
  const version = useSyncExternalStore(subscribeDock, dockVersion);
  const starting = app?.kind === "window" && shortcut === undefined;
  const whole = !!workspace?.exitFullScreen;
  const onScreen = workspace ? panelHost(workspace.layout) : null;
  const theirs = onScreen !== null && onScreen.id === visibleSession?.id;
  useLayoutEffect(() => {
    const { workspace: shell } = paired.current;
    if (!scope || !theirs || starting || whole || !shell) return;
    if (!appId && shell.current?.kind !== "session") return;
    const front = frontDockPages().find(
      (page) =>
        page.projectId === projectId &&
        (!appId || !shell.layout.pages.some((open) => open.id === page.id)),
    );
    if (front) shell.resumeDockedPage(front);
  }, [version, scope, theirs, windowKey, appId, projectId, starting, whole]);
  useLayoutEffect(() => {
    if (!appId || location.state?.fullScreenSessionTool !== appId) return;
    setDockFullscreen(narrow ? "bottom" : (tabHome(dockPageKey(appId)) ?? "right"));
    return () => setDockFullscreen(null);
  }, [appId, location.key, narrow]);
  useEscapeLeaves(() => setDockFullscreen(null), fullscreenDock() !== null);
  useEffect(
    () =>
      subscribeUserEvents((ev) => {
        const said = ev.type === "machine_event" ? ev.event : ev;
        if (said.type === "session_deleted") forgetDockScope(said.sessionId);
      }),
    [],
  );
  return null;
}

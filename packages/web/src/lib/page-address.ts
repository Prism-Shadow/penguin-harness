/** The page that the address names, and the address of an arrangement of pages. */
import { useRef } from "react";
import { matchPath, useLocation } from "react-router";
import { useLocale } from "../state/locale";
import { useProject } from "../state/project";
import { useSessionTitle } from "../state/sessions";
import { windowInFront } from "./app-window-address";
import { pageSessionId, scopedChatId, type OpenPage, type PageLayout } from "./page-layout";
import { useRunningAppRecords } from "./running-apps";
import {
  contextualDockPage,
  dockPageKey,
  sessionAppPair,
  sessionToolTarget,
} from "./session-app-dock";
import { machineForSession } from "./session-machines";
import { parseSessionWorkbenchPage } from "./session-workbenches";
import { localizedText } from "./skill-use";
import { S } from "./strings";
import { useSystemApps } from "./system-apps";

/** What an address says of the conversation its page is docked beside. */
export const DOCK_PARAMS = ["beside", "fromCatalog", "besideMachine", "besideProject"];

/** The conversation an address names: its own, or the one its page stands beside. */
export function addressedSession({ pathname, search }: { pathname: string; search: string }) {
  const own = matchPath("/chat/:sessionId", pathname)?.params.sessionId;
  return (
    own ?? new URLSearchParams(search).get("beside") ?? sessionToolTarget(pathname + search) ?? null
  );
}

/** `keptDockPage`: what a page's tab in a conversation's docks (or its window's) kept of the page. */
export function useAddressedPage(
  keptDockPage: (key: string, owner: string) => { title: string } | null,
) {
  const location = useLocation();
  const projectId = useProject().currentProject?.projectId ?? null;
  const apps = useRunningAppRecords();
  const systems = useSystemApps();
  const { locale } = useLocale();
  const path = location.pathname + location.search + location.hash;
  const params = new URLSearchParams(location.search);
  const toolSession = sessionToolTarget(path);
  const beside = params.get("beside") ?? toolSession;
  const fromCatalog = !!params.get("beside") && params.get("fromCatalog") === "1";
  const hostMachine = params.get("besideMachine");
  const dockProject = params.get("besideProject");
  for (const key of DOCK_PARAMS) params.delete(key);
  const contentPath =
    location.pathname + (params.size ? "?" + params.toString() : "") + location.hash;
  const directoryAgent = params.get("workbenches");
  const win = windowInFront(location);
  const sessionId = matchPath("/chat/:sessionId", location.pathname)?.params.sessionId;
  const hostProject = params.get("project");
  const qualified =
    sessionId && hostProject && params.has("machine")
      ? scopedChatId(hostProject, params.get("machine") || null, sessionId)
      : null;
  const activeSessionTitle = useSessionTitle(qualified ? undefined : sessionId, projectId);
  const catalog: OpenPage = {
    id: "catalog",
    kind: "catalog",
    title: S.appCenter.title,
    path: "/apps",
  };
  const app = apps.find((entry) => entry.key === win);
  const sys = systems.find((entry) =>
    matchPath({ path: entry.path, end: false }, location.pathname),
  );
  /** A page's name on its tab beside the conversation, for an app that has not started yet. */
  const tabTitle = (id: string) => {
    if (!beside) return undefined;
    const window =
      dockProject && hostMachine !== null
        ? scopedChatId(dockProject, hostMachine || null, beside)
        : beside;
    const key = dockPageKey(id);
    return (keptDockPage(key, beside) ?? keptDockPage(key, window))?.title;
  };
  const hosts = useRef(new Map<string, OpenPage>());
  const resourceOwners = useRef(new Map<string, NonNullable<OpenPage["resourceHost"]>>());
  let current: OpenPage | null = null;
  if (win)
    current = {
      id: "app:" + win,
      kind: "window",
      path: contentPath,
      title: app
        ? localizedText(locale, app.shortcut.title, app.shortcut.titleZh)
        : (tabTitle("app:" + win) ?? win.split("/").at(-1)!),
    };
  else if (sessionId)
    current = (qualified && hosts.current.get(qualified)) || {
      id: qualified ?? "chat:" + sessionId,
      kind: "session",
      path: contentPath,
      title: activeSessionTitle || S.chat.defaultSessionTitle,
    };
  else if (location.pathname === "/apps" && directoryAgent)
    current = {
      id: "workbenches:" + directoryAgent + ":" + (params.get("machine") ?? ""),
      kind: "workbenches",
      title: S.pageWorkspace.workbenches,
      path: contentPath,
    };
  else if (location.pathname === "/apps") current = { ...catalog, path: contentPath };
  else if (contextualDockPage(contentPath)) current = contextualDockPage(contentPath);
  else if (sys)
    current = {
      id: "app:system_agent/" + sys.key,
      kind: "system",
      path: contentPath,
      title: localizedText(locale, sys.title, sys.titleZh),
    };
  if (fromCatalog && current) {
    current = {
      ...current,
      catalogDock: true,
      resourceHost: resourceOwners.current.get(current.id),
    };
  }
  return {
    apps,
    systems,
    catalog,
    path,
    contentPath,
    win,
    toolSession,
    beside,
    fromCatalog,
    hostMachine,
    dockProject,
    /** By page: the conversation it is beside, where that is not the plain one of its id. */
    hosts,
    resourceOwners,
    current,
  };
}

/** The address of an arrangement: its page in front, which names the conversation it is beside. */
export function addressOf(next: PageLayout, currentId: string | undefined): string {
  // The last open draft already occupies /chat/new. Dismissing it must reveal another surface.
  const fallback =
    currentId === "chat:new" || next.minimized.includes("chat:new") ? "/apps" : "/chat/new";
  const pair = sessionAppPair(next);
  if (pair) {
    const target = new URL(pair.app.path, window.location.origin);
    target.searchParams.set("beside", pageSessionId(pair.session));
    if (pair.app.catalogDock) {
      target.searchParams.set("fromCatalog", "1");
      const owner = pair.session.sessionHost;
      if (owner) {
        target.searchParams.set("besideProject", owner.session.projectId);
        target.searchParams.set("besideMachine", owner.machineId ?? "");
      } else {
        const source = new URL(pair.session.path, window.location.origin).searchParams;
        if (source.has("project") && source.has("machine")) {
          target.searchParams.set("besideProject", source.get("project")!);
          target.searchParams.set("besideMachine", source.get("machine")!);
        }
      }
    }
    return target.pathname + target.search + target.hash;
  }
  return next.pages.find((entry) => entry.id === next.focus)?.path ?? fallback;
}

/** Whether a running app may stand in a dock of this conversation. */
export function canDockRunningApp(session: OpenPage, app: OpenPage, projectId: string | null) {
  if (session.kind !== "session" || (app.kind !== "window" && app.kind !== "system")) return false;
  const resource = parseSessionWorkbenchPage(app);
  if (!resource) return sessionToolTarget(app.path) === undefined;
  const id = pageSessionId(session);
  const host = session.sessionHost;
  return (
    resource.address.sessionId === id &&
    resource.address.projectId === (host?.session.projectId ?? projectId) &&
    resource.address.machineId === (host ? host.machineId : machineForSession(id))
  );
}

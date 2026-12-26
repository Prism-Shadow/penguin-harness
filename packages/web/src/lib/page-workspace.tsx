import {
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import {
  UNSAFE_DataRouterContext as RouterContext,
  matchPath,
  useLocation,
  useNavigate,
  useNavigationType,
} from "react-router";
import {
  leaveWindow,
  pathWithAt,
  windowAt,
  windowInFront,
  windowOfPath,
} from "./app-window-address";
import { parseSessionWorkbenchPage } from "./session-workbenches";
import { closeApp, useRunningAppRecords } from "./running-apps";
import { useSystemApps, systemAppFullPage } from "./system-apps";
import { localizedText } from "./skill-use";
import { S } from "./strings";
import { useLocale } from "../state/locale";
import { useAuth } from "../state/auth";
import { useProject } from "../state/project";
import { useSessionsStore, useSessionTitle } from "../state/sessions";
import { endTyping, holdsKey } from "@prismshadow/penguin-library-session/web/chat/type-ahead";
import { cameAfterDelete } from "@prismshadow/penguin-library-session/web/lib/leaving-session";
import {
  addressIsAhead,
  askForPages,
  goAhead,
  holdWhatIsTyped,
  pagesArrived,
  pagesAsked,
  pagesSettled,
} from "./page-asked";
import {
  closePage,
  emptyLayout,
  reorderPage,
  visitPage,
  type OpenPage,
  type PageLayout,
  pageSessionId,
  scopedChatId,
} from "./page-layout";

import {
  panelHost,
  sessionAppPair,
  sessionToolTarget,
  contextualDockPage,
  dockPageKey,
  dockPageId,
} from "./session-app-dock";
import { confirmClose, endWhenAllowed } from "./dock-close-guard";
import { commandKeyHeld } from "./shortcuts/mod-held";
import { returnToHostEntry } from "./host-history";

import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { getSession } from "../api/endpoints";
import { focusSessionMachine, machineForSession } from "./session-machines";
import { readsSession } from "./session-page";
import { toastApiError } from "./toast-api-error";
import {
  PageWorkspaceContext as Context,
  setLatestPageWorkspace,
  type PageAskedBy,
  type SessionLocation,
  type Workspace,
} from "./page-workspace-context";

/** The docks a conversation's page uses: its own, or its window's (dock-scope.tsx). */
const dockOwner = (page: OpenPage) =>
  page.id.startsWith("scoped-chat:") ? page.id : pageSessionId(page);

/** What an address says of the conversation its page is docked beside. */
const DOCK_PARAMS = ["beside", "fromCatalog", "besideMachine", "besideProject"];

/** Keys that do nothing by themselves. */
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Fn"]);
/** Where a key is the element's own, whatever page is on screen. */
const TAKES_KEYS =
  "input, textarea, select, iframe, [contenteditable], [role=dialog], [role=alertdialog], [role=menu], [role=listbox]";

/** The conversation an address names: its own, or the one its page stands beside. */
function addressedSession({ pathname, search }: { pathname: string; search: string }) {
  const own = matchPath("/chat/:sessionId", pathname)?.params.sessionId;
  return (
    own ?? new URLSearchParams(search).get("beside") ?? sessionToolTarget(pathname + search) ?? null
  );
}

type DockPosition = NonNullable<PageAskedBy["to"]>;
interface DockOperations {
  clearDockPages(): void;
  closeDockPage(key: string): void;
  dockActiveKey(position: DockPosition): string | null;
  /** What a page's tab in a conversation's docks (or its window's, by page id) kept of the page. */
  keptDockPage(key: string, owner: string): { title: string } | null;
  /** The user asked for this page: its pairing brings the dock forward even if put away. */
  isDockVisible(position: DockPosition): boolean;
  revealDockPage(
    key: string,
    asker?: { to?: DockPosition | undefined; beside?: string | undefined },
  ): void;
  showDockPage(key: string, to?: DockPosition): void;
  tabHome(key: string): DockPosition | null;
}

export function PageWorkspace({ children, dock }: { children?: ReactNode; dock: DockOperations }) {
  const { clearDockPages, closeDockPage, dockActiveKey, isDockVisible } = dock;
  const { keptDockPage, revealDockPage, showDockPage, tabHome } = dock;
  const userId = useAuth().user?.userId ?? null;
  const projectId = useProject().currentProject?.projectId ?? null;
  const location = useLocation();
  const navigate = useNavigate();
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
  const sessionsStore = useSessionsStore();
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
  const [arranged, setLayout] = useState<PageLayout>(() =>
    current ? visitPage(emptyLayout, current) : emptyLayout,
  );
  // The next conversation was pressed while this one was still being prepared: it is not shown on
  // the way there, and nothing more is rendered for it. What is on screen stands until the next.
  const prepared = useRef(new WeakSet<PageLayout>());
  const onScreen = useRef(arranged);
  const passedBy =
    prepared.current.has(arranged) && current !== null && !arranged.visible.includes(current.id);
  const layout = passedBy ? onScreen.current : arranged;
  // Attachments belong to the open window. An ordinary navigation to another Session
  // can restore its own app without transferring this Session's right-hand tab.
  // A global visit can open the same catalog or app in another folder or without
  // its dock metadata. Keep the address and ownership attached to this conversation.
  const bySession = useRef(new Map<string, OpenPage>());
  const byApp = useRef(new Map<string, { session: OpenPage; app: OpenPage }>());
  const readNumber = useRef(0);
  // The arrangement last asked for: a conversation in it may still be on its way to the screen.
  const ref = useRef(arranged);
  const publish = useCallback((next: PageLayout) => {
    ref.current = next;
    askForPages(null);
    setLayout(next);
  }, []);
  /** The same for a conversation or App Center: rendered in small pieces while the page on screen
   * stands, it takes its place in one frame, whole. The page on screen has been left already. */
  const prepare = useCallback((next: PageLayout) => {
    ref.current = next;
    prepared.current.add(next);
    askForPages(next);
    startTransition(() => setLayout(next));
  }, []);
  useLayoutEffect(() => {
    onScreen.current = layout;
    if (layout === ref.current) pagesArrived(layout);
  }, [layout]);
  useEffect(pagesSettled, [layout]);
  // The router has a new address at once, and React renders it in a transition: a page that is not
  // of that address has been left already.
  const router = useContext(RouterContext)?.router;
  const shownKey = useRef(location.key);
  const followed = useRef<string | undefined>(location.key);
  const follow = useCallback(() => {
    const to = router?.state.location;
    const session = to ? addressedSession(to) : null;
    goAhead(!to || to.key === shownKey.current ? null : { session }, cameAfterDelete(to?.state));
    // Only the conversation that is addressed now may have the keyboard before it is there. The
    // router also reports what is no new address. One that an unsaved form holds back ends it too.
    const { blockers = new Map() } = router?.state ?? {};
    const isHeldBack = [...blockers.values()].some(({ state }) => state === "blocked");
    if (to && (to.key !== followed.current || isHeldBack)) endTyping((id) => id !== session);
    followed.current = to?.key;
    holdWhatIsTyped();
  }, [router]);
  useLayoutEffect(() => router?.subscribe(follow), [router, follow]);
  // A key pressed while a conversation is being prepared is meant for that one: it is brought at
  // once, and then the key does what it does there. A key held down steps on through the
  // conversations, and waits for none of them; neither does a letter, which the box that stands in
  // for the conversation's takes (type-ahead.ts). Before that, while not even the address is rendered,
  // a key that no element takes for itself would act on the page that was left: it does nothing.
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { key, repeat } = event;
      if (MODIFIERS.has(key)) return;
      if (addressIsAhead()) {
        const holder = document.activeElement;
        if (commandKeyHeld(event) || holder?.closest(TAKES_KEYS)) return;
        // A focused button or row keeps what moves on from it and what presses it.
        const free = holder === null || holder === document.body;
        if (!free && key !== "Escape" && (key.length > 1 || key === " ")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      const next = pagesAsked();
      if (next === null || repeat || holdsKey(event)) return;
      flushSync(() => setLayout(next));
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      askForPages(null);
      goAhead(null);
    };
  }, []);
  // Selecting a tab goes through the same leave guard as an ordinary link. Keep its
  // arrangement and any window to close pending until that history entry really arrives.
  const pending = useRef<{ to: string; token: number; layout: PageLayout; closed?: string } | null>(
    null,
  );
  const ticket = useRef(0);
  // Reset the page records when identity changes without remounting the application shell.
  // Shell dialogs and non-workspace routes own their focus and Project-scoped URL filters.
  const [lifetime, setLifetime] = useState({ userId, projectId, scope: 0, accountScope: 0 });
  if (lifetime.userId !== userId || lifetime.projectId !== projectId) {
    const accountChanged = lifetime.userId !== null && lifetime.userId !== userId;
    const changed =
      accountChanged || (lifetime.projectId !== null && lifetime.projectId !== projectId);
    setLifetime({
      userId,
      projectId,
      scope: lifetime.scope + Number(changed),
      accountScope: lifetime.accountScope + Number(accountChanged),
    });
    if (changed) {
      pending.current = null;
      bySession.current.clear();
      byApp.current.clear();
      hosts.current.clear();
      resourceOwners.current.clear();
      readNumber.current++;
      ref.current = current ? visitPage(emptyLayout, current) : emptyLayout;
      setLayout(ref.current);
    }
  }
  const lastScope = useRef(lifetime.scope);
  // Another account finds none of this one's pages. Another Project leaves each conversation its
  // tabs: they come back with it, as after a reload.
  const lastAccount = useRef(lifetime.accountScope);
  useLayoutEffect(() => {
    lastScope.current = lifetime.scope;
    if (lastAccount.current === lifetime.accountScope) return;
    lastAccount.current = lifetime.accountScope;
    clearDockPages();
  }, [lifetime.scope, lifetime.accountScope]);
  const currentId = current?.id;
  const title = current?.title;
  // A system app is drawn by the app's own routes: an address of the same app reached in full screen
  // (a tab, a detail) stays in it, and gets the state that says so. An entry full screen was left
  // from is over: Back and Forward show the app in its place.
  const cameBy = useNavigationType();
  const native = useRef<{ id: string; returnTo: string; entries: Set<string> } | null>(null);
  const ended = useRef(new Set<string>());
  const saysNative =
    current?.kind === "system" &&
    location.state?.nativeAppFullScreen === current.id &&
    !ended.current.has(location.key);
  const movedInside =
    current?.kind === "system" &&
    !saysNative &&
    cameBy !== "POP" &&
    native.current?.id === current.id;
  const nativeFullScreen = saysNative || movedInside;
  const fullScreenFrom: string = movedInside
    ? native.current!.returnTo
    : (location.state?.returnTo ?? contentPath);
  useLayoutEffect(() => {
    if (!nativeFullScreen || !currentId) {
      native.current = null;
      return;
    }
    const entries = native.current?.id === currentId ? native.current.entries : new Set<string>();
    native.current = {
      id: currentId,
      returnTo: fullScreenFrom,
      entries: entries.add(location.key),
    };
    if (!movedInside) return;
    const state = {
      ...location.state,
      nativeAppFullScreen: currentId,
      returnTo: fullScreenFrom,
    };
    void navigate(path, { replace: true, state });
  }, [location.key, nativeFullScreen]);
  // Come back to, an entry that is over stops saying it: a reload there, and Settings opened from it,
  // lead to the app in its place too.
  useLayoutEffect(() => {
    if (!ended.current.has(location.key)) return;
    const { nativeAppFullScreen: _, returnTo: __, ...state } = location.state ?? {};
    void navigate(path, { replace: true, state });
  }, [location.key]);
  const windowFullScreen =
    current?.kind === "window" && location.state?.windowFullScreen === current.id;
  // Whether the page on screen is one of the arrangement, and can stand until the next is ready. One
  // outside it (Agents, Settings) goes with its address.
  const canStand = useRef(false);
  useLayoutEffect(() => {
    // The address, and with it the sidebar's row, has changed already.
    const stands = canStand.current;
    canStand.current = current !== null;
    const inPieces = current?.kind === "session" || current?.kind === "catalog";
    const show = (next: PageLayout) =>
      stands && inPieces && next !== layout ? prepare(next) : publish(next);
    const request = pending.current;
    const arrived =
      request?.to === path &&
      (request.token === 0 || location.state?.workspaceRequest === request.token);
    if (arrived && request) {
      pending.current = null;
      if (request.closed) closeApp(request.closed);
      show(
        sessionAppPair(request.layout)
          ? request.layout
          : current
            ? visitPage(request.layout, current)
            : request.layout,
      );
    } else if (current) {
      let next = visitPage(ref.current, current);
      const knownHost = hosts.current.get(current.id);
      const matchingToolHost =
        !toolSession ||
        (knownHost &&
          pageSessionId(knownHost) === beside &&
          (fromCatalog || toolSession === beside));
      if (
        beside &&
        current.kind !== "session" &&
        (fromCatalog || current.kind !== "catalog") &&
        matchingToolHost
      ) {
        const session = sessionAt(beside, current.id);
        next = paired(next, session, current);
      } else if (current.kind === "session") {
        const attached = bySession.current.get(current.id);
        if (attached) next = paired(next, current, attached);
      } else if (!nativeFullScreen && !windowFullScreen && !toolSession) {
        byApp.current.delete(current.id);
      }
      show(next);
    }
    // What is asked for now takes over from the address: a page that was left stays left.
    shownKey.current = location.key;
    follow();
  }, [path, location.key, currentId, title, publish, prepare, follow]);
  /** The address of an arrangement: its page in front, which names the conversation it is beside. */
  function addressOf(next: PageLayout): string {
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
  function go(next: PageLayout, replace = false, closed?: string) {
    const pair = sessionAppPair(next);
    const to = addressOf(next);
    if (path === to) {
      if (closed) closeApp(closed);
      publish(next);
      return;
    }
    const token = ++ticket.current;
    pending.current = { to, token, layout: next, ...(closed ? { closed } : {}) };
    const maximizeTool = pair && location.state?.fullScreenSessionTool === pair.app.id;
    void navigate(to, {
      replace,
      state: {
        workspaceRequest: token,
        ...(maximizeTool && { fullScreenSessionTool: pair.app.id }),
      },
    });
  }
  function pageForDrag(id: string): OpenPage | undefined {
    const open = ref.current.pages.find((page) => page.id === id);
    if (open) return open;
    const storeState = sessionsStore?.getState();
    const list = storeState && storeState.projectId === projectId ? storeState.sessions : [];
    const session = list.find((row) => "chat:" + row.sessionId === id);
    if (session)
      return {
        id,
        kind: "session",
        title: session.title ?? S.chat.defaultSessionTitle,
        path: "/chat/" + encodeURIComponent(session.sessionId),
      };
  }
  function sessionAt(id: string, appId: string): OpenPage {
    const known = hosts.current.get(appId);
    if (
      known &&
      pageSessionId(known) === id &&
      (!dockProject ||
        (known.sessionHost?.session.projectId === dockProject &&
          (known.sessionHost.machineId ?? "") === hostMachine))
    )
      return known;
    const path = "/chat/" + encodeURIComponent(id);
    // Coming back from a reload, the conversation whose docks hold the page is the one it was beside.
    const kept = keptDockPage(dockPageKey(appId), id) !== null;
    if (!kept && fromCatalog && dockProject && hostMachine !== null) {
      const key = scopedChatId(dockProject, hostMachine || null, id);
      return (
        pageForDrag(key) ?? {
          id: key,
          kind: "session",
          title: S.chat.defaultSessionTitle,
          path: path + "?" + new URLSearchParams({ project: dockProject, machine: hostMachine }),
        }
      );
    }
    return (
      pageForDrag("chat:" + id) ?? {
        id: "chat:" + id,
        kind: "session",
        title: S.chat.defaultSessionTitle,
        path,
      }
    );
  }
  function paired(base: PageLayout, session: OpenPage, app: OpenPage): PageLayout {
    if (app.kind !== "catalog") byApp.current.set(app.id, { session, app });
    const visited = visitPage(visitPage(base, session), app);
    return {
      ...visited,
      visible: [session.id, app.id],
      focus: app.id,
    };
  }
  const pair = sessionAppPair(layout);
  useLayoutEffect(() => {
    if (pair) {
      for (const [id, attached] of bySession.current)
        if (attached.id === pair.app.id && id !== pair.session.id) bySession.current.delete(id);
      bySession.current.set(pair.session.id, pair.app);
      if (pair.app.kind !== "catalog")
        byApp.current.set(pair.app.id, { session: pair.session, app: pair.app });
    }
  }, [pair?.session.id, pair?.app]);
  const owner = pair?.session.sessionHost;
  useLayoutEffect(() => {
    if (owner) return focusSessionMachine(owner.session.sessionId, owner.machineId);
  }, [owner]);

  function openBesideSession(
    id: string,
    page: OpenPage,
    source?: SessionLocation,
    { returning = false, to, from }: PageAskedBy & { returning?: boolean } = {},
  ) {
    const target = sessionToolTarget(page.path);
    const reveal = () =>
      revealDockPage(dockPageKey(page.id), { to, beside: from && dockPageKey(from) });
    if (target === null && !page.catalogDock) {
      go(visitPage(ref.current, page));
      return;
    }
    if (
      !id ||
      page.kind === "session" ||
      (page.kind === "catalog" && !page.catalogDock) ||
      (!page.resourceHost && target != null && target !== id)
    )
      return;
    // A directory opened from a conversation selects the resource owner, while its
    // original conversation keeps the composer, transcript and physical dock.
    const catalogSession =
      fromCatalog &&
      target &&
      source?.session &&
      (pair?.app.catalogDock && sessionToolTarget(pair.app.path) === null
        ? pair.session
        : currentId === page.id && beside
          ? sessionAt(beside, page.id)
          : undefined);
    if (
      catalogSession &&
      source?.session &&
      source.projectId === projectId &&
      source.session.projectId === projectId &&
      source.session.sessionId === target
    ) {
      const resource = {
        session: source.session,
        machineId: source.machineId,
        isolatedDraft: true,
      };
      resourceOwners.current.set(page.id, resource);
      hosts.current.set(page.id, catalogSession);
      reveal();
      go(
        paired(ref.current, catalogSession, { ...page, catalogDock: true, resourceHost: resource }),
        currentId === page.id,
      );
      return;
    }
    const sequence = ++readNumber.current;
    function attach(session: OpenPage) {
      if (!returning) reveal();
      if (source || session.sessionHost) {
        hosts.current.set(page.id, session);
        hosts.current.set(session.id, session);
      }
      if (!returning && pair?.app.id === page.id && pair.session.id === session.id)
        showDockPage(dockPageKey(page.id), to);
      go(paired(ref.current, session, page), target === id && currentId === page.id);
    }
    const ordinary = pageForDrag("chat:" + id);
    const here = pair?.session ?? (current?.kind === "session" ? current : undefined);
    const shownHere = here && pageSessionId(here) === id ? here : undefined;
    // The tab came back with this very conversation after a reload; nothing has opened it since.
    const kept = !!shownHere && !!keptDockPage(dockPageKey(page.id), dockOwner(shownHere));
    const path = "/chat/" + encodeURIComponent(id);
    if (!source) {
      if (target && !kept && !hosts.current.has(page.id)) {
        reveal();
        go(visitPage(ref.current, page));
        return;
      }
      attach(
        hosts.current.get(page.id) ??
          shownHere ??
          ordinary ?? {
            id: "chat:" + id,
            kind: "session",
            title: S.chat.defaultSessionTitle,
            path,
          },
      );
      return;
    }
    if (source.projectId !== projectId) return;
    const address = window.location.href;
    const scope = lastScope.current;
    const requested = source;
    function verified(session: SessionInfo) {
      if (
        sequence !== readNumber.current ||
        scope !== lastScope.current ||
        window.location.href !== address ||
        session.sessionId !== id ||
        session.projectId !== requested.projectId
      )
        return;
      // A conversation on screen asked for the tool (its dock's "+", its launcher, its
      // Shortcuts), so the tool docks beside that very page. Another page of the same Session,
      // such as the machine-qualified one a reload on a tool's address leaves behind, would
      // otherwise take the tool and come on screen in its place, with a dock of its own.
      const shown = ref.current.pages.find(
        (p) =>
          ref.current.visible.includes(p.id) &&
          readsSession(p, id, requested.projectId, requested.machineId),
      );
      const existing =
        shown ??
        ref.current.pages.find(
          (p) =>
            p.sessionHost?.session.sessionId === id &&
            p.sessionHost.machineId === requested.machineId,
        );
      const ordinaryInView =
        ordinary &&
        currentId === ordinary.id &&
        ref.current.visible.includes(ordinary.id) &&
        machineForSession(id) === requested.machineId;
      // After a reload on the tool's address, its tab says which page of the Session it was beside.
      const ordinaryKept = !existing && keptDockPage(dockPageKey(page.id), id) !== null;
      const isolatedDraft = existing
        ? (existing.sessionHost?.isolatedDraft ?? existing.id !== "chat:" + id)
        : !ordinaryInView && !ordinaryKept;
      attach({
        id:
          existing?.id ??
          (!isolatedDraft
            ? "chat:" + id
            : scopedChatId(requested.projectId, requested.machineId, id)),
        kind: "session",
        path: isolatedDraft
          ? path +
            "?" +
            new URLSearchParams({
              project: requested.projectId,
              machine: requested.machineId ?? "",
            })
          : path,
        title: session.title ?? S.chat.defaultSessionTitle,
        sessionHost: { session, machineId: requested.machineId, isolatedDraft },
      });
    }
    if (source.session) verified(source.session);
    else
      void getSession(id, source.machineId)
        .then(({ session }) => verified(session))
        .catch((error: unknown) => {
          if (
            sequence === readNumber.current &&
            scope === lastScope.current &&
            window.location.href === address
          )
            toastApiError(error);
        });
  }
  /** A page as it was docked: with the address and ownership it had beside its conversation. */
  const asDocked = (page: OpenPage) =>
    byApp.current.get(page.id)?.app ??
    (page.kind === "catalog" ? { ...page, catalogDock: true } : page);
  function resumeDockedPage(page: OpenPage) {
    const host = panelHost(layout);
    if (!host) return;
    const next = paired(ref.current, host, page);
    // An app starts from its window's address; the other pages are drawn where they are.
    if (page.kind === "window") go(next, true);
    else publish(pair ? { ...ref.current, pages: next.pages } : next);
  }
  const focus = (page: OpenPage) => {
    // Alone on screen, it only comes before the conversation it is beside: an address of the two
    // would end the full screen.
    if ((windowFullScreen || nativeFullScreen) && page.id === currentId) {
      publish({ ...ref.current, focus: page.id });
      return;
    }
    if (pair && pair.app.id === page.id && pair.app.catalogDock) {
      showDockPage(dockPageKey(page.id));
      return;
    }
    if (pair && pair.app.id === page.id) {
      openBesideSession(pageSessionId(pair.session), page);
      return;
    }
    if (pair && pair.session.id === page.id) {
      publish({ ...ref.current, focus: page.id });
      return;
    }
    // The page of the conversation's other panel: the address names this one now, in place of the
    // other. Both stay on screen, so there is nothing for Back to return to.
    const host = panelHost(layout);
    if (host && page.kind !== "session" && tabHome(dockPageKey(page.id)) !== null) {
      go(paired(ref.current, host, asDocked(page)), true);
      return;
    }
    if (page.kind === "session" && pair && pair.session.id !== page.id) {
      const attached = bySession.current.get(page.id);
      if (attached) {
        go(paired(ref.current, page, attached));
        return;
      }
      go(visitPage(ref.current, page));
      return;
    }
    go(visitPage(ref.current, page));
  };
  const resumeDraft = () => {
    const draft = ref.current.pages.find((page) => page.id === "chat:new");
    if (!draft || currentId === draft.id) return false;
    focus(draft);
    return true;
  };
  const dismiss = (id: string, keepOpen: boolean) => {
    const before = ref.current;
    const page = before.pages.find((entry) => entry.id === id);
    if (!page) return;
    const closed = !keepOpen && page.kind === "window" ? id.slice(4) : undefined;
    const removed = closePage(before, id);
    let next = keepOpen
      ? {
          ...removed,
          pages: before.pages,
          recent: before.recent,
          minimized: [...before.minimized, id],
        }
      : removed;
    const pair = sessionAppPair(before);
    const stood = tabHome(dockPageKey(id)) ?? "right";
    if (page.kind !== "session") {
      // Closed, minimized or gone, the page leaves the dock it was shown in open, as a closed
      // panel tab does: on the next tab, or on the start page when it was the last.
      closeDockPage(dockPageKey(id));
      if (!keepOpen) byApp.current.delete(id);
      for (const [sid, attached] of bySession.current)
        if (attached.id === id) bySession.current.delete(sid);
    }
    if (pair && pair.app.id === id) {
      // The next page of its own panel comes forward, else the one its other panel shows.
      const pageIn = (position: DockPosition) => {
        const active = dockPageId(dockActiveKey(position) ?? "");
        return next.pages.find((p) => p.id === active);
      };
      const other = stood === "right" ? "bottom" : "right";
      const found = pageIn(stood) ?? (isDockVisible(other) ? pageIn(other) : undefined);
      next = found
        ? paired(next, pair.session, asDocked(found))
        : { ...next, visible: [pair.session.id], focus: pair.session.id };
      go(next, true, closed);
      return;
    }
    // A workspace restore owns its return layout. Only an App Center launch or direct
    // window address should traverse the launcher's host history when dismissed.
    if (
      currentId === id &&
      page.kind === "window" &&
      location.state?.workspaceRequest == null &&
      before.visible.length === 1 &&
      (keepOpen ||
        !next.focus ||
        next.pages.find((item) => item.id === next.focus)?.path ===
          (location.state?.returnTo ?? "/apps"))
    ) {
      const to =
        location.state?.returnTo ??
        next.pages.find((item) => item.id === next.focus)?.path ??
        "/apps";
      pending.current = { to, token: 0, layout: next, ...(closed ? { closed } : {}) };
      leaveWindow(navigate, location);
    } else if (currentId === id) go(next, true, closed);
    else {
      if (closed) closeApp(closed);
      publish(next);
    }
  };
  /**
   * Where the page stands once full screen is left: where it stands now, or, for one that is not on
   * screen (its row in the sidebar, its tile in the App Center), where opening it puts it. So the
   * way out always leads to the page.
   */
  function placeOf(page: OpenPage, listed: boolean): string {
    if (currentId === page.id || pair?.app.id === page.id) return path;
    const docked = byApp.current.get(page.id);
    if (docked) {
      const session =
        ref.current.pages.find((entry) => entry.id === docked.session.id) ?? docked.session;
      revealDockPage(dockPageKey(page.id));
      const app = { ...docked.app, path: page.path, title: page.title };
      return addressOf(paired(ref.current, session, app));
    }
    const host = listed ? panelHost(layout) : null;
    if (!host) return page.path;
    hosts.current.set(page.id, host);
    revealDockPage(dockPageKey(page.id), { beside: dockPageKey(catalog.id) });
    return addressOf(paired(ref.current, host, { ...page, catalogDock: true }));
  }
  function fullScreen(page: OpenPage, listed?: string) {
    if (contextualDockPage(page.path)) {
      void navigate(page.path, {
        state: { fullScreenSessionTool: page.id },
        viewTransition: true,
      });
      return;
    }
    // Going full screen keeps the page and drops the shell around it: the theme's page
    // transition plays it (web-app/page-transitions.ts), and the way back plays it in reverse.
    if (page.kind === "system") {
      void navigate(page.path, {
        state: { nativeAppFullScreen: page.id, returnTo: placeOf(page, false) },
        viewTransition: true,
      });
      return;
    }
    const record = apps.find((entry) => "app:" + entry.key === page.id);
    if (!record && listed === undefined) return;
    // Either kind of app opens its full page where its window's page is.
    const at = windowAt(new URL(page.path, window.location.origin));
    const target =
      record === undefined
        ? listed!
        : record.shortcut.system?.frame !== undefined
          ? systemAppFullPage(record.projectId, record.shortcut.workbenchId, at)
          : pathWithAt(record.selectedPath ?? record.shortcut.path, at);
    // The app's window stays as it is, with all that runs in it, and fills the shell; the address
    // bar and a separately opened link use the workbench's standalone route.
    void navigate(currentId === page.id ? path : page.path, {
      mask: target,
      state: { windowFullScreen: page.id, returnTo: placeOf(page, listed !== undefined) },
      viewTransition: true,
    });
  }
  /** Leaves full screen for the page's place, at what it shows by now. */
  function leaveFullScreen() {
    const back: string = location.state?.returnTo ?? contentPath;
    let to = back;
    if (nativeFullScreen && current) {
      for (const key of native.current?.entries ?? []) ended.current.add(key);
      native.current = null;
      const url = new URL(back, window.location.origin);
      const system = systems.find((entry) => "app:system_agent/" + entry.key === current.id);
      if (system && matchPath({ path: system.path, end: false }, url.pathname)) {
        const inside = new URL(contentPath, window.location.origin);
        for (const key of DOCK_PARAMS) {
          const value = url.searchParams.get(key);
          if (value !== null) inside.searchParams.set(key, value);
        }
        to = inside.pathname + inside.search + inside.hash;
      }
    } else if (windowOfPath(back) === win) to = pathWithAt(back, windowAt(location));
    returnToHostEntry(navigate, to);
  }
  // A conversation row still owns its draft, including files staged only in its composer.
  // Closing its view takes it out of the pane while the row can reopen that same composer.
  const close = (id: string) => {
    const page = ref.current.pages.find((entry) => entry.id === id);
    if (!page) return;
    if (contextualDockPage(page.path)) {
      const lifetime = lastScope.current;
      void confirmClose([dockPageKey(id)]).then((allowed) => {
        if (allowed && lastScope.current === lifetime) dismiss(id, false);
      });
    } else if (page.kind === "session") dismiss(id, true);
    else endWhenAllowed(dockPageKey(id), () => dismiss(id, false));
  };
  const openPage = (page: OpenPage) => {
    const docked = byApp.current.get(page.id);
    if (docked) {
      const session =
        ref.current.pages.find((entry) => entry.id === docked.session.id) ?? docked.session;
      const app = { ...docked.app, path: page.path, title: page.title };
      revealDockPage(dockPageKey(page.id));
      if (pair?.app.id === page.id && pair.session.id === session.id)
        showDockPage(dockPageKey(page.id));
      go(paired(ref.current, session, app));
      return;
    }
    // A bound tool renders in its authorized Session's dock. Its canonical address
    // resolves that scope even when another Session or resource currently has focus.
    const tool = contextualDockPage(page.path);
    if (tool) {
      revealDockPage(dockPageKey(tool.id));
      void navigate(page.path);
      return;
    }
    go(visitPage(ref.current, page));
  };
  const reorder = (id: string, beside: string, after: boolean) =>
    publish(reorderPage(ref.current, id, beside, after));
  const openAppCenterBesideSession = (id: string, source?: SessionLocation, asked?: PageAskedBy) =>
    openBesideSession(id, { ...catalog, catalogDock: true }, source, asked);
  function openFromAppCenter(page: OpenPage, replace = false) {
    // App Center is on screen here: over the conversation's panel, or alone in the page area.
    const host = panelHost(layout);
    if (!host) return false;
    hosts.current.set(page.id, host);
    revealDockPage(dockPageKey(page.id), { beside: dockPageKey(catalog.id) });
    go(paired(ref.current, host, { ...page, catalogDock: true }), replace);
    return true;
  }
  function canDockRunningApp(session: OpenPage, app: OpenPage) {
    if (session.kind !== "session" || (app.kind !== "window" && app.kind !== "system"))
      return false;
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
  const separate = (page: OpenPage) => {
    window.open(page.path, "_blank", "noopener");
  };
  const value: Workspace = {
    address: path,
    layout,
    scope: lifetime.scope,
    accountScope: lifetime.accountScope,
    current,
    pageForDrag,
    resumeDraft,
    openBesideSession,
    resumeDockedPage,
    focus,
    openPage,
    canDockRunningApp,
    dockRunningApp: (session, app) => {
      if (!canDockRunningApp(session, app)) return;
      if (session.sessionHost) {
        hosts.current.set(app.id, session);
        hosts.current.set(session.id, session);
      }
      // The drop's outline showed the right dock, so that is where the app goes.
      revealDockPage(dockPageKey(app.id), { to: "right" });
      // The pair outlives its tab going out of sight: the dock hidden, or another tab
      // chosen. Docking the same app again changes no address, so show its tab here.
      if (pair?.app.id === app.id && pair.session.id === session.id)
        showDockPage(dockPageKey(app.id), "right");
      go(paired(ref.current, session, app));
    },
    close,
    fullScreen,
    ...(windowFullScreen || nativeFullScreen ? { exitFullScreen: leaveFullScreen } : {}),
    reorder,
    openAppCenterBesideSession,
    openFromAppCenter,
    separate,
  };
  setLatestPageWorkspace(value);
  useLayoutEffect(() => {
    setLatestPageWorkspace(value);
    return () => setLatestPageWorkspace(null);
  });
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

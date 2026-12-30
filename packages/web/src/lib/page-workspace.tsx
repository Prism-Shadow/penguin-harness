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
import {
  UNSAFE_DataRouterContext as RouterContext,
  matchPath,
  useLocation,
  useNavigate,
} from "react-router";
import { leaveWindow, pathWithAt, windowAt, windowOfPath } from "./app-window-address";
import { closeApp } from "./running-apps";
import { systemAppFullPage } from "./system-apps";
import { S } from "./strings";
import { useAuth } from "../state/auth";
import { useProject } from "../state/project";
import { useSessionsStore } from "../state/sessions";
import { endTyping } from "@prismshadow/penguin-library-session/web/chat/type-ahead";
import { cameAfterDelete } from "@prismshadow/penguin-library-session/web/lib/leaving-session";
import { askForPages, goAhead, holdWhatIsTyped, pagesArrived, pagesSettled } from "./page-asked";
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
import { returnToHostEntry } from "./host-history";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { getSession } from "../api/endpoints";
import { focusSessionMachine, machineForSession } from "./session-machines";
import { parseSessionWorkbenchPage } from "./session-workbenches";
import { readsSession } from "./session-page";
import { toastApiError } from "./toast-api-error";
import {
  PageWorkspaceContext as Context,
  setLatestPageWorkspace,
  type PageAskedBy,
  type SessionLocation,
  type Workspace,
} from "./page-workspace-context";
import {
  DOCK_PARAMS,
  addressOf,
  addressedSession,
  canDockRunningApp,
  useAddressedPage,
} from "./page-address";
import { useNativeFullScreen } from "./page-full-screen";
import { useKeysWhileAhead } from "./page-keys-ahead";

/** The docks a conversation's page uses: its own, or its window's (dock-scope.tsx). */
const dockOwner = (page: OpenPage) =>
  page.id.startsWith("scoped-chat:") ? page.id : pageSessionId(page);

type DockPosition = NonNullable<PageAskedBy["to"]>;
interface DockOperations {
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
  const { closeDockPage, dockActiveKey, isDockVisible, keptDockPage } = dock;
  const { revealDockPage, showDockPage, tabHome } = dock;
  const userId = useAuth().user?.userId ?? null;
  const projectId = useProject().currentProject?.projectId ?? null;
  const location = useLocation();
  const navigate = useNavigate();
  const {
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
    hosts,
    resourceOwners,
    current,
  } = useAddressedPage(keptDockPage);
  const sessionsStore = useSessionsStore();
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
  useKeysWhileAhead(setLayout);
  // Selecting a tab goes through the same leave guard as an ordinary link. Keep its
  // arrangement and any window to close pending until that history entry really arrives.
  const pending = useRef<{ to: string; token: number; layout: PageLayout; closed?: string } | null>(
    null,
  );
  const ticket = useRef(0);
  // Reset the page records when identity changes without remounting the application shell.
  // Shell dialogs and non-workspace routes own their focus and Project-scoped URL filters.
  const [lifetime, setLifetime] = useState({ userId, projectId, scope: 0, accountScope: 0 });
  // A page in a panel names the conversation it stands beside. One of another Project has neither
  // here: the change of Project ends at this one's chat, as it does from a conversation alone.
  const addressProject =
    dockProject ?? parseSessionWorkbenchPage({ path: contentPath })?.address.projectId;
  const strays = beside !== null && beside !== undefined && addressProject !== projectId;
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
      ref.current = current && !strays ? visitPage(emptyLayout, current) : emptyLayout;
      setLayout(ref.current);
    }
  }
  const lastScope = useRef(lifetime.scope);
  // The tabs in the docks are the dock's own: another Project leaves each conversation its tabs,
  // and another account finds none of the pages in them (`setDockUser`).
  useLayoutEffect(() => {
    const changed = lastScope.current !== lifetime.scope;
    lastScope.current = lifetime.scope;
    if (changed && strays) void navigate("/chat", { replace: true });
  }, [lifetime.scope]);
  const currentId = current?.id;
  const title = current?.title;
  const { nativeFullScreen, endNativeFullScreen } = useNativeFullScreen(current, path, contentPath);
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
  function go(next: PageLayout, replace = false, closed?: string) {
    const pair = sessionAppPair(next);
    const to = addressOf(next, currentId);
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
    if (pair) {
      // It stands in the conversation's other panel: the address and the focus stay where they are.
      if (page.kind !== "catalog") byApp.current.set(page.id, { session: pair.session, app: page });
      publish({ ...ref.current, pages: visitPage(ref.current, page).pages });
      return;
    }
    if (current?.kind !== "session") return;
    const next = paired(ref.current, current, page);
    // An app starts from its window's address; the other pages are drawn where they are.
    if (page.kind === "window") go(next, true);
    else publish(next);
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
      return addressOf(paired(ref.current, session, app), currentId);
    }
    const host = listed ? panelHost(layout) : null;
    if (!host) return page.path;
    hosts.current.set(page.id, host);
    revealDockPage(dockPageKey(page.id), { beside: dockPageKey(catalog.id) });
    return addressOf(paired(ref.current, host, { ...page, catalogDock: true }), currentId);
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
      endNativeFullScreen();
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
    canDockRunningApp: (session, app) => canDockRunningApp(session, app, projectId),
    dockRunningApp: (session, app) => {
      if (!canDockRunningApp(session, app, projectId)) return;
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

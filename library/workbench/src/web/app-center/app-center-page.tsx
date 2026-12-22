/**
 * The App Center (/apps): the Project's home screen. The system Agent's system apps come first
 * (system-tiles.ts: Models, Plugins, Machines for an administrator, and the Cost Center), then one tile per workbench of the Project's Agents whose manifest asks to
 * be shown (`penguin.appCenter.show`), each the app's icon and name; the server reads them from
 * the files without loading anything, so opening this page starts no build. The grid is this
 * server's apps alone: an administrator whose Project has other machines finds theirs in the
 * "Remote machine apps" folder, the grid's last tile, which asks the machines only once it is
 * opened and lists each machine's apps under its alias (remote-apps-folder.tsx, use-app-center.ts).
 *
 * - The search box, the kit's SearchInput at the start of the header's actions (as on the Agents
 *   page), filters every app by name, in either language, folders opened in place
 *   (app-search.ts); a machine's apps join only once the remote folder has read them, and typing
 *   never asks a machine. Enter opens the first match; Esc clears the box. The page opens with the
 *   box unfocused, and typing on the grid moves the caret into it and starts the search
 *   (type-to-search.ts).
 * - The page has two sections: "Recently used", one row of the apps opened last, newest
 *   first (recent-apps.ts, recent-row.tsx), and "All apps", the grid. The first hides while
 *   searching and while empty, and the grid then stands alone without a header; the recent tiles
 *   open and offer the app rows of the menu, never moves.
 * - The "Remote machine apps" folder opens in a kit Popover beside its tile, as an arranged folder
 *   does, with one section per machine headed by its alias.
 *
 * - The arrangement is the viewer's own: they drag tiles to reorder them and onto one another to
 *   make folders, or make one from the "New folder" dialog (the header's button, the grid's
 *   menu, a tile's "Move to…"), and it is kept with their account, per Project (arrangement.ts).
 *   A new app is appended and a folder’s last member takes its original place. Restoring the default order asks first.
 * - A click (or Enter) opens the app windowed, over the grid (`?app=<agentId>/<workbenchId>`,
 *   `<machineId>:` first for a machine's); the tile's menu also opens it full screen, the full
 *   page whose exit comes back here. The window's minimize (and Back) returns to the grid with
 *   the app still running in the sidebar; a click on its tile brings back the same
 *   live window. Several apps can run at once, and they keep running while the viewer is on
 *   another page, because their windows live in a layer over the page area rather than here
 *   (app-center-windows.tsx, over the running set in lib/running-apps.ts, which other surfaces
 *   read too); only Close ends one. A system app a server module draws in an iframe opens in a
 *   window too, keyed `system_agent/<page key>`, and keeps its location inside it in the
 *   window's `at` (app-center-window.tsx); one of the Web App's own opens as its own page
 *   instead, at its own address, and the nav keeps the App Center lit there. A system app can be
 *   moved and put in folders, never removed.
 * - A folder unfolds in place from its icon (`?folder=<id>`, so Back closes it too;
 *   folder-panel.tsx). Leaving a window, a folder or the full page goes back to the host's own
 *   entry for the view beneath, however many pages the app's frame went through
 *   (lib/host-history.ts), and the focus goes back to the tile.
 * - A tile whose app is building shows a turning ring and does not open; it turns live by itself
 *   when the build ends (use-app-center.ts follows the server's workbench news).
 * - A system app with something waiting on its page wears the update dot the App Center's nav
 *   entry carries, with the same sentence, and so does a folder holding one
 *   (lib/system-app-notes.ts); the page clears it.
 * - Every tile, every folder and the grid's empty space have a context menu: right-click,
 *   Shift+F10 or the ContextMenu key, or press and hold on touch. It is also the keyboard's and
 *   touch's way to arrange the grid.
 *
 * While no Agent has an app here, the page says under the system apps what a workbench is and
 * offers to have one built; there is no manual path, so the AI button stands alone. Once there is
 * one, that button moves to the header. The system apps show even when the server's list cannot
 * be read, since the App Center is the way to their pages.
 */
import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import type { AppCenterShortcut } from "@prismshadow/penguin-library-workbench";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  DestinationGrid,
  DestinationItem,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderSecondary,
  PageHeaderTitle,
  SearchInput,
  Section,
  SectionHeader,
  SectionTitle,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import {
  CircleAlertIcon,
  EllipsisIcon,
  EyeOffIcon,
  FolderPlusIcon,
  LayoutGridIcon,
  RotateCcwIcon,
} from "lucide-react";
import {
  api,
  agentSettingsPath,
  pageSessionId,
  sessionAppPair,
  usePageWorkspace,
  APP_CENTER_PATH,
  appWindowPath,
  windowEntryState,
  WINDOW_PARAM,
  openFullPage,
  returnToHostEntry,
  launchApp,
  takeListedShortcuts,
  useRunningApps,
  localizedText,
  S,
  useSystemApps,
  useSystemAppNotes,
  toastApiError,
  useLocale,
  useProject,
  useAgentAvatarSrc,
  useAuth,
  useCoarsePointer,
  useImagesSettled,
} from "@prismshadow/penguin-web/internal";

import { AiCreateButtons, AiCreateModal } from "@prismshadow/penguin-library-agent/web/ai-create";
import type { AiExample } from "@prismshadow/penguin-library-agent/web/ai-create";

import { appTriggerId, AppTile, FolderTile, type TileMark } from "./app-tile";
import { AppWindow, WindowStack } from "../app-window";
import {
  appKeyOf,
  arrange,
  duplicateWorkbenchOwners,
  dissolveFolder,
  findItem,
  groupApps,
  isRemoteAppKey,
  layoutOf,
  keepUnseenApps,
  pruneFolderMembers,
  makeFolder,
  moveBeside,
  moveIntoFolder,
  moveToEnd,
  newFolderId,
  renameFolder,
  sameArrangement,
  takeOutOfFolder,
  type GridApp,
  type GridFolder,
  type GridItem,
  type LocatedShortcut,
} from "./arrangement";
import { BuildErrorDialog } from "./build-error-dialog";
import { DockedAppStatus } from "./docked-app-status";
import { FolderNameDialog } from "./folder-name-dialog";
import { FolderPanel } from "./folder-panel";
import { NewFolderDialog } from "./new-folder-dialog";
import { systemShortcutsOf } from "./system-tiles";
import { HiddenWorkbenchesDialog } from "./hidden-workbenches-dialog";
import { LegacyBenchmarkOffer } from "./legacy-benchmark-redirect";
import { AppMenu, FolderMenu, GridMenu, type GridActions } from "./tile-menus";
import { useTileDrag, type Drop, type Dragged } from "./tile-drag";
import { searchApps } from "./app-search";
import { useRecentApps } from "./recent-apps";
import { useTypeToSearch } from "./type-to-search";
import { RecentRow } from "./recent-row";
import { REMOTE_FOLDER_ID, RemoteAppsFolder } from "./remote-apps-folder";
import { useAppCenter } from "./use-app-center";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** The Skills a "Create with AI" conversation opens with: the visual language, then the workbench's own. */
const APP_SKILLS = ["web-design", "penguin-plugin"];

/** The query that names the open folder. */
const FOLDER_PARAM = "folder";

function aiExamples(): AiExample[] {
  return Object.entries(S.appCenter.aiCreateExamples).map(([key, ex]) => ({
    key,
    label: ex.label,
    description: ex.description,
    prompt: ex.prompt,
  }));
}

/** Whether the app opens in a window: every app but a system app drawn by a page of its own. */
const opensInWindow = (app: GridApp) =>
  app.shortcut.system === undefined || app.shortcut.system.frame !== undefined;

/** The mark a tile wears for the drop the pointer would make now. */
function markOf(drop: Drop | null, id: string): TileMark {
  if (drop === null) return null;
  if (drop.kind === "beside" && drop.targetId === id) return drop.side;
  if (drop.kind === "into" && drop.targetId === id) return "into";
  return null;
}

/** The App Center's route with `params`: the grid, an open folder, a window. */
function appCenterPath(params: URLSearchParams): string {
  return params.size ? APP_CENTER_PATH + "?" + params : APP_CENTER_PATH;
}

/**
 * The grid's section: it fills the rest of the page, whose empty space is the grid's (its menu, a
 * drop at the end). Under the recent row it is "All apps", headed by the same section header, the
 * sections' distance below it; alone on the page it needs no header to tell it apart, and a narrow
 * docked catalog keeps its first row of tiles near the top. The header comes and goes in front of
 * the grid, which keeps its place in the tree: the first app opened (it joins the recent row) must
 * not remount the grid, its open folder or the tile the focus returns to.
 */
function AllAppsSection({ titled, children }: { titled: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      {titled && (
        <SectionHeader className="mt-8">
          <SectionTitle>{S.appCenter.allApps}</SectionTitle>
        </SectionHeader>
      )}
      {children}
    </div>
  );
}

export function AppCenterPage() {
  const { currentProject, agents } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const { locale } = useLocale();
  const navigate = useNavigate();
  const workspace = usePageWorkspace();
  const pair = workspace && sessionAppPair(workspace.layout);
  const docked = pair != null && pair.app.kind === "catalog";
  const coarse = useCoarsePointer();
  const gridRoot = useRef<HTMLDivElement>(null);
  const [params, setParams] = useSearchParams();
  /** The Agent list as a value: a new array with the same Agents does not read again. */
  const agentIds = agents.map((agent) => agent.agentId).join("\n");
  const openKey = params.get(WINDOW_PARAM);
  /**
   * The machines are asked only once the viewer wants them: the "Remote machine apps" folder opened, or
   * the address naming a machine's app (a link, a reload, the sidebar bringing one back). Once
   * asked, they stay asked for the visit, so closing and reopening the folder reads nothing again.
   */
  const wantsRemote =
    params.get(FOLDER_PARAM) === REMOTE_FOLDER_ID || (openKey !== null && isRemoteAppKey(openKey));
  const [remoteAsked, setRemoteAsked] = useState(wantsRemote);
  if (wantsRemote && !remoteAsked) setRemoteAsked(true);
  const {
    local: shortcuts,
    machines,
    layout,
    error,
    reload,
    saveLayout,
    refreshMachine,
    awaitedApp,
  } = useAppCenter(projectId, agentIds, false, remoteAsked || wantsRemote);
  /** The machines' apps the page holds, as tiles: what the remote folder shows. */
  const remoteApps = useMemo(
    () =>
      machines.flatMap((machine) =>
        machine.apps.map((shortcut): GridApp => ({
          type: "app",
          id: appKeyOf(shortcut),
          shortcut,
        })),
      ),
    [machines],
  );
  const { user } = useAuth();
  const { recent, record } = useRecentApps(user?.userId ?? null, projectId);
  const [query, setQuery] = useState("");
  const searchBox = useRef<HTMLInputElement>(null);

  const [aiOpen, setAiOpen] = useState(false);
  // The open folder is the address's alone, so Back, a link and a click all agree on it; a
  // router update that React skips on the way (a Back pressed mid-transition) cannot leave a
  // second copy behind.
  const openFolderId = params.get(FOLDER_PARAM);
  /** Opening a folder from the grid adds an entry and another replaces it; closing leaves it. */
  const setOpenFolderId = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id === null) next.delete(FOLDER_PARAM);
    else next.set(FOLDER_PARAM, id);
    const path = appCenterPath(next);
    if (
      workspace?.openFromAppCenter(
        { id: "catalog", kind: "catalog", title: S.appCenter.title, path },
        openFolderId !== null,
      )
    )
      return;
    if (id === null) returnToHostEntry(navigate, path);
    else setParams(next, { replace: openFolderId !== null });
  };
  const [renaming, setRenaming] = useState<GridFolder | null>(null);
  const [errorOf, setErrorOf] = useState<GridApp | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  /** The new-folder dialog's starting pick, while it is open. */
  const [newFolderPicked, setNewFolderPicked] = useState<string[] | null>(null);

  const systemApps = useSystemApps();
  /** What waits on each system app's page, by its key: its tile's dot (lib/system-app-notes.ts). */
  const notes = useSystemAppNotes();
  /** The sentence on an app's dot: a system app's trail; a workbench has none. */
  const noteOf = (app: GridApp): string | null =>
    app.shortcut.system === undefined ? null : (notes.get(app.shortcut.workbenchId) ?? null);
  /**
   * The system apps' shortcuts, the same objects from one render to the next as the server's are:
   * a running app follows its shortcut by identity (lib/running-apps.ts `keepListedApps`).
   */
  const systemShortcuts = useMemo(
    () => systemShortcutsOf(systemApps, projectId),
    [systemApps, projectId],
  );
  /**
   * The system apps first, so they lead the server's order; they wait for the server's answer
   * (it carries the viewer's arrangement) unless the read failed.
   */
  const grid = useMemo(
    () =>
      shortcuts === null && error === null
        ? null
        : arrange(
            [...systemShortcuts, ...(shortcuts ?? [])],
            layout,
            // A machine's app lives in the remote folder: it never holds a folder's place here.
            (key) => !isRemoteAppKey(key) && awaitedApp(key),
          ),
    [shortcuts, error, layout, systemShortcuts, awaitedApp],
  );
  /**
   * The grid shows once the pictures in it that are still fetched have loaded, or after 300ms
   * (use-images-settled.ts). Our own apps' icons are inlined (lib/app-icons-inline.ts) and never
   * wait; only a plugin's or a third party's picture can.
   */
  const iconsSettled = useImagesSettled(gridRoot, grid !== null, 300);
  const lastPrune = useRef<{ attempt: string; removed: string[] } | null>(null);
  useEffect(() => {
    if (!layout || !shortcuts || error || !projectId) return;
    const present = new Set([...systemShortcuts, ...shortcuts].map(appKeyOf));
    const next = pruneFolderMembers(layout, (key) => present.has(key) || awaitedApp(key));
    if (next === layout) {
      if (lastPrune.current?.removed.some((key) => present.has(key))) lastPrune.current = null;
      return;
    }
    const attempt = JSON.stringify([projectId, layout, next]);
    if (attempt === lastPrune.current?.attempt) return;
    lastPrune.current = {
      attempt,
      removed: layout.items.flatMap((item) =>
        item.type === "app" ? [] : item.apps.filter((key) => !present.has(key) && !awaitedApp(key)),
      ),
    };
    saveLayout(next);
  }, [layout, shortcuts, error, projectId, systemShortcuts, awaitedApp, saveLayout]);
  useEffect(() => {
    if (
      !openFolderId ||
      openFolderId === REMOTE_FOLDER_ID ||
      !shortcuts ||
      error ||
      layout?.items.some((item) => item.type === "folder" && item.id === openFolderId)
    )
      return;
    const next = new URLSearchParams(params);
    next.delete(FOLDER_PARAM);
    setParams(next, { replace: true });
  }, [openFolderId, shortcuts, error, layout, params, setParams]);
  /** The header's "New group" button is folded away (a narrow page): the menu offers it instead. */
  const newFolderButton = useRef<HTMLButtonElement>(null);
  const [newFolderFolded, setNewFolderFolded] = useState(false);
  /** Some Agent has an app here: the AI button sits in the header rather than under the grid. */
  const hasWorkbench = shortcuts !== null && shortcuts.length > 0;
  const titleOf = (shortcut: AppCenterShortcut) =>
    localizedText(locale, shortcut.title, shortcut.titleZh);

  /** Shows a new arrangement and stores it; one that changes nothing writes nothing. */
  const commit = (next: GridItem[], leaveFolder = false) => {
    if (openFolderId !== null && (leaveFolder || !next.some((item) => item.id === openFolderId)))
      setOpenFolderId(null);
    if (grid === null || sameArrangement(grid, next)) return;
    saveLayout(keepUnseenApps(layoutOf(next), layout, awaitedApp));
  };

  const onDrop = (dragged: Dragged, drop: Drop) => {
    if (grid === null) return;
    switch (drop.kind) {
      case "beside":
        commit(moveBeside(grid, dragged.id, drop.targetId, drop.side));
        return;
      case "into": {
        const target = findItem(grid, drop.targetId);
        if (target?.type === "folder") commit(moveIntoFolder(grid, dragged.id, target.id));
        else if (target?.type === "app")
          commit(
            makeFolder(grid, dragged.id, target.id, {
              id: newFolderId(grid),
              name: S.appCenter.newFolder,
            }),
          );
        return;
      }
      case "end":
        commit(moveToEnd(grid, dragged.id));
        return;
      case "outOfFolder":
        commit(takeOutOfFolder(grid, dragged.id), true);
        return;
    }
  };
  const drag = useTileDrag(onDrop);

  // The running apps of this Project; the window of the one the query names covers the grid.
  const running = useRunningApps();
  const runningIds = useMemo(() => new Set(running.map((app) => app.key)), [running]);
  const openApp =
    openKey === null || grid === null
      ? null
      : (findItem(grid, openKey) ?? remoteApps.find((app) => app.id === openKey) ?? null);
  /** The app the address names, when it opens in a window: a system app's page never does. */
  const windowApp =
    openApp?.type === "app" && !openApp.shortcut.unavailable && opensInWindow(openApp)
      ? openApp
      : null;
  const windowShown = openKey !== null && runningIds.has(openKey);
  // A window leaving the address hands the focus back to the tile that opened it.
  const previousWindow = useRef(openKey);
  useLayoutEffect(() => {
    if (openKey === null && previousWindow.current !== null)
      document.getElementById(appTriggerId(previousWindow.current))?.focus({ preventScroll: true });
    previousWindow.current = openKey;
  }, [openKey]);

  // A running app the list has takes the shortcut it gives now. One it does not list runs on: the
  // sidebar opens apps the App Center hides, and an app ends only when its workbench is gone.
  useEffect(() => {
    if (projectId === null || grid === null) return;
    const listed = new Map<string, LocatedShortcut>();
    for (const item of grid) {
      if (item.type === "app") listed.set(item.id, item.shortcut);
      else for (const app of item.apps) listed.set(app.id, app.shortcut);
    }
    for (const app of remoteApps) if (!app.shortcut.unavailable) listed.set(app.id, app.shortcut);
    takeListedShortcuts(projectId, listed);
  }, [projectId, grid, remoteApps]);

  // An address that names a listed app starts it (a link, a reload, Forward after a close), before
  // the frame is painted. Keyed on the app's id rather than on the running set or the shortcut:
  // a Close that has ended the app but not yet left the address must not start it again.
  const windowAppId = windowApp?.id ?? null;
  useLayoutEffect(() => {
    if (projectId !== null && windowApp !== null)
      launchApp({ key: windowApp.id, projectId, shortcut: windowApp.shortcut });
  }, [projectId, windowAppId]);

  /** Opens the app's window over the grid or the open folder, which its leaving returns to. */
  const openWindow = (app: GridApp) => {
    if (projectId !== null) launchApp({ key: app.id, projectId, shortcut: app.shortcut });
    const next = new URLSearchParams(params);
    next.set(WINDOW_PARAM, app.id);
    setParams(next, { state: windowEntryState(appCenterPath(params)) });
  };
  /** Opens an app in its window, or a system app that has none as its page. */
  const launch = (app: GridApp) => {
    const isWindow = opensInWindow(app);
    const opened = workspace?.openFromAppCenter({
      id: "app:" + app.id,
      kind: isWindow ? "window" : "system",
      title: titleOf(app.shortcut),
      path: isWindow ? appWindowPath(app.id) : app.shortcut.path,
    });
    if (opened) {
      if (isWindow && projectId) launchApp({ key: app.id, projectId, shortcut: app.shortcut });
    } else if (isWindow) {
      openWindow(app);
    } else {
      void navigate(app.shortcut.path);
    }
    startTransition(() => {
      record(app.id);
    });
  };

  const actions: GridActions | null =
    grid === null || projectId === null
      ? null
      : {
          grid,
          customized: layout !== null,
          arrange: commit,
          open: launch,
          isRunning: (app) => runningIds.has(app.id),
          openFullScreen: (app) =>
            openFullPage(navigate, app.shortcut.path, workspace?.address ?? appCenterPath(params), {
              fromWindow: false,
            }),
          showError: setErrorOf,
          viewInSettings: (app) =>
            void navigate(
              agentSettingsPath(
                app.shortcut.agentId,
                app.shortcut.machineId ?? null,
                "workbenches",
              ),
            ),
          removeFromAppCenter: (app) =>
            void api
              .setWorkbenchAppCenter(
                projectId,
                app.shortcut.agentId,
                app.shortcut.workbenchId,
                false,
                app.shortcut.machineId ?? null,
              )
              .then(() => refreshMachine(app.shortcut.machineId), toastApiError),
          openFolder: (folder) => setOpenFolderId(folder.id),
          newFolder: (app) => setNewFolderPicked(app === null ? [] : [app.id]),
          renameFolder: setRenaming,
          dissolveFolder: (folder) => commit(dissolveFolder(grid, folder.id)),
          restoreDefault: () => setRestoring(true),
        };

  const avatarSrc = useAgentAvatarSrc();
  const duplicateOwners = useMemo(
    () => duplicateWorkbenchOwners([...(shortcuts ?? []), ...remoteApps.map((a) => a.shortcut)]),
    [shortcuts, remoteApps],
  );
  const ownerOf = ({ id, shortcut }: GridApp) =>
    duplicateOwners.has(id)
      ? {
          id: shortcut.agentId,
          src: avatarSrc(shortcut.agentId, shortcut.machineId),
        }
      : undefined;

  /**
   * An app's tile. `from` is where it sits in the arrangement — null on the grid, a folder's id in
   * that folder — or false for a tile outside it (a machine's app in the remote folder, a search
   * result, the recently used row), which neither drags nor offers moves.
   */
  const appTile = (
    app: GridApp,
    from: string | null | false,
    inFolder = from !== null,
    copy = false,
  ) => (
    <AppTile
      key={app.id}
      app={app}
      copy={copy}
      owner={ownerOf(app)}
      inFolder={inFolder}
      title={titleOf(app.shortcut)}
      drag={
        from === false
          ? undefined
          : drag.tileProps({ id: app.id, folder: false, from, canTakeInto: from === null })
      }
      mark={from === false ? null : markOf(drag.pending, app.id)}
      lifted={drag.dragged?.id === app.id}
      running={runningIds.has(app.id)}
      renderMenu={() =>
        actions && <AppMenu app={app} actions={actions} arrangeable={from !== false} />
      }
      onOpen={() => launch(app)}
      note={noteOf(app)}
    />
  );

  /** The one primary action: the shared wand button, at the header's rung or, alone in the empty state, the page rung. */
  const createWithAi = (size: "sm" | "md") => (
    <AiCreateButtons size={size} onAi={() => setAiOpen(true)} />
  );
  /** The header's actions: a new folder, a menu for the rarer ones, and the one primary action. */
  /** Every app the page can show, by key: the grid's (folders opened) and the machines'. */
  const appsByKey = useMemo(() => {
    const out = new Map<string, GridApp>();
    for (const item of grid ?? [])
      for (const app of item.type === "app" ? [item] : item.apps) out.set(app.id, app);
    for (const app of remoteApps) out.set(app.id, app);
    return out;
  }, [grid, remoteApps]);
  /**
   * The recently used row: the apps opened last that the page still lists. A machine's app the
   * tab last held stays openable while its machine is connected — opening it asks the machine,
   * through the address — and leaves the row while the machine is out of reach.
   */
  const recentApps = recent.flatMap((key): GridApp[] => {
    const app = appsByKey.get(key);
    if (app === undefined) return [];
    if (!app.shortcut.unavailable || app.shortcut.machineId === undefined) return [app];
    const machine = machines.find((m) => m.machineId === app.shortcut.machineId);
    return machine === undefined || machine.state === "offline"
      ? []
      : [{ ...app, shortcut: { ...app.shortcut, unavailable: false } }];
  });
  /** The search's matches: the machines' apps only once the remote folder has read them. */
  const searching = query.trim() !== "";
  const matches = searching
    ? searchApps(
        grid ?? [],
        remoteAsked ? remoteApps.filter((a) => !a.shortcut.unavailable) : [],
        query,
      )
    : [];
  /** Whether a click on the tile opens it (AppTile's own rule). */
  const opens = (app: GridApp) =>
    !app.shortcut.unavailable && (app.shortcut.build !== "building" || runningIds.has(app.id));

  // The page opens with the search box unfocused; typing on the grid starts a search
  // (type-to-search.ts), while the grid shows rather than an app's window.
  const pageRoot = useRef<HTMLDivElement>(null);
  useTypeToSearch(pageRoot, searchBox, (character) => setQuery((q) => q + character), {
    enabled: grid !== null && !windowShown,
    ownsPage: !docked,
  });

  const headerActions = (
    <>
      <PageHeaderSecondary>
        <Button
          ref={newFolderButton}
          variant="outline"
          size="sm"
          onClick={() => setNewFolderPicked([])}
        >
          <FolderPlusIcon />
          {S.appCenter.newFolderAction}
        </Button>
      </PageHeaderSecondary>
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) setNewFolderFolded(newFolderButton.current?.offsetWidth === 0);
        }}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                render={<Button variant="outline" size="icon-sm" aria-label={S.chat.moreActions} />}
              />
            }
          >
            <EllipsisIcon />
          </TooltipTrigger>
          <TooltipContent>{S.chat.moreActions}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-60">
          {newFolderFolded && (
            <DropdownMenuItem onClick={() => setNewFolderPicked([])}>
              <FolderPlusIcon />
              {S.appCenter.newFolderAction}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => setShowHidden(true)}>
            <EyeOffIcon />
            {S.appCenter.hiddenWorkbenches}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={layout === null} onClick={() => setRestoring(true)}>
            <RotateCcwIcon />
            {S.appCenter.menu.restoreDefault}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {hasWorkbench && createWithAi("sm")}
    </>
  );

  /** Says what a workbench is and offers to have one built: no app yet, or no Agent's app yet. */
  const emptyState = (title: string) => (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LayoutGridIcon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{S.appCenter.empty}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>{createWithAi("md")}</EmptyContent>
    </Empty>
  );

  /**
   * The search box: the kit's SearchInput, first among the header's actions as on the Agents page.
   * Enter opens the first match; Esc clears the box (SearchInput).
   */
  const searchField = (
    <SearchInput
      ref={searchBox}
      size="sm"
      className="w-48 @max-4xl/page-frame:min-w-24 @max-4xl/page-frame:flex-1 @max-lg/page-frame:basis-full"
      value={query}
      onValueChange={setQuery}
      placeholder={S.appCenter.searchPlaceholder}
      aria-label={S.appCenter.searchLabel}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        const first = matches[0];
        if (first === undefined || !opens(first)) return;
        event.preventDefault();
        launch(first);
      }}
    />
  );

  // In a conversation's panel an app's tab is the app's alone: until its window is up (after a
  // reload the list comes first) the tab says that it opens, or that there is no such app.
  if (openKey !== null && !windowShown && error === null && pair?.app.kind === "window") {
    const machine = isRemoteAppKey(openKey)
      ? machines.find((m) => openKey.startsWith(m.machineId + ":"))
      : null;
    const answered = machine
      ? machine.state !== "loading"
      : machine === null || !awaitedApp(openKey);
    return (
      <DockedAppStatus
        gone={grid !== null && windowApp === null && answered}
        onAppCenter={() => workspace.openAppCenterBesideSession(pageSessionId(pair.session))}
      />
    );
  }

  return (
    <WindowStack className="h-full">
      <AppWindow shown={!windowShown}>
        <PageFrame
          ref={pageRoot}
          data-app-center-scroll
          contentClassName="flex min-h-full flex-col"
        >
          <PageHeader>
            <PageHeaderContent>
              <PageHeaderTitle>{S.appCenter.title}</PageHeaderTitle>
            </PageHeaderContent>
            {grid !== null && (
              <PageHeaderActions>
                {searchField}
                {headerActions}
              </PageHeaderActions>
            )}
          </PageHeader>
          {error !== null && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertDescription>{error}</AlertDescription>
              <AlertAction>
                <Button variant="outline" size="sm" onClick={reload}>
                  {S.workbenches.retryHistory}
                </Button>
              </AlertAction>
            </Alert>
          )}
          {projectId !== null && (
            <LegacyBenchmarkOffer projectId={projectId} onInstalled={reload} />
          )}
          {/* Placeholder cards while the list is read, or while the grid's icons arrive. */}
          {(grid === null ? error === null : !iconsSettled) && (
            <DestinationGrid aria-busy aria-label={S.appCenter.loading}>
              {[0, 1, 2, 3].map((i) => (
                <DestinationItem key={i}>
                  <Skeleton className="aspect-3/2 rounded-3xl" />
                </DestinationItem>
              ))}
            </DestinationGrid>
          )}
          {/* The grid waits, laid out but unseen, until the pictures it still fetches have loaded
              (or a short cap has passed), so its cards and their pictures paint together. */}
          <div
            ref={gridRoot}
            className={cn("flex flex-1 flex-col", !iconsSettled && "invisible h-0 overflow-hidden")}
          >
            {grid !== null && searching ? (
              // The matches take the sections' place under the same section header.
              <Section>
                <SectionHeader>
                  <SectionTitle>
                    {S.appCenter.searchResults}
                    <span className="text-muted-foreground tabular-nums">{matches.length}</span>
                  </SectionTitle>
                </SectionHeader>
                {matches.length === 0 ? (
                  <p className="py-6 text-sm text-muted-foreground">{S.appCenter.searchEmpty}</p>
                ) : (
                  <DestinationGrid aria-label={S.appCenter.searchResults}>
                    {matches.map((app) => appTile(app, false))}
                  </DestinationGrid>
                )}
              </Section>
            ) : grid === null ? null : grid.length === 0 ? (
              emptyState(S.appCenter.emptyTitle)
            ) : (
              <>
                {recentApps.length > 0 && (
                  <RecentRow items={recentApps} tile={(app) => appTile(app, false, false, true)} />
                )}
                <AllAppsSection titled={recentApps.length > 0}>
                  <ContextMenu>
                    {/* The grid's empty space: its menu, and a drop there puts the item at the end. */}
                    <ContextMenuTrigger
                      render={<div {...drag.areaProps({ kind: "end" }, () => true)} />}
                      className="relative flex flex-1 flex-col gap-6 pb-6"
                    >
                      <DestinationGrid aria-label={S.appCenter.title}>
                        {grid.map((item) =>
                          item.type === "app" ? (
                            appTile(item, null)
                          ) : (
                            <FolderTile
                              key={item.id}
                              folder={item}
                              expanded={openFolderId === item.id}
                              onExpandedChange={(open) => {
                                if (open) setOpenFolderId(item.id);
                                else if (openFolderId === item.id) setOpenFolderId(null);
                              }}
                              ownerOf={ownerOf}
                              drag={drag.tileProps({
                                id: item.id,
                                folder: true,
                                from: null,
                                canTakeInto: true,
                              })}
                              mark={markOf(drag.pending, item.id)}
                              lifted={drag.dragged?.id === item.id}
                              running={item.apps.filter((app) => runningIds.has(app.id)).length}
                              renderMenu={() =>
                                actions && <FolderMenu folder={item} actions={actions} />
                              }
                              notes={item.apps.flatMap((app) => noteOf(app) ?? [])}
                              renderPanel={() => (
                                <FolderPanel
                                  folder={item}
                                  draggingOut={drag.dragged?.from === item.id}
                                  onTakeOut={() => drag.dropNow({ kind: "outOfFolder" })}
                                >
                                  {item.apps.map((app) => appTile(app, item.id))}
                                </FolderPanel>
                              )}
                            />
                          ),
                        )}
                        {machines.length > 0 && (
                          <RemoteAppsFolder
                            machines={machines}
                            expanded={openFolderId === REMOTE_FOLDER_ID}
                            onExpandedChange={(open) => {
                              if (open) setOpenFolderId(REMOTE_FOLDER_ID);
                              else if (openFolderId === REMOTE_FOLDER_ID) setOpenFolderId(null);
                            }}
                            tile={(app) => appTile(app, false, true)}
                          />
                        )}
                      </DestinationGrid>
                      {/* The gestures a card does not show, once there is something to arrange: a
                        drag and a right-click with a mouse, a long press with a finger. */}
                      {grid.length > 1 && (
                        <p className="text-center text-sm text-muted-foreground text-pretty">
                          {coarse ? S.appCenter.arrangeHintTouch : S.appCenter.arrangeHint}
                        </p>
                      )}
                      {!hasWorkbench &&
                        error === null &&
                        emptyState(S.appCenter.workbenchesEmptyTitle)}
                    </ContextMenuTrigger>
                    <ContextMenuContent className="w-60">
                      {actions && <GridMenu actions={actions} />}
                    </ContextMenuContent>
                  </ContextMenu>
                </AllAppsSection>
              </>
            )}
          </div>
        </PageFrame>
      </AppWindow>
      <DialogPresence when={showHidden && projectId ? projectId : null}>
        {(project, presence) => (
          <HiddenWorkbenchesDialog
            key={project}
            projectId={project}
            agentIds={agentIds}
            titleOf={titleOf}
            onRestored={refreshMachine}
            onClose={() => setShowHidden(false)}
            {...presence}
          />
        )}
      </DialogPresence>
      <FolderNameDialog
        name={renaming?.name ?? null}
        onClose={() => setRenaming(null)}
        onSave={(name) => {
          if (renaming !== null && grid !== null) commit(renameFolder(grid, renaming.id, name));
        }}
      />
      {grid !== null && (
        <NewFolderDialog
          picked={newFolderPicked}
          grid={grid}
          titleOf={titleOf}
          onClose={() => setNewFolderPicked(null)}
          onCreate={(name, apps) => commit(groupApps(grid, apps, { id: newFolderId(grid), name }))}
        />
      )}
      <BuildErrorDialog
        error={
          errorOf === null
            ? null
            : {
                title: titleOf(errorOf.shortcut),
                message: errorOf.shortcut.error,
                agentId: errorOf.shortcut.agentId,
                workbenchId: errorOf.shortcut.workbenchId,
                machineId: errorOf.shortcut.machineId ?? null,
              }
        }
        onClose={() => setErrorOf(null)}
      />
      <AlertDialog open={restoring} onOpenChange={setRestoring}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{S.appCenter.restoreTitle}</AlertDialogTitle>
            <AlertDialogDescription>{S.appCenter.restoreBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{S.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setRestoring(false);
                saveLayout(null);
              }}
            >
              {S.appCenter.restoreConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AiCreateModal
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        title={S.appCenter.aiCreateTitle}
        description={S.appCenter.aiCreateDescription}
        placeholder={S.appCenter.aiCreatePlaceholder}
        agents={agents}
        examples={aiExamples()}
        skills={APP_SKILLS}
        tail={S.appCenter.aiCreateTail}
      />
    </WindowStack>
  );
}

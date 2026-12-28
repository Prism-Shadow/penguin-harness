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
 * - Every change of the arrangement, and an app hidden, is said in one line that takes it back
 *   (lib/offer-undo.tsx). A focused card also answers the keyboard: the arrows, Home and End, F2,
 *   Delete (`onCardKey`), and the focus stays by what was changed (card-focus.ts).
 * - Every tile, every folder and the grid's empty space have a context menu: right-click,
 *   Shift+F10 or the ContextMenu key, or press and hold on touch. It is also the keyboard's and
 *   touch's way to arrange the grid.
 *
 * While no Agent has an app here, the page says under the system apps what a workbench is and
 * offers to have one built; there is no manual path, so the AI button stands alone. Once there is
 * one, that button moves to the header. The system apps show even when the server's list cannot
 * be read, since the App Center is the way to their pages.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useNavigate, useSearchParams } from "react-router";
import type { AppCenterShortcut } from "@prismshadow/penguin-library-workbench";
import {
  Alert,
  AlertAction,
  AlertTitle,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  DestinationGrid,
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
  PageHeaderMore,
  PageHeaderSecondary,
  PageHeaderTitle,
  SearchInput,
  Section,
  SectionHeader,
  SectionTitle,
  cn,
  moveFocusInGrid,
  prefersReducedMotion,
  timingOf,
} from "@prismshadow/penguin-kit";
import {
  CircleAlertIcon,
  EyeOffIcon,
  FolderPlusIcon,
  LayoutGridIcon,
  RotateCcwIcon,
} from "lucide-react";
import {
  APP_CENTER_PATH,
  S,
  WINDOW_PARAM,
  agentSettingsPath,
  appWindowPath,
  chordOf,
  currentPlatform,
  launchApp,
  localizedText,
  offerUndo,
  openFullPage,
  pageSessionId,
  panelHost,
  returnToHostEntry,
  serializeChord,
  sessionAppPair,
  takeListedShortcuts,
  toastApiError,
  useAgentAvatarSrc,
  useAuth,
  useImagesSettled,
  useLocale,
  usePageWorkspace,
  useProject,
  useRunningApps,
  joinedNote,
  noteLabel,
  useSystemAppNavNotes,
  useSystemApps,
  windowEntryState,
} from "@prismshadow/penguin-web/internal";

import { AiCreateButtons, AiCreateModal } from "@prismshadow/penguin-library-agent/web/ai-create";
import type { AiExample } from "@prismshadow/penguin-library-agent/web/ai-create";

import {
  appTriggerId,
  AppTile,
  FolderTile,
  folderPanelId,
  folderTriggerId,
  opensOnPress,
  type TileOwner,
  TilePlaceholder,
} from "./app-tile";
import { AppCenterMenu, type MenuRows } from "./app-center-menu";
import { AppWindow, WindowStack } from "../app-window";
import { besides, CARD, cardsIn, useCardFocus } from "./card-focus";
import {
  appKeyOf,
  arrange,
  duplicateWorkbenchOwners,
  dissolveFolder,
  findItem,
  folderOf,
  gridAppOf,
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
  stepItem,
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
import { DROP_AREA, useTileDrag, type Drop, type Dragged } from "./tile-drag";
import { useGridGlide } from "./grid-glide";
import { useArriving } from "./use-arriving";
import { searchApps } from "./app-search";
import { useRecentApps } from "./recent-apps";
import { useTypeToSearch } from "./type-to-search";
import { RecentRow } from "./recent-row";
import { REMOTE_FOLDER_ID, RemoteAppsFolder } from "./remote-apps-folder";
import { useAppCenter } from "./use-app-center";
import { useHides } from "./use-hides";
import { DialogPresence } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** The Skill a "Create with AI" conversation opens with. web-design is for pages outside the app. */
const APP_SKILLS = ["penguin-plugin"];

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

/** The App Center's route with `params`: the grid, an open folder, a window. */
function appCenterPath(params: URLSearchParams): string {
  return params.size ? APP_CENTER_PATH + "?" + params : APP_CENTER_PATH;
}

/**
 * How many cards the page opens with, and how many arrive in each frame after: two rows of a wide
 * grid, then a row.
 */
const ARRIVING = { first: 16, step: 8 };

/** The recent row's machine apps that stay openable while their machine is connected. */
const openable = new WeakMap<GridApp, GridApp>();
function asOpenable(app: GridApp): GridApp {
  let copy = openable.get(app);
  if (copy === undefined) {
    copy = gridAppOf({ ...app.shortcut, unavailable: false });
    openable.set(app, copy);
  }
  return copy;
}

/** A dialog that costs the page nothing until it is first wanted, and then opens as any does. */
function OnceOpened({ open, children }: { open: boolean; children: (open: boolean) => ReactNode }) {
  const [mounted, setMounted] = useState(false);
  // Mounted closed, so its entrance plays, and opened before the frame is painted.
  useLayoutEffect(() => {
    if (open) setMounted(true);
  }, [open]);
  return open || mounted ? children(open && mounted) : null;
}

/** The search's matches, in the sections' place and under the same section header. */
function SearchResults({
  matches,
  tile,
}: {
  matches: readonly GridApp[];
  tile: (app: GridApp) => ReactNode;
}) {
  const shown = useArriving(matches.length, { ...ARRIVING, again: true });
  return (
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
          {matches.slice(0, shown).map(tile)}
        </DestinationGrid>
      )}
    </Section>
  );
}

/** The arrangement's cards, then what stands under them once the last has arrived. */
function HomeGrid({
  grid,
  tile,
  last,
  children,
}: {
  grid: readonly GridItem[];
  tile: (item: GridItem) => ReactNode;
  /** The card after the arrangement: the machines' folder. */
  last: ReactNode;
  children: ReactNode;
}) {
  const shown = useArriving(grid.length, ARRIVING);
  const whole = shown === grid.length;
  return (
    <>
      <DestinationGrid aria-label={S.appCenter.title}>
        {grid.slice(0, shown).map(tile)}
        {whole && last}
      </DestinationGrid>
      {whole && children}
    </>
  );
}

export function AppCenterPage() {
  const { currentProject, agents } = useProject();
  const projectId = currentProject?.projectId ?? null;
  const { locale } = useLocale();
  const navigate = useNavigate();
  const workspace = usePageWorkspace();
  const pair = workspace && sessionAppPair(workspace.layout);
  const docked = workspace != null && panelHost(workspace.layout) !== null;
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
    hide,
    refreshMachine,
    awaitedApp,
  } = useAppCenter(projectId, agentIds, false, remoteAsked || wantsRemote, true);
  /** The machines' apps the page holds, as tiles: what the remote folder shows. */
  const remoteApps = useMemo(
    () => machines.flatMap((machine) => machine.apps.map(gridAppOf)),
    [machines],
  );
  const { user } = useAuth();
  const { recent, record } = useRecentApps(
    user?.userId ?? null,
    projectId,
    params.has(WINDOW_PARAM),
  );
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
  /** What waits on each system app's page, by its key: its tile's words (lib/system-app-notes.ts). */
  const notes = useSystemAppNavNotes();
  /** What waits in a tile, a system app's or a folder's with one: the sentence, and in a word. */
  const noteOf = (...apps: readonly GridApp[]) => {
    const note = joinedNote(
      apps.flatMap(({ shortcut }) =>
        shortcut.system === undefined ? [] : (notes.get(shortcut.workbenchId) ?? []),
      ),
    );
    return {
      note: note?.text ?? null,
      waiting: note && noteLabel(note),
      count: note && note.count,
      tone: note?.updates ? ("updates" as const) : ("waiting" as const),
    };
  };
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
  // The tiles glide to their new cells when the order changes (grid-glide.ts).
  useGridGlide(
    gridRoot,
    (grid ?? [])
      .map((item) =>
        item.type === "app" ? item.id : `${item.id}[${item.apps.map((app) => app.id).join()}]`,
      )
      .join(),
  );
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
  /** Some Agent has an app here: the AI button sits in the header rather than under the grid. */
  const hasWorkbench = shortcuts !== null && shortcuts.length > 0;
  const titleOf = (shortcut: AppCenterShortcut) =>
    localizedText(locale, shortcut.title, shortcut.titleZh);

  const hides = useHides(layout, saveLayout);
  /** The card the menu or a key acts on, and where the focus goes when that takes it away. */
  const acted = useRef<HTMLElement | null>(null);
  const { follow, finalFocus, back } = useCardFocus();
  const pageRoot = useRef<HTMLDivElement>(null);
  const gone = useRef(false);
  useLayoutEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  /** The cards nearest to that one, and with none left the search box. */
  const beside = () => [...besides(acted.current, pageRoot.current), searchBox.current];

  const nameOf = (item: GridItem) => (item.type === "app" ? titleOf(item.shortcut) : item.name);

  /** The card an Undo brings back for `item` as the grid is now: its own, or its group's. */
  const cardsOf = (item: GridItem): string[] => {
    if (item.type === "folder") return [folderTriggerId(item.id)];
    const holder = grid === null ? null : folderOf(grid, item.id);
    return [appTriggerId(item.id), ...(holder === null ? [] : [folderTriggerId(holder.id)])];
  };

  /**
   * Shows a new arrangement, `item` moved in it, and stores it, with a line that says what was done
   * and takes it back; one that changes nothing writes and says nothing.
   */
  const commit = (next: GridItem[], said: string, item: GridItem, leaveFolder = false) => {
    // A drop still told as the page goes stores its order; the address is the next page's already.
    if (
      !gone.current &&
      openFolderId !== null &&
      (leaveFolder || !next.some(({ id }) => id === openFolderId))
    )
      setOpenFolderId(null);
    if (grid === null || sameArrangement(grid, next)) return;
    const cards = cardsOf(item);
    saveLayout(keepUnseenApps(layoutOf(next), layout, awaitedApp));
    const undo = () => {
      back(...cards);
      saveLayout(layout);
    };
    // Its line comes once the cards have glided to their places: that line's first frame is a long one.
    const root = gridRoot.current;
    const moving = root !== null && !prefersReducedMotion(root);
    const after = moving ? Number(timingOf(root, "spatial-default").duration) : 0;
    hides.moved(offerUndo(said, undo, { after }));
  };

  /** Carries out a drop, and names the folder the dragged item went into, if it went into one. */
  const onDrop = (dragged: Dragged, drop: Drop): string | null => {
    const item = grid === null ? null : findItem(grid, dragged.id);
    if (grid === null || item === null) return null;
    const moved = S.appCenter.done.moved(nameOf(item));
    switch (drop.kind) {
      case "beside":
        commit(moveBeside(grid, item.id, drop.targetId, drop.side), moved, item);
        return null;
      case "into": {
        const target = findItem(grid, drop.targetId);
        const name = S.appCenter.newFolder;
        if (target?.type === "folder") {
          const done = S.appCenter.done.movedInto(nameOf(item), target.name);
          commit(moveIntoFolder(grid, item.id, target.id), done, item);
          return target.id;
        }
        if (target?.type !== "app") return null;
        const id = newFolderId(grid);
        commit(
          makeFolder(grid, item.id, target.id, { id, name }),
          S.appCenter.done.grouped(name),
          item,
        );
        return id;
      }
      case "end":
        commit(moveToEnd(grid, item.id), moved, item);
        return null;
      case "outOfFolder":
        commit(takeOutOfFolder(grid, item.id), moved, item, true);
        return null;
    }
  };
  const dragProps = useTileDrag(onDrop);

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
  // A window leaving the address hands the focus back to the tile that opened it, or to the
  // app's among the search's results.
  const previousWindow = useRef(openKey);
  useLayoutEffect(() => {
    const id = previousWindow.current;
    if (openKey === null && id !== null)
      (
        gridRoot.current?.querySelector<HTMLElement>(
          `[data-search-results] [data-app-copy="${CSS.escape(id)}"] > button`,
        ) ?? document.getElementById(appTriggerId(id))
      )?.focus({ preventScroll: true });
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
  // the frame is painted, and only once while it names it: a Close that has ended the app but not
  // yet left the address must not start it again. Every commit asks, and `started` answers, instead
  // of a list of dependencies: React 19.2.7 at times takes the effects with such a list for done
  // when a first draft of the page was thrown away, and the App Center stood there without the app.
  const started = useRef<string | null>(null);
  useLayoutEffect(() => {
    const named =
      projectId === null || windowApp === null ? null : JSON.stringify([projectId, windowApp.id]);
    if (named === started.current) return;
    started.current = named;
    if (projectId !== null && windowApp !== null)
      launchApp({ key: windowApp.id, projectId, shortcut: windowApp.shortcut });
  });
  // Hidden and shown again, the page starts the app it names as when it was opened.
  useLayoutEffect(
    () => () => {
      started.current = null;
    },
    [],
  );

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
    record(app.id);
  };

  const actions: GridActions | null =
    grid === null || projectId === null
      ? null
      : {
          grid,
          customized: layout !== null,
          step: (item, delta) =>
            commit(stepItem(grid, item.id, delta), S.appCenter.done.moved(nameOf(item)), item),
          moveInto: (app, folder) => {
            follow(acted.current, folderTriggerId(folder.id));
            commit(
              moveIntoFolder(grid, app.id, folder.id),
              S.appCenter.done.movedInto(nameOf(app), folder.name),
              app,
            );
          },
          takeOut: (app) => {
            const [next, previous] = besides(acted.current, null);
            follow(acted.current, next, previous, appTriggerId(app.id));
            commit(takeOutOfFolder(grid, app.id), S.appCenter.done.moved(nameOf(app)), app);
          },
          open: launch,
          isRunning: (app) => runningIds.has(app.id),
          // The app runs in its window from the start, and leaving full screen leads there.
          openFullScreen: (app) => {
            const path = appWindowPath(app.id);
            if (!workspace) {
              openFullPage(navigate, app.shortcut.path, path, { fromWindow: false });
              return;
            }
            launchApp({ key: app.id, projectId, shortcut: app.shortcut });
            workspace.fullScreen(
              { id: "app:" + app.id, kind: "window", title: titleOf(app.shortcut), path },
              app.shortcut.path,
            );
          },
          showError: setErrorOf,
          viewInSettings: (app) =>
            void navigate(
              agentSettingsPath(
                app.shortcut.agentId,
                app.shortcut.machineId ?? null,
                "workbenches",
              ),
            ),
          removeFromAppCenter: (app) => {
            follow(acted.current, ...beside());
            const cards = cardsOf(app);
            const { stored, undo } = hide(app.shortcut);
            const said = S.appCenter.done.hidden(titleOf(app.shortcut));
            // A machine's app has no place in the arrangement, and is there until its machine has
            // answered.
            if (app.shortcut.machineId !== undefined) {
              const offer = () =>
                offerUndo(said, () => {
                  back(...cards);
                  return undo();
                });
              void stored.then(offer, toastApiError);
              return;
            }
            const hiding = hides.hiding(app.id);
            const withdraw = offerUndo(said, () => {
              back(...cards);
              const shown = undo();
              hiding.undone();
              return shown;
            });
            void stored.then(hiding.answered, (err: unknown) => {
              withdraw();
              toastApiError(err);
              back(...cards);
              hiding.refused();
            });
          },
          openFolder: (folder) => setOpenFolderId(folder.id),
          newFolder: (app) => setNewFolderPicked(app === null ? [] : [app.id]),
          renameFolder: setRenaming,
          dissolveFolder: (folder) => {
            follow(acted.current, appTriggerId(folder.apps[0]!.id));
            commit(
              dissolveFolder(grid, folder.id),
              S.appCenter.done.ungrouped(folder.name),
              folder,
            );
          },
          restoreDefault: () => setRestoring(true),
        };

  const avatarSrc = useAgentAvatarSrc();
  const duplicateOwners = useMemo(
    () => duplicateWorkbenchOwners([...(shortcuts ?? []), ...remoteApps.map((a) => a.shortcut)]),
    [shortcuts, remoteApps],
  );
  /** The Agent an app is told apart by, the same object while nothing about it changes. */
  const ownerOf = useMemo(() => {
    const owners = new Map<string, TileOwner>();
    return ({ id, shortcut }: GridApp) => {
      if (!duplicateOwners.has(id)) return undefined;
      let owner = owners.get(id);
      if (owner === undefined) {
        owner = {
          id: shortcut.agentId,
          src: avatarSrc(shortcut.agentId, shortcut.machineId),
        };
        owners.set(id, owner);
      }
      return owner;
    };
  }, [duplicateOwners, avatarSrc]);

  /** The tiles call the newest of these, and are not drawn again for a new one. */
  const latest = useRef({ launch, setOpenFolderId, openFolderId, openFirst: (): boolean => false });
  latest.current = { ...latest.current, launch, setOpenFolderId, openFolderId };
  const openTile = useCallback((app: GridApp) => latest.current.launch(app), []);
  const expandFolder = useCallback((id: string, open: boolean) => {
    if (open) latest.current.setOpenFolderId(id);
    else if (latest.current.openFolderId === id) latest.current.setOpenFolderId(null);
  }, []);

  /** An app's tile, with where it is shown: arranged, in a folder, or a copy of the grid's. */
  const appTile = (
    app: GridApp,
    place: { arranged?: boolean; folder?: string; copy?: boolean } = {},
  ) => (
    <AppTile
      key={app.id}
      app={app}
      title={titleOf(app.shortcut)}
      owner={ownerOf(app)}
      running={runningIds.has(app.id)}
      {...noteOf(app)}
      onOpen={openTile}
      {...place}
    />
  );

  /** The one primary action as the empty state has it; the header's is a size smaller. */
  const createWithAi = <AiCreateButtons size="md" onAi={() => setAiOpen(true)} />;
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
    return machine === undefined || machine.state === "offline" ? [] : [asOpenable(app)];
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

  /** The app or the group `target` is in (a group's panel is in it), and the card it has there. */
  const itemAt = (target: Element) => {
    const li = target.closest<HTMLElement>("li:is([data-app], [data-app-copy], [data-folder])");
    const { app: key, appCopy, folder: folderId } = li?.dataset ?? {};
    const app = appsByKey.get(key ?? appCopy ?? "");
    const folder = grid?.find(
      (item): item is GridFolder =>
        item.type === "folder" &&
        (item.id === folderId || target.closest(`#${CSS.escape(folderPanelId(item.id))}`) !== null),
    );
    const card = app === undefined && folder ? folderTriggerId(folder.id) : undefined;
    return {
      app,
      folder,
      li,
      card: card
        ? document.getElementById(card)
        : (li?.querySelector<HTMLElement>("button") ?? null),
    };
  };

  /** The menu for what was pressed: an app, a folder (its panel's empty space too), the grid's own space. */
  const menuFor = (target: Element): MenuRows | null => {
    if (actions === null) return null;
    const { app, folder, li, card } = itemAt(target);
    acted.current = card;
    if (app !== undefined)
      return {
        label: titleOf(app.shortcut),
        rows: (
          <AppMenu app={app} actions={actions} arrangeable={li?.dataset.arranged !== undefined} />
        ),
      };
    if (folder !== undefined)
      return { label: folder.name, rows: <FolderMenu folder={folder} actions={actions} /> };
    return li === null && target.closest(`[${DROP_AREA}]`) !== null
      ? { label: S.appCenter.title, rows: <GridMenu actions={actions} /> }
      : null;
  };

  /**
   * The keys of a focused card: the arrows, Home and End walk from one section to the next (inside
   * a grid it walks itself), F2 renames a group, and Delete or Backspace does what it does to a
   * file, ungroups a group and hides an app; both can be undone.
   */
  const onCardKey = (event: KeyboardEvent<HTMLElement>) => {
    if (moveFocusInGrid(event, cardsIn(event.currentTarget)) || actions === null) return;
    const { target: card, key } = event;
    if (event.defaultPrevented || event.repeat || !(card instanceof HTMLElement)) return;
    const chord = chordOf(event.nativeEvent, currentPlatform());
    // With a modifier held it is another command's key.
    if (chord === null || serializeChord(chord) !== chord.code || !card.matches(CARD)) return;
    const { app, folder } = itemAt(card);
    acted.current = card;
    if (key === "Delete" || key === "Backspace") {
      if (app !== undefined) {
        if (app.shortcut.system !== undefined || app.shortcut.unavailable) return;
        actions.removeFromAppCenter(app);
      } else if (folder !== undefined) actions.dissolveFolder(folder);
      else return;
    } else if (key === "F2" && app === undefined && folder !== undefined) {
      actions.renameFolder(folder);
    } else return;
    event.preventDefault();
  };

  // The page opens with the search box unfocused; typing on the grid starts a search
  // (type-to-search.ts), while the grid shows rather than an app's window.
  useTypeToSearch(pageRoot, searchBox, (character) => setQuery((q) => q + character), {
    enabled: grid !== null && !windowShown,
    ownsPage: !docked,
  });

  latest.current.openFirst = () => {
    const first = matches[0];
    if (first === undefined || !opensOnPress(first, runningIds.has(first.id))) return false;
    launch(first);
    return true;
  };
  const listed = grid !== null;
  const arrangedByHand = layout !== null;
  /**
   * The header, the same element while nothing in it changes: a new order of the cards draws and
   * measures none of it again. Its actions are the search box, a new folder, a menu for the rarer
   * ones, and the one primary action. In the box Enter opens the first match, the down arrow goes to
   * the cards; Esc clears it (SearchInput).
   */
  const header = useMemo(
    () => (
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{S.appCenter.title}</PageHeaderTitle>
        </PageHeaderContent>
        {listed && (
          <PageHeaderActions>
            <SearchInput
              ref={searchBox}
              size="sm"
              value={query}
              onValueChange={setQuery}
              placeholder={S.appCenter.searchPlaceholder}
              aria-label={S.appCenter.searchLabel}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                const [card] = event.key === "ArrowDown" ? cardsIn(gridRoot.current!) : [];
                if (card !== undefined) {
                  event.preventDefault();
                  card.focus();
                }
                if (event.key === "Enter" && latest.current.openFirst()) event.preventDefault();
              }}
            />
            <PageHeaderSecondary>
              <Button variant="outline" size="sm" onClick={() => setNewFolderPicked([])}>
                <FolderPlusIcon />
                {S.appCenter.newFolderAction}
              </Button>
            </PageHeaderSecondary>
            <PageHeaderMore>
              <Button variant="outline" size="sm" onClick={() => setShowHidden(true)}>
                <EyeOffIcon />
                {S.appCenter.hiddenWorkbenches}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!arrangedByHand}
                onClick={() => setRestoring(true)}
              >
                <RotateCcwIcon />
                {S.appCenter.menu.restoreDefault}
              </Button>
            </PageHeaderMore>
            {hasWorkbench && <AiCreateButtons size="sm" onAi={() => setAiOpen(true)} />}
          </PageHeaderActions>
        )}
      </PageHeader>
    ),
    // The words are the active language's.
    [locale, listed, arrangedByHand, hasWorkbench, query],
  );

  /** Says what a workbench is and offers to have one built: no app yet, or no Agent's app yet. */
  const emptyState = (title: string) => (
    <Empty variant="outline">
      <EmptyHeader>
        <EmptyMedia color="blue">
          <LayoutGridIcon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{S.appCenter.empty}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>{createWithAi}</EmptyContent>
    </Empty>
  );

  // In a conversation's panel an app's tab is the app's alone: until its window is up (after a
  // reload the list comes first) the tab says that it opens, or that there is no such app.
  const finding = openKey !== null && !windowShown && error === null;
  const machine = finding && machines.find((m) => openKey.startsWith(m.machineId + ":"));
  const asking =
    finding &&
    (grid === null ||
      (machine ? machine.state === "loading" : isRemoteAppKey(openKey) && awaitedApp(openKey)));
  if (finding && workspace && pair?.app.kind === "window") {
    return (
      <DockedAppStatus
        gone={windowApp === null && !asking}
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
          {/* The address names an app: the title is that app's, and is there with it. */}
          {!asking && header}
          {error !== null && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>{error}</AlertTitle>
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
                <TilePlaceholder key={i} />
              ))}
            </DestinationGrid>
          )}
          {/* The grid waits, laid out but unseen, until the pictures it still fetches have loaded
              (or a short cap has passed), so its cards and their pictures paint together. */}
          <AppCenterMenu
            ref={gridRoot}
            rowsFor={menuFor}
            finalFocus={finalFocus}
            onKeyDown={onCardKey}
            {...dragProps}
            className={cn(
              "@container/apps relative flex flex-1 flex-col",
              !iconsSettled && "invisible h-0 overflow-hidden",
            )}
          >
            {searching && (
              <div data-search-results>
                <SearchResults matches={matches} tile={(app) => appTile(app, { copy: true })} />
              </div>
            )}
            {grid === null ? null : grid.length === 0 ? (
              !searching && emptyState(S.appCenter.emptyTitle)
            ) : (
              // While the matches show, the sections step aside as they are, drawn but unseen, so
              // clearing the search brings them back at once.
              <div
                inert={searching}
                className={cn(
                  "flex flex-1 flex-col gap-6",
                  searching && "absolute inset-x-0 top-0 [content-visibility:hidden]",
                )}
              >
                {recentApps.length > 0 && (
                  <RecentRow items={recentApps} tile={(app) => appTile(app, { copy: true })} />
                )}
                {/* The section fills the rest of the page: its empty space is the grid's, with the
                    grid's menu and a drop there putting the item at the end. Alone on the page it
                    needs no header; the header comes and goes in front of the grid, which keeps its
                    place in the tree: the first app opened (it joins the recent row) must not
                    remount the grid, its open folder or the tile the focus returns to. */}
                <Section className="flex-1 pb-6" {...{ [DROP_AREA]: "" }}>
                  {recentApps.length > 0 && (
                    <SectionHeader>
                      <SectionTitle>{S.appCenter.allApps}</SectionTitle>
                    </SectionHeader>
                  )}
                  <HomeGrid
                    grid={grid}
                    tile={(item) =>
                      item.type === "app" ? (
                        appTile(item, { arranged: true })
                      ) : (
                        <FolderTile
                          key={item.id}
                          folder={item}
                          ownerOf={ownerOf}
                          running={item.apps.filter((app) => runningIds.has(app.id)).length}
                          {...noteOf(...item.apps)}
                          expanded={openFolderId === item.id && !searching}
                          onExpandedChange={expandFolder}
                          panel={
                            openFolderId === item.id ? (
                              <FolderPanel folder={item}>
                                {item.apps.map((app) =>
                                  appTile(app, { arranged: true, folder: item.id }),
                                )}
                              </FolderPanel>
                            ) : null
                          }
                        />
                      )
                    }
                    last={
                      machines.length > 0 && (
                        <RemoteAppsFolder
                          machines={machines}
                          expanded={openFolderId === REMOTE_FOLDER_ID && !searching}
                          onExpandedChange={expandFolder}
                          tile={(app) => appTile(app, { folder: REMOTE_FOLDER_ID })}
                        />
                      )
                    }
                  >
                    {!hasWorkbench &&
                      error === null &&
                      emptyState(S.appCenter.workbenchesEmptyTitle)}
                  </HomeGrid>
                </Section>
              </div>
            )}
          </AppCenterMenu>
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
          if (renaming !== null && grid !== null)
            commit(renameFolder(grid, renaming.id, name), S.appCenter.done.renamed(name), renaming);
        }}
      />
      {grid !== null && (
        <NewFolderDialog
          picked={newFolderPicked}
          grid={grid}
          titleOf={titleOf}
          onClose={() => setNewFolderPicked(null)}
          onCreate={(name, apps) => {
            const id = newFolderId(grid);
            follow(acted.current, folderTriggerId(id));
            const [first] = apps.flatMap((app) => findItem(grid, app) ?? []);
            if (first !== undefined)
              commit(groupApps(grid, apps, { id, name }), S.appCenter.done.grouped(name), first);
          }}
          finalFocus={finalFocus}
        />
      )}
      <OnceOpened open={errorOf !== null}>
        {(open) => (
          <BuildErrorDialog
            error={
              !open || errorOf === null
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
        )}
      </OnceOpened>
      <OnceOpened open={restoring}>
        {(open) => (
          <AlertDialog open={open} onOpenChange={setRestoring}>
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
                    hides.moved(offerUndo(S.appCenter.done.restored, () => saveLayout(layout)));
                  }}
                >
                  {S.appCenter.restoreConfirm}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </OnceOpened>
      <OnceOpened open={aiOpen}>
        {(open) => (
          <AiCreateModal
            open={open}
            onClose={() => setAiOpen(false)}
            title={S.appCenter.aiCreateTitle}
            description={S.appCenter.aiCreateDescription}
            placeholder={S.appCenter.aiCreatePlaceholder}
            examples={aiExamples()}
            skills={APP_SKILLS}
            tail={S.appCenter.aiCreateTail}
          />
        )}
      </OnceOpened>
    </WindowStack>
  );
}

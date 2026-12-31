/**
 * The Workspace finder: the modal every Workspace picker opens (workspace-select.tsx keeps the
 * triggers). It browses one machine's folders the way a desktop file manager's open dialog
 * does — places on the left, the current folder as a list, navigation buttons and an address
 * bar above it, Choose below — and hands back a folder and the machine it is on. Where the
 * platforms' file managers differ it takes Explorer's habits: the address bar turns into a
 * path field when clicked, a secondary click opens a context menu, and Quick access is the
 * user's to edit, starting from the standard folders of the browsed machine's own platform.
 *
 * What the sidebar offers is the browsed machine's own answer, not this browser's: its
 * standard folders as it resolves them, and its locations — Windows' drives under This PC, a
 * Mac's volumes, a Linux root and its mounts under Locations — named the way that platform's
 * file manager names them. Where the sidebar is a drawer (a phone) the same locations hang off a
 * caret at the head of the address bar, so another drive is still one click away. They are asked for
 * again on every open, beside the folder rather than ahead of it (a drive plugged in since
 * shows up; a slow drive never holds the list), and the previous answer stays up until the new
 * one lands. Keys follow the platform the user sits at, not the one being browsed: Explorer's
 * Ctrl+L, Alt+D and F4 edit the address off the Mac, and F5 refreshes everywhere instead of
 * reloading the app.
 *
 * New folder is Finder's: no toolbar button, but the first row of the menu on the list's empty
 * space (the folder on screen), and ⇧⌘N — Ctrl+Shift+N, Explorer's, elsewhere. A browser keeps
 * that chord for a private window and never hands it to the page, so the menu names it only in
 * the desktop app, where it arrives.
 *
 * It is a kit Dialog like any other, so it stacks on the dialogs that host the form variant
 * without anything of its own: a Dialog opened inside another nests over it, one Escape closes
 * the finder and leaves the host dialog open, and closing hands focus back to the trigger.
 *
 * The component stays mounted while closed, so it reopens where it was browsing when the host
 * has no Workspace set yet (the sidebar's new-workspace button picks one after another from the
 * same place); with one set, it reopens revealing that folder in its parent.
 *
 * A folder on another machine that cannot be listed because ssh cannot reach that machine (the
 * machines account reads its link as reconnecting, stopped reconnecting or refused, and the
 * listing came back `dir_not_found`) is the machine's state, not a missing folder: the machine's
 * cover (`MachineCover`, the words a remote conversation uses) stands over the list, and the
 * folder is listed again once ssh reaches the machine.
 *
 * It is written in kit parts, as the kit's settings dialog lays a nav column beside its page: a
 * `Dialog` with the places as ghost `Button`s on the sidebar surface (a `Sheet` on a phone), a
 * toolbar of icon buttons around an `InputGroup` address bar (`BreadcrumbTrail`, a
 * `DropdownMenu` of locations, an `InputGroupInput` while a path is typed), the folder as a
 * `Command` (`CommandInput` filters, `CommandItem` rows), `ContextMenu`s on both panes, `Alert` for
 * a folder that cannot be read and `DialogFooter` for the choice.
 */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import type { DirListResponse } from "@prismshadow/penguin-library-machine/contract";
import type { DesktopPrivacyPane } from "@prismshadow/penguin-library-setting/types";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  CopyIcon,
  DiscIcon,
  DownloadIcon,
  FileTextIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  FolderTreeIcon,
  HardDriveIcon,
  HouseIcon,
  ImageIcon,
  MonitorIcon,
  NetworkIcon,
  PinIcon,
  PinOffIcon,
  PlugIcon,
  PlusIcon,
  RefreshCwIcon,
  ServerIcon,
  TriangleAlertIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  BreadcrumbTrail,
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  FileIcon,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  Separator,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SidebarMenuButton,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  buttonVariants,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import {
  MENU_KEY,
  ROW_MENU_WIDTH,
  RowMenuItems,
  api,
  ApiError,
  S,
  copyAndSay,
  useCloseOutsidePages,
  isElectronRenderer,
  formatDateTime,
  machineLabel,
  nameOnMachine,
  workspaceMachines,
  newEntryName,
  useSessions,
  useMachines,
  toastApiError,
  failureNode,
  machineLink,
} from "@prismshadow/penguin-web/internal";
import type { RowActionItem, WorkspaceMachine } from "@prismshadow/penguin-web/internal";
import { MachineCover, machineAway } from "@prismshadow/penguin-library-session/web";
import {
  EMPTY_HISTORY,
  TYPE_SELECT_RESET_MS,
  addToQuickAccess,
  baseName,
  canGoBack,
  canGoForward,
  clearButton,
  defaultPlaces,
  deniedBox,
  findMadeFolder,
  finderKeyAction,
  finderMenuItems,
  historyStep,
  historyVisit,
  isAbsoluteDirPath,
  isFolder,
  isTypeSelectKey,
  loadQuickAccess,
  locationName,
  locationPlaces,
  newFolderProblem,
  parentOf,
  quickAccessPlaces,
  recentWorkspaces,
  removeFromQuickAccess,
  resolveGoTo,
  saveQuickAccess,
  splitBreadcrumbs,
  stepSelection,
  typeSelectIndex,
  visibleEntries,
} from "./workspace-finder-model";
import type {
  AccessAsk,
  FinderAction,
  FinderMenuItem,
  FinderMenuTarget,
  NavHistory,
  NewFolderProblem,
  Place,
} from "./workspace-finder-model";

/**
 * Lucide has one storage drawing, the drive, so a fixed disk, a volume and a Linux root all take
 * it; the other kinds take the nearest thing it draws — a plug for what is plugged in, the
 * network for a share, a disc for an optical drive.
 */
const PLACE_ICON: Record<Place["key"], LucideIcon> = {
  home: HouseIcon,
  desktop: MonitorIcon,
  documents: FileTextIcon,
  downloads: DownloadIcon,
  pictures: ImageIcon,
  drive: HardDriveIcon,
  volume: HardDriveIcon,
  root: HardDriveIcon,
  removable: PlugIcon,
  network: NetworkIcon,
  optical: DiscIcon,
  folder: FolderIcon,
};

const MENU_ENTRY: Record<
  FinderMenuItem,
  { icon: LucideIcon } & Required<Pick<RowActionItem, "group" | "hotkey">>
> = {
  newFolder: { icon: FolderPlusIcon, group: "open", hotkey: MENU_KEY.newFolder },
  open: { icon: FolderOpenIcon, group: "open", hotkey: MENU_KEY.open },
  choose: { icon: CheckIcon, group: "open", hotkey: MENU_KEY.select },
  addToQuickAccess: { icon: PinIcon, group: "change", hotkey: MENU_KEY.pin },
  removeFromQuickAccess: { icon: PinOffIcon, group: "change", hotkey: MENU_KEY.pin },
  copyPath: { icon: CopyIcon, group: "copy", hotkey: MENU_KEY.copy },
  refresh: { icon: RefreshCwIcon, group: "change", hotkey: MENU_KEY.reload },
};

/**
 * Password managers' opt-out, for the finder's text fields: a path and a folder name are never a
 * login, and a manager's fill button over them would cover the end of what is typed.
 */
const NO_AUTOFILL = {
  autoComplete: "off",
  spellCheck: false,
  "data-1p-ignore": "",
  "data-lpignore": "true",
  "data-bwignore": "",
  "data-form-type": "other",
} as const;

/** Shift+F10 or the menu key: the platform's keyboard path to a context menu. */
function isContextMenuKey(e: { key: string; shiftKey: boolean }): boolean {
  return e.key === "ContextMenu" || (e.shiftKey && e.key === "F10");
}

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
}

/** A touch screen has no double-click to open with, so a tap opens a folder there. */
/** The finder's context-menu areas: the places column, the same places in the phone's sheet, the list. */
type MenuArea = "places" | "sheet" | "list";

/** A folder's row in the list, by its path. */
function rowOf(list: HTMLElement | null, path: string): HTMLElement | null {
  return list?.querySelector<HTMLElement>(`[data-finder-path="${CSS.escape(path)}"]`) ?? null;
}

function isCoarsePointer(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches === true;
}

/** A key that moves the caret in a text field, and the selection in a list. */
const isCaretKey = (key: string) => /^(Arrow|Home|End|Page)/.test(key);

/** What the pane shows: the folder asked for, its listing when it came back, or why it did not. */
interface View {
  path: string;
  listing: DirListResponse | null;
  error: unknown;
}

export function WorkspaceFinder({
  open,
  onClose,
  onChoose,
  onClear,
  projectId,
  workspace,
  machineId,
  chooseMachine,
  agentId,
  title,
  chooseLabel,
  clearLabel,
  clearTitle,
}: {
  open: boolean;
  onClose: () => void;
  /** The chosen folder and the machine it is on (null: this server). */
  onChoose: (path: string, machineId: string | null) => void;
  /** Present when the host offers going back to "no folder" (a temporary Workspace, or the host's own default). */
  onClear?: (machineId: string | null) => void;
  projectId: string;
  /** The host's current value; revealed in its parent on open. */
  workspace: string;
  /** The machine to browse first; null or omitted is this server. */
  machineId?: string | null;
  /** Offer the Machines section. */
  chooseMachine?: boolean;
  /** The Agent a temporary Workspace would belong to: the footer button then shows the folder it would get. */
  agentId?: string;
  /** The dialog's visible title: what the folder is being chosen for. */
  title: string;
  /** The primary button, when the host says what choosing does ("Use as workspace"); "Choose" otherwise. */
  chooseLabel?: string;
  /** The footer button that takes `onClear`. */
  clearLabel: string;
  /** That button's tooltip while the folder it stands for is not known here. */
  clearTitle?: string;
}) {
  const f = S.chat.finder;
  const finalFocus = useCloseOutsidePages(open, onClose);
  // The finder stays drawn from the moment it opens until its close has played out: the dialog's
  // root is always there, so it opens and closes with the kit's modal motion.
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  const isMac = useMemo(isMacPlatform, []);
  const listRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  /** The address bar's root menu: the machine's locations, from the caret before the path. */
  const [rootMenuOpen, setRootMenuOpen] = useState(false);
  const addressRef = useRef<HTMLInputElement>(null);

  /**
   * The machine being browsed. Its own state rather than the prop: choosing a machine re-roots
   * the browser without touching the window's active server — a workspace on another machine
   * is chosen from here, not by going there.
   */
  const [machine, setMachine] = useState<string | null>(machineId ?? null);
  const machineRef = useRef(machine);
  machineRef.current = machine;
  // The machines a workspace can live on: this Project's, from the one live account of the
  // machines (state/machines.tsx) — the list is the local server's own, whichever server the
  // rest of the window is using.
  const machinesAccount = useMachines();
  const machines = useMemo<WorkspaceMachine[]>(
    () => (chooseMachine === true ? workspaceMachines(machinesAccount.state) : []),
    [chooseMachine, machinesAccount.state],
  );
  /**
   * The browsed machine's home listing, asked for with its places: Quick access, the locations,
   * and the platform the pane's copy depends on.
   */
  const [home, setHome] = useState<{ machine: string | null; listing: DirListResponse } | null>(
    null,
  );
  const [view, setView] = useState<View>({ path: "", listing: null, error: null });
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<NavHistory>(EMPTY_HISTORY);
  /** The selected row, by path — survives a reload and a filter that keeps it. */
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  /** The address bar is a path field (clicked, or ⌘⇧G) rather than breadcrumbs; the draft is what it holds. */
  const [addressEditing, setAddressEditing] = useState(false);
  const [addressDraft, setAddressDraft] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  /** Bumped to undo a selection the command made on its own (see the list's `value`). */
  const [commandResync, setCommandResync] = useState(0);
  const typed = useRef({ text: "", at: 0 });
  /** Bumped by every Quick access edit, so the stored edits are read again. */
  const [quickAccessVersion, setQuickAccessVersion] = useState(0);
  /**
   * One context menu for the whole finder, like the Files panel's tree: the row, place or empty
   * space a gesture landed on is resolved from the event and held here while its menu is up. The
   * places column and the list are each a context-menu area of their own over the same content.
   */
  const [menuTarget, setMenuTarget] = useState<FinderMenuTarget | null>(null);
  /** Which area's menu is up: each area is its own menu, so only one of them may show it. */
  const [menuArea, setMenuArea] = useState<MenuArea | null>(null);
  /** The place row a menu opened on: Escape hands focus back to its button. */
  const menuPlace = useRef<HTMLElement | null>(null);
  /**
   * The new-folder row, open over the folder it makes the new one in: the name typed so far,
   * whether the create is on its way, and what the server said when it refused the last one.
   * Any load closes it, a refresh of the same folder included — the row belongs to the listing
   * it was opened over, and Escape or leaving leaves nothing behind.
   */
  const [newFolder, setNewFolder] = useState<{
    dir: string;
    name: string;
    busy: boolean;
    /** Why the folder was not made: a refusal's words, or a failure's with 「[报告问题]」. */
    refusal: ReactNode;
  } | null>(null);
  const newFolderRef = useRef<HTMLInputElement>(null);
  const newFolderNoteId = useId();

  /** Drawn by the desktop shell, which can ask macOS for a refused folder in the app's own name. */
  const inShell = useMemo(
    () => typeof navigator !== "undefined" && isElectronRenderer(navigator.userAgent),
    [],
  );
  /**
   * The "Allow access" exchange and the folder it is about: the shell answers only once the user
   * has answered macOS, and the finder may stand somewhere else by then.
   */
  const [access, setAccess] = useState<{ path: string; ask: AccessAsk } | null>(null);
  /** The shell is not linked to this server right now (503 `shell_unreachable`), so nothing can ask macOS. */
  const [shellUnreachable, setShellUnreachable] = useState(false);

  /**
   * Monotonic id of the newest listing request. Only the newest may publish: navigations race
   * (a double-click, then Back before it lands), and a slow older answer would otherwise
   * relocate the finder after a newer one.
   */
  const loadSeq = useRef(0);

  const load = (
    target: string,
    opts: {
      machine?: string | null;
      record?: boolean;
      /** The row to select once the listing lands, or how to find it in that listing. */
      select?: string | null | ((listing: DirListResponse) => string | null);
      /** Runs once the listing is on screen. */
      onLoaded?: (listing: DirListResponse) => void;
      /** Keeps the new-folder row up while this reload runs (its own create's read-back). */
      keepNewFolder?: boolean;
      /** Handles a failure instead of the pane; true when it did. */
      onError?: (err: unknown) => boolean;
    } = {},
  ) => {
    const m = opts.machine === undefined ? machine : opts.machine;
    const seq = ++loadSeq.current;
    if (opts.keepNewFolder !== true) setNewFolder(null);
    setLoading(true);
    api
      .listDirs(projectId, target, m)
      .then((res) => {
        if (seq !== loadSeq.current) return;
        setView({ path: res.path, listing: res, error: null });
        setSelected(typeof opts.select === "function" ? opts.select(res) : (opts.select ?? null));
        setFilter("");
        if (opts.record !== false) setHistory((h) => historyVisit(h, res.path));
        opts.onLoaded?.(res);
      })
      .catch((err: unknown) => {
        if (seq !== loadSeq.current) return;
        if (opts.onError?.(err) === true) return;
        // The folder that failed is where the finder now stands: its breadcrumbs lead back
        // up, and Back returns to where it came from.
        setView({ path: target, listing: null, error: err });
        setSelected(null);
        setFilter("");
        if (opts.record !== false && target !== "") setHistory((h) => historyVisit(h, target));
      })
      .finally(() => {
        if (seq === loadSeq.current) setLoading(false);
      });
  };

  /** Monotonic id of the newest home request: an older answer landing late never replaces it. */
  const homeSeq = useRef(0);

  /**
   * Asks machine `m` for its home listing with its places — every time, not once per machine:
   * a drive plugged in, or a folder moved, since the last ask has to show up, and the server
   * keeps a repeat cheap. It is a request of its own beside the folder's, so the list never
   * waits on the places being found. Whatever the sidebar shows stays up until the answer
   * lands (or for good, if it fails), rather than emptying for the length of a request.
   */
  const loadHome = (m: string | null) => {
    const seq = ++homeSeq.current;
    api
      .listDirs(projectId, "", m, { places: true })
      .then((listing) => {
        if (seq === homeSeq.current && machineRef.current === m) setHome({ machine: m, listing });
      })
      .catch(() => undefined);
  };

  /** Re-roots the finder on another machine: its home (or `target` there), a fresh history. */
  const switchMachine = (next: string | null, target = "") => {
    setMachine(next);
    machineRef.current = next;
    setHome(null);
    setHistory(EMPTY_HISTORY);
    load(target, { machine: next });
    loadHome(next);
  };

  // Each open: reveal the host's folder in its parent (on the host's machine), otherwise pick
  // up where the finder was — refreshed, since the disk may have moved on while it was closed.
  // The effect also runs as the page around an open finder comes back to the screen: not an opening.
  const wasOpen = useRef(false);
  useEffect(() => {
    const opens = open && !wasOpen.current;
    wasOpen.current = open;
    if (!open) {
      // The root menu's state outlives its panel, which unmounts with the finder: left set, the
      // next open would pop the menu up again and pull focus into it.
      setRootMenuOpen(false);
      // A name half typed when the finder closed is not waiting for the next open.
      setNewFolder(null);
    }
    if (!opens) return;
    setAddressEditing(false);
    setSidebarOpen(false);
    const ws = workspace.trim();
    if (ws !== "" && isAbsoluteDirPath(ws)) {
      const m = machineId ?? null;
      if (m !== machine) {
        setMachine(m);
        machineRef.current = m;
        setHome(null);
      }
      setHistory(EMPTY_HISTORY);
      const parent = parentOf(ws);
      load(parent ?? ws, { machine: m, select: parent === null ? null : ws });
      loadHome(m);
    } else if (view.listing === null && view.error === null) {
      load("");
      loadHome(machine);
    } else {
      load(view.path, { record: false, select: selected });
      loadHome(machine);
    }
    // Keyed on `open` alone: this is what opening does, not a reaction to the props moving
    // while the finder is up.
  }, [open]);

  /**
   * The `agent_state` directory of the Agent a temporary Workspace would belong to, from that
   * Agent's config on this server: the footer button's path is built from it. Kept per Agent,
   * the way the home listing is kept per machine. Read only while this server is browsed: the
   * hint names no folder on another machine, and the Agent of that id over there is not this
   * one.
   */
  const [agentState, setAgentState] = useState<{ agentId: string; dir: string } | null>(null);
  useEffect(() => {
    if (!open || machine !== null || agentId === undefined || agentState?.agentId === agentId)
      return;
    let cancelled = false;
    void api
      .getAgentConfig(projectId, agentId, null)
      .then((res) => {
        if (!cancelled) setAgentState({ agentId, dir: res.stateDir });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // Not keyed on `agentState`, which is what this fills in.
  }, [open, machine, agentId, projectId]);

  const { workspaceLatestByAgent } = useSessions();
  const recents = useMemo(
    () =>
      recentWorkspaces(workspaceLatestByAgent, (id) =>
        chooseMachine === true
          ? id === null || machines.some((m) => m.selectable && m.id === id)
          : id === machine,
      ),
    [workspaceLatestByAgent, chooseMachine, machines, machine],
  );
  const homeListing = home?.machine === machine ? home.listing : null;
  const defaults = useMemo(() => defaultPlaces(homeListing), [homeListing]);
  const locations = useMemo(() => locationPlaces(homeListing), [homeListing]);
  // Re-read on every edit (the version) and on switching machines: each machine keeps its own.
  const quickAccess = useMemo(
    () => quickAccessPlaces(defaults, loadQuickAccess(machine)),
    [defaults, machine, quickAccessVersion],
  );
  /**
   * The Machines section shows whenever this surface offers machines at all, not only when
   * more than one is reachable: a control that disappears when the answer is "just this one"
   * reads as a missing feature.
   */
  const machineSection = chooseMachine === true && machines.length > 0;

  const entries = useMemo(
    () => visibleEntries(view.listing?.entries ?? [], filter),
    [view.listing, filter],
  );
  const selIndex = selected === null ? -1 : entries.findIndex((e) => e.path === selected);
  const selectedEntry = selIndex === -1 ? null : (entries[selIndex] ?? null);
  const chooseTarget = selectedEntry?.path ?? view.listing?.path ?? null;
  const platform = view.listing?.platform ?? homeListing?.platform;
  const crumbs = splitBreadcrumbs(view.path);

  // Keep the selected row in sight as the keyboard moves it.
  useEffect(() => {
    if (selected === null) return;
    rowOf(listRef.current, selected)?.scrollIntoView({ block: "nearest" });
  }, [selected, open]);

  // A folder ssh could not list while ssh cannot reach the machine: the machine's state, said by
  // its cover; once ssh reaches it again the folder is listed again. A folder that still cannot
  // be listed then is missing, and says so.
  const link =
    machine === null ? null : machineLink(machinesAccount.state, machinesAccount.settled, machine);
  const sshAway =
    link === "reconnecting" || link === "reconnectStopped" || link === "signInRefused";
  const unlisted = view.error instanceof ApiError && view.error.code === "dir_not_found";
  const listingAway = unlisted && sshAway;
  const awayBefore = useRef(false);
  useEffect(() => {
    const was = awayBefore.current;
    awayBefore.current = listingAway;
    if (was && !listingAway && unlisted && open) load(view.path, { record: false });
    // Keyed on the reading alone: the machine coming back is what reads the folder again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listingAway]);

  // Closed, render nothing: the finder stays mounted to keep its place, and every picker's
  // copy re-renders with the Sessions list, which changes far more often than it is opened.
  // Unmounting the dialog is itself a close path (focus handed back).
  /**
   * A menu opened from the keyboard starts on its first item, where the arrow keys take over.
   * The popup may mount in the commit that opens the menu or in a later one, so whichever comes
   * last does it: the effect on opening, or the popup's ref as it mounts.
   */
  const menuFromKeys = useRef(false);
  const menuPopupRef = useRef<HTMLDivElement | null>(null);
  const menuFirstFrame = useRef(0);
  const startOnFirstItem = () => {
    const popup = menuPopupRef.current;
    if (popup === null || !menuFromKeys.current) return;
    menuFromKeys.current = false;
    const first = () =>
      popup.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])');
    first()?.focus();
    // The menu moves focus to itself once it has opened; take it back to the item.
    cancelAnimationFrame(menuFirstFrame.current);
    menuFirstFrame.current = requestAnimationFrame(() => first()?.focus());
  };
  const onMenuPopup = (popup: HTMLDivElement | null) => {
    menuPopupRef.current = popup;
    startOnFirstItem();
  };
  useEffect(() => {
    if (menuArea !== null) startOnFirstItem();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuArea]);
  useEffect(() => () => cancelAnimationFrame(menuFirstFrame.current), []);

  if (!present) return <Dialog open={false} />;

  /*
   * Relative moves (back, forward, parent, open) wait for the folder on screen to be the one
   * loaded: they are computed from it, so a second press while the first is in flight would
   * resend the same target — two presses of "parent" climbing one level. Absolute ones (a
   * place, a breadcrumb, a typed path) name their target outright and may supersede a load.
   */
  const step = (delta: -1 | 1) => {
    if (loading) return;
    const next = historyStep(history, delta);
    const target = next.entries[next.index];
    if (next === history || target === undefined) return;
    setHistory(next);
    // Back from a subfolder selects it, the way Finder does.
    load(target, { record: false, select: view.path });
  };

  const goParent = () => {
    if (loading) return;
    const parent = view.listing?.parent ?? parentOf(view.path);
    if (parent !== null) load(parent, { select: view.path });
  };

  const openEntry = (path: string) => {
    if (!loading) load(path);
  };

  const choose = () => {
    if (chooseTarget === null || loading) return;
    onChoose(chooseTarget, machine);
  };

  /** Re-reads the folder on screen, keeping the selection; not a visit, so history stays put. */
  const refresh = () => {
    const path = view.listing?.path ?? view.path;
    if (path !== "") load(path, { record: false, select: selected });
  };

  /** Opens the new-folder row over the folder on screen, or returns to the one already open. */
  const beginNewFolder = () => {
    const dir = view.listing?.path;
    if (dir === undefined || loading) return;
    if (newFolder?.dir === dir) {
      newFolderRef.current?.focus();
      return;
    }
    setNewFolder({ dir, name: "", busy: false, refusal: null });
  };

  /**
   * Escape or the row's ×: the row goes, and nothing was made. Not while the create is on its
   * way — the folder may be made all the same, and the row stays to say what became of it.
   */
  const cancelNewFolder = () => {
    if (newFolder?.busy === true) return;
    setNewFolder(null);
    filterRef.current?.focus();
  };

  const newFolderName = newFolder === null ? "" : newEntryName(newFolder.name);
  const newFolderIssue: NewFolderProblem | null =
    newFolder === null
      ? null
      : newFolderProblem(newFolderName, view.listing?.entries ?? [], view.listing?.platform);

  /**
   * Makes the folder the row names, through the Files panel's own create on the browsed machine
   * (a machine's own server answers for its disk). Made, the folder is read back and selected —
   * not opened — so Choose takes it with one more press, and the keyboard is back on the list.
   * The disk may list it in another form than it was typed (findMadeFolder); one the listing does
   * not show at all keeps the row open saying so, rather than leaving Choose on the folder around
   * it. A name taken meanwhile — a folder made elsewhere since the listing — is read back too, and
   * the folder already there is selected with the reason kept under the row. Any other refusal
   * keeps the row on the name with the reason under it. A navigation meanwhile wins: the folder is
   * made, and the finder stays where the user went.
   */
  const createFolder = () => {
    const draft = newFolder;
    if (draft === null || draft.busy || newFolderName === "" || newFolderIssue !== null) return;
    const name = newFolderName;
    const dir = draft.dir;
    const seq = loadSeq.current;
    const platform = view.listing?.platform;
    /** The row put back over the reloaded listing, saying `refusal`. */
    const keepRow = (refusal: string) =>
      setNewFolder({ dir, name: draft.name, busy: false, refusal });
    setNewFolder({ ...draft, busy: true, refusal: null });
    api
      .createWorkspaceDirEntry(
        { projectId, workspace: dir, machineId: machine },
        { path: name, kind: "dir" },
      )
      .then(() => {
        if (seq !== loadSeq.current) return;
        load(dir, {
          record: false,
          keepNewFolder: true,
          select: (res) => findMadeFolder(res.entries, name, platform)?.path ?? null,
          onLoaded: (res) => {
            if (findMadeFolder(res.entries, name, platform) === null) {
              keepRow(f.newFolderNotListed(name));
              return;
            }
            setNewFolder(null);
            filterRef.current?.focus();
          },
        });
      })
      .catch((err: unknown) => {
        if (seq !== loadSeq.current) return;
        if (err instanceof ApiError && err.code === "target_exists") {
          load(dir, {
            record: false,
            keepNewFolder: true,
            select: (res) => findMadeFolder(res.entries, name, platform)?.path ?? null,
            onLoaded: () => keepRow(f.newFolderExists(name)),
          });
          return;
        }
        const refusal = failureNode(err, {
          what: "a folder could not be made",
          privatePaths: [dir],
        });
        setNewFolder((cur) => (cur?.dir === dir ? { ...cur, busy: false, refusal } : cur));
      });
  };

  /**
   * "Allow access": the shell reads the refused folder in the app's own name, which is what
   * makes macOS ask. Granted, the folder is read again — unless the finder has moved on while
   * macOS waited for the user. A server with no shell to ask turns the box into the
   * explanation a browser tab gets.
   */
  const askAccess = () => {
    const target = view.path;
    const seq = loadSeq.current;
    /** Records the answer, unless the exchange on record is already another folder's. */
    const settle = (ask: AccessAsk | null) =>
      setAccess((cur) => {
        if (cur?.path !== target) return cur;
        return ask === null ? null : { path: target, ask };
      });
    setAccess({ path: target, ask: { phase: "asking" } });
    api
      .requestDirAccess(projectId, target)
      .then((res) => {
        settle({ phase: "asked", packaged: res.packaged });
        if (res.granted && loadSeq.current === seq) load(target, { record: false });
      })
      .catch((err: unknown) => {
        settle(null);
        if (
          err instanceof ApiError &&
          (err.code === "shell_unreachable" || err.code === "desktop_shell_only")
        )
          setShellUnreachable(true);
        else toastApiError(err, { privatePaths: [target] });
      });
  };

  const openSystemSettings = (pane: DesktopPrivacyPane) => {
    void api
      .openPrivacySettings(pane)
      .catch((err: unknown) => toastApiError(err, { privatePaths: [view.path] }));
  };

  /** The address bar becomes a path field holding the folder on screen, ready to be typed over. */
  const editAddress = () => {
    setAddressDraft(view.listing?.path ?? view.path);
    setAddressEditing(true);
    // The field replaces the segments and the caret before them, menu and all.
    setRootMenuOpen(false);
  };

  /** A location from the address bar's root menu: opened like a sidebar place, as a visit. */
  const openLocation = (path: string) => {
    setRootMenuOpen(false);
    setSidebarOpen(false);
    load(path);
    // The panel is gone and took focus with it; the list is where the keyboard picks up.
    filterRef.current?.focus();
  };

  /** Leaves the field as it was: Escape, or focus moving elsewhere, as in Explorer. */
  const cancelAddress = () => {
    setAddressEditing(false);
  };

  const commitAddress = () => {
    const target = resolveGoTo(addressDraft, homeListing?.path ?? null);
    setAddressEditing(false);
    filterRef.current?.focus();
    if (target === "" || target === view.listing?.path) return;
    load(target, {
      // A path that is not there (or not a path) keeps the finder where it was; a folder that
      // is there and refuses to be read is somewhere, and the pane says why it shows nothing.
      onError: (err) => {
        if (err instanceof ApiError && err.code === "dir_permission_denied") return false;
        toast.error(S.chat.workspaceDirInvalid);
        return true;
      },
    });
  };

  /**
   * Whether `path` on machine `m` is in that machine's Quick access. For the machine being
   * browsed that is the list the sidebar shows; another machine's defaults are unknown from
   * here (its home is not listed), so only the folders added there count.
   */
  const inQuickAccess = (path: string, m: string | null): boolean =>
    (m === machine ? quickAccess : quickAccessPlaces([], loadQuickAccess(m))).some(
      (p) => p.path === path,
    );

  const editQuickAccess = (path: string, m: string | null, add: boolean) => {
    const base = m === machine ? defaults : [];
    const current = loadQuickAccess(m);
    const next = add
      ? addToQuickAccess(current, base, path)
      : removeFromQuickAccess(current, base, path);
    if (next === current) return;
    saveQuickAccess(m, next);
    setQuickAccessVersion((v) => v + 1);
  };

  const closeMenu = () => {
    setMenuArea(null);
  };

  const runMenuItem = (item: FinderMenuItem, target: FinderMenuTarget) => {
    closeMenu();
    switch (item) {
      case "newFolder":
        // The name field takes focus as it opens, so the list does not take it back.
        beginNewFolder();
        return;
      case "open":
        if (target.machine === machine) load(target.path);
        else switchMachine(target.machine, target.path);
        break;
      case "choose":
        onChoose(target.path, target.machine);
        return;
      case "addToQuickAccess":
      case "removeFromQuickAccess":
        editQuickAccess(target.path, target.machine, item === "addToQuickAccess");
        break;
      case "copyPath":
        void copyAndSay(target.path);
        break;
      case "refresh":
        refresh();
        break;
    }
    // The panel is gone and took focus with it; the list is where the keyboard picks up.
    filterRef.current?.focus();
  };

  const menuLabel = (item: FinderMenuItem, target: FinderMenuTarget): string => {
    switch (item) {
      case "newFolder":
        return S.files.newFolder;
      case "open":
        return f.open;
      case "choose":
        return target.kind === "here" ? f.chooseCurrent : f.chooseThis;
      case "addToQuickAccess":
        return f.addToQuickAccess;
      case "removeFromQuickAccess":
        return f.removeFromQuickAccess;
      case "copyPath":
        return f.copyPath;
      case "refresh":
        return f.refresh;
    }
  };

  /**
   * The folder on screen, as the list's empty space stands for it: the one listed, or the one
   * whose listing failed — still somewhere, whose menu says why nothing can be made in it.
   * Nothing before the first answer lands.
   */
  const hereTarget = (): FinderMenuTarget | null => {
    if (view.listing !== null) return { kind: "here", path: view.listing.path, machine };
    if (view.error !== null && view.path !== "") {
      return { kind: "here", path: view.path, machine, unreadable: true };
    }
    return null;
  };

  /**
   * What a gesture landed on, read from the data attributes the rows, places and the list
   * itself carry. The list's own empty space stands for the folder on screen; anything else
   * (the text fields, the toolbar) resolves to nothing, so its native menu — paste, for a
   * path — is left alone.
   */
  const menuTargetAt = (
    at: EventTarget | null,
  ): { target: FinderMenuTarget; el: HTMLElement } | null => {
    const el =
      at instanceof Element
        ? at.closest<HTMLElement>("[data-finder-path], [data-finder-here]")
        : null;
    if (el === null) return null;
    const path = el.dataset.finderPath;
    if (path === undefined) {
      const here = hereTarget();
      return here === null ? null : { target: here, el };
    }
    const on = el.dataset.finderMachine;
    return {
      target: {
        kind: el.dataset.finderKind === "file" ? "file" : "folder",
        path,
        machine: on === undefined ? machine : on === "" ? null : on,
      },
      el,
    };
  };

  /**
   * A secondary click, a touch press-and-hold, or Shift+F10 on a context-menu area: what it
   * landed on becomes the menu's target, and a gesture on nothing of the finder's (a heading, a
   * button) opens nothing and leaves the native menu alone.
   */
  const onAreaContextMenu = (e: ReactMouseEvent & { preventBaseUIHandler?: () => void }) => {
    const hit = menuTargetAt(e.target);
    if (hit === null) {
      e.preventBaseUIHandler?.();
      return;
    }
    // A list row the menu opens on becomes the selection, as in Explorer — so Choose in the
    // footer and the menu's own rows agree about which folder is meant.
    if (hit.target.kind === "folder" && hit.el.getAttribute("role") === "option") {
      setSelected(hit.target.path);
    }
    menuPlace.current = hit.el.getAttribute("role") === "option" ? null : hit.el;
    setMenuTarget(hit.target);
  };

  /**
   * A touch screen replays the held press as a click once the finger lifts, and a tap on a row
   * opens it: swallowed while the menu is up, so opening the menu does not also open the folder.
   */
  const swallowWhileMenu = (e: ReactMouseEvent) => {
    if (menuArea === null) return;
    e.preventDefault();
    e.stopPropagation();
  };

  /**
   * Shift+F10 / the menu key from the list: the selected row's menu, or the open folder's. The
   * gesture is replayed as a secondary click on the row (or the list's corner), which is where the
   * menu then hangs.
   */
  const openMenuFromList = () => {
    menuFromKeys.current = true;
    const row = selected === null ? null : rowOf(listRef.current, selected);
    const el = row ?? listRef.current;
    if (el === null) return;
    const r = el.getBoundingClientRect();
    el.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: r.left + 24,
        clientY: row !== null ? r.bottom : r.top + 8,
      }),
    );
  };

  const run = (action: FinderAction) => {
    switch (action) {
      case "down":
      case "up": {
        const i = stepSelection(entries, selIndex, action === "down" ? 1 : -1);
        const entry = entries[i];
        if (entry !== undefined) setSelected(entry.path);
        return;
      }
      case "first":
      case "last": {
        const entry = entries[stepSelection(entries, -1, action === "first" ? 1 : -1)];
        if (entry !== undefined) setSelected(entry.path);
        return;
      }
      case "open":
        if (selectedEntry !== null && isFolder(selectedEntry)) openEntry(selectedEntry.path);
        return;
      case "parent":
        goParent();
        return;
      case "back":
        step(-1);
        return;
      case "forward":
        step(1);
        return;
      case "goto":
        if (addressEditing) {
          cancelAddress();
          filterRef.current?.focus();
        } else editAddress();
        return;
      case "choose":
        choose();
        return;
      case "refresh":
        refresh();
        return;
      case "newFolder":
        beginNewFolder();
        return;
    }
  };

  const typeSelect = (ch: string) => {
    const now = Date.now();
    const prev = typed.current;
    const text = now - prev.at > TYPE_SELECT_RESET_MS ? ch : prev.text + ch;
    typed.current = { text, at: now };
    const entry = entries[typeSelectIndex(entries, text.trimStart())];
    if (entry !== undefined) setSelected(entry.path);
  };

  /**
   * One key map for the whole finder. The list owns its arrows, Enter and type-to-select; the
   * filter box steers the list with Up/Down like a combobox; the Finder chords work from
   * anywhere except that a text field keeps its own ⌘/Ctrl+arrows (they move the caret there).
   */
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    const inList = target === listRef.current;
    const inFilter = target === filterRef.current;
    const action = finderKeyAction(e, isMac, inList);
    // F5 is the finder's wherever focus is in it — a typed path and a menu portaled out of it
    // included: let through, it reloads the whole app and the dialog with it.
    if (action === "refresh") {
      e.preventDefault();
      e.stopPropagation();
      run(action);
      return;
    }
    // A menu portaled to body is still a React child of the band that opened it (the address
    // bar's root menu is the toolbar's), so its keys bubble through here: its arrows and Enter
    // are the menu's, not the list's.
    if (!e.currentTarget.contains(target)) return;
    // The new-folder field is a name being typed: its keys are its own (Enter and Escape it
    // handles itself), so no chord moves the finder out from under it.
    if (target === newFolderRef.current) return;
    if ((inList || inFilter) && isContextMenuKey(e)) {
      e.preventDefault();
      openMenuFromList();
      return;
    }
    // The address field is a path being typed: only its own chords (which close it) apply.
    const inAddress = target === addressRef.current;
    if (action === null) {
      if (inList && isTypeSelectKey(e)) {
        e.preventDefault();
        typeSelect(e.key);
      }
      return;
    }
    if (inAddress && action !== "goto") return;
    const listKey = action === "up" || action === "down" || action === "first" || action === "last";
    if (listKey && !inList && !inFilter) return;
    e.preventDefault();
    e.stopPropagation();
    run(action);
  };

  const permissionDenied =
    view.error instanceof ApiError && view.error.code === "dir_permission_denied";
  const machineCover = listingAway && machine !== null && (
    <MachineCover
      projectId={projectId}
      reading={{
        alias:
          machinesAccount.state?.machines.find((m) => !m.local && m.machineId === machine)?.alias ??
          machine,
        connected: false,
        away: machineAway(machinesAccount.state, machinesAccount.settled, machine),
        stopped: null,
        cached: false,
      }}
      note={S.files.machineAwayNote}
    />
  );

  const placeLabel = (place: Place): string => {
    switch (place.key) {
      case "home":
      case "folder":
        return place.label;
      case "desktop":
      case "documents":
      case "downloads":
      case "pictures":
        // Finder's Chinese word for Documents is not Explorer's or Files': each machine's own.
        return place.key === "documents" && platform === "darwin"
          ? f.documentsMac
          : f.places[place.key];
      default:
        return locationName(place, f);
    }
  };

  const currentFolder = view.listing?.path ?? null;
  const canAddCurrent = currentFolder !== null && !inQuickAccess(currentFolder, machine);

  /** A place in the column: a ghost button, on the accent fill while its folder is on screen. */
  const place = ({
    key,
    icon: Icon,
    label,
    title: fullTitle,
    active,
    onClick,
    extra,
    disabled = false,
    folder,
    onRemove,
  }: {
    key: string;
    icon: LucideIcon;
    label: string;
    /** The tooltip, when it shows more than the label (a folder's full path). */
    title?: string;
    active: boolean;
    onClick: () => void;
    extra?: ReactNode;
    disabled?: boolean;
    /** The folder the row opens, and its machine: what the context menu acts on. Machine rows have none. */
    folder?: { path: string; machine: string | null };
    /** Quick access rows: the hover button that takes the row out. */
    onRemove?: () => void;
  }) => {
    const button = (
      <SidebarMenuButton
        isActive={active}
        disabled={disabled}
        aria-current={active ? "true" : undefined}
        onClick={() => {
          setSidebarOpen(false);
          onClick();
        }}
        className={onRemove !== undefined ? "pe-8" : undefined}
      >
        <Icon className="text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {extra}
      </SidebarMenuButton>
    );
    return (
      <li
        key={key}
        className="group/place relative"
        {...(folder !== undefined
          ? {
              "data-finder-path": folder.path,
              "data-finder-kind": "folder",
              ...(folder.machine !== machine
                ? { "data-finder-machine": folder.machine ?? "" }
                : {}),
            }
          : {})}
      >
        {fullTitle !== undefined && fullTitle !== label ? (
          <Tooltip>
            <TooltipTrigger render={button} />
            <TooltipContent side="right" className="max-w-96 font-mono wrap-anywhere">
              {fullTitle}
            </TooltipContent>
          </Tooltip>
        ) : (
          button
        )}
        {/* Revealed on hover and on keyboard focus; a touch screen removes through the row's
            press-and-hold menu instead, which offers the same action. */}
        {onRemove !== undefined && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={f.removeNamed(label)}
                  onClick={onRemove}
                  className="absolute top-1/2 end-1 -translate-y-1/2 opacity-0 group-hover/place:opacity-100 focus-visible:opacity-100"
                />
              }
            >
              <XIcon />
            </TooltipTrigger>
            <TooltipContent>{f.removeFromQuickAccess}</TooltipContent>
          </Tooltip>
        )}
      </li>
    );
  };

  const placeGroup = (heading: string, rows: ReactNode, action?: ReactNode) => (
    <div className="flex flex-col gap-1">
      <div className="flex h-6 items-center justify-between ps-2">
        <p className="text-xs font-medium text-muted-foreground">{heading}</p>
        {action}
      </div>
      <ul className="flex flex-col gap-px">{rows}</ul>
    </div>
  );

  const places = (
    <div className="flex flex-col gap-4">
      {/* Quick access stays up, even emptied, while there is a folder on screen to add back. */}
      {(quickAccess.length > 0 || currentFolder !== null) &&
        placeGroup(
          f.quickAccess,
          quickAccess.map((p) =>
            place({
              key: `quick:${p.path}`,
              icon: PLACE_ICON[p.key],
              label: placeLabel(p),
              title: p.path,
              active: view.path === p.path,
              onClick: () => load(p.path),
              folder: { path: p.path, machine },
              onRemove: () => editQuickAccess(p.path, machine, false),
            }),
          ),
          currentFolder !== null && canAddCurrent && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={f.addCurrentToQuickAccess}
                    onClick={() => editQuickAccess(currentFolder, machine, true)}
                  />
                }
              >
                <PlusIcon />
              </TooltipTrigger>
              <TooltipContent>{f.addCurrentToQuickAccess}</TooltipContent>
            </Tooltip>
          ),
        )}
      {/* The machine's locations, apart from Quick access as every file manager keeps them:
          Windows' drives under This PC, a Mac's volumes or a Linux root and its mounts under
          Locations. */}
      {locations.length > 0 &&
        placeGroup(
          homeListing?.platform === "win32" ? f.thisPc : f.locations,
          locations.map((p) =>
            place({
              key: `location:${p.path}`,
              icon: PLACE_ICON[p.key],
              label: placeLabel(p),
              title: p.path,
              active: view.path === p.path,
              onClick: () => load(p.path),
              folder: { path: p.path, machine },
            }),
          ),
        )}
      {recents.length > 0 &&
        placeGroup(
          f.recent,
          recents.map((r) =>
            place({
              key: `recent:${r.machineId ?? ""}:${r.path}`,
              icon: ClockIcon,
              label: nameOnMachine(
                baseName(r.path),
                r.machineId === null ? null : machineLabel(machines, r.machineId),
              ),
              title: r.path,
              active: r.machineId === machine && view.path === r.path,
              onClick: () =>
                r.machineId === machine ? load(r.path) : switchMachine(r.machineId, r.path),
              folder: { path: r.path, machine: r.machineId },
            }),
          ),
        )}
      {/* Choosing a machine re-roots the finder at that machine's home: a path is only
          meaningful on the machine it is on, so carrying the current one across would be a
          path that likely does not exist there. */}
      {machineSection &&
        placeGroup(
          f.machines,
          machines.map((entry, index) =>
            place({
              key: entry.selectable
                ? `machine:${entry.id ?? "local"}`
                : `machine-unusable:${index}`,
              icon: ServerIcon,
              label: entry.label,
              active: entry.selectable && entry.id === machine,
              onClick: () => {
                if (entry.id !== machine) switchMachine(entry.id);
              },
              extra: entry.local ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {S.chat.workspaceHere}
                </span>
              ) : entry.reason !== undefined ? (
                // A machine that cannot be browsed says why on its own row, where the question
                // is asked.
                <span className="shrink-0 text-xs text-muted-foreground">
                  {S.chat.workspaceMachineWhy[entry.reason]}
                </span>
              ) : undefined,
              disabled: !entry.selectable,
            }),
          ),
        )}
    </div>
  );

  const shortcut = (mac: string, other: string) => (isMac ? mac : other);
  const editChord = shortcut("⌘⇧G", "Ctrl+Shift+G");
  /** The hint beside the menu's New folder: only where the chord reaches the page (see the header). */
  const newFolderChord = inShell ? shortcut("⇧⌘N", "Ctrl+Shift+N") : undefined;
  const parentPath = view.listing?.parent ?? parentOf(view.path);

  /** An icon-only toolbar button: its name is its tooltip, with the chord that does the same. */
  const toolButton = ({
    label,
    hint,
    icon,
    disabled = false,
    onClick,
    className,
  }: {
    label: string;
    hint?: string;
    icon: ReactNode;
    disabled?: boolean;
    onClick: () => void;
    className?: string;
  }) => (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            className={className}
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipContent>{hint === undefined ? label : `${label} (${hint})`}</TooltipContent>
    </Tooltip>
  );

  /**
   * The address bar: an input group holding the path as a breadcrumb trail (a crumb opens that
   * folder; a long path folds its middle into "…"), the machine's locations behind a caret, and
   * the folder mark that turns the bar into a text field holding the whole path, as Explorer's
   * does. Enter goes there; Escape or leaving the field puts the crumbs back.
   */
  const addressBar = (
    <InputGroup className="min-w-0 flex-1">
      <InputGroupAddon>
        <Tooltip>
          <TooltipTrigger
            render={
              <InputGroupButton
                size="icon-xs"
                aria-label={f.editPath}
                aria-pressed={addressEditing}
                onClick={addressEditing ? undefined : editAddress}
              />
            }
          >
            <FolderIcon />
          </TooltipTrigger>
          <TooltipContent>{`${f.editPath} (${editChord})`}</TooltipContent>
        </Tooltip>
        {/* The machine's locations from the bar itself, only where the sidebar that lists them is
            a drawer (a phone): beside the sidebar the caret said nothing the column does not,
            and stood between the folder mark and the path as a third glyph. */}
        {!addressEditing && locations.length > 0 && (
          <DropdownMenu open={rootMenuOpen} onOpenChange={setRootMenuOpen}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <InputGroupButton
                        size="icon-xs"
                        aria-label={f.switchLocation}
                        className="md:hidden"
                      />
                    }
                  />
                }
              >
                <ChevronDownIcon />
              </TooltipTrigger>
              <TooltipContent>{f.switchLocation}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="start" aria-label={f.switchLocation}>
              {locations.map((p) => {
                const PlaceIcon = PLACE_ICON[p.key];
                return (
                  <DropdownMenuItem key={p.path} onClick={() => openLocation(p.path)}>
                    <PlaceIcon />
                    {placeLabel(p)}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </InputGroupAddon>
      {addressEditing ? (
        <InputGroupInput
          ref={addressRef}
          autoFocus
          value={addressDraft}
          aria-label={f.address}
          placeholder={f.addressPlaceholder}
          {...NO_AUTOFILL}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setAddressDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              e.preventDefault();
              commitAddress();
            } else if (e.key === "Escape") {
              // Puts the crumbs back; it does not close the finder.
              e.preventDefault();
              e.stopPropagation();
              cancelAddress();
              filterRef.current?.focus();
            }
          }}
          className="font-mono"
        />
      ) : (
        <>
          <BreadcrumbTrail
            aria-label={f.path}
            className="min-w-0 shrink px-1"
            items={crumbs.map((crumb) => ({
              label: crumb.label === "" ? "/" : crumb.label,
              render: <button type="button" onClick={() => load(crumb.path)} />,
            }))}
          />
          {/* The empty stretch after the path: the widest click target for typing one. A pointer
              affordance only — the folder mark is the same action for the keyboard, and
              ⌘⇧G / Ctrl+Shift+G reaches it from anywhere. */}
          <div aria-hidden onClick={editAddress} className="h-full min-w-4 flex-1 cursor-text" />
        </>
      )}
    </InputGroup>
  );

  // Leaving the path field puts the crumbs back: a cancel, never a commit (Enter is the commit).
  const toolbar = (
    <div
      className="flex shrink-0 items-center gap-1 border-b p-2"
      onBlur={(e) => {
        if (addressEditing && e.target === addressRef.current) cancelAddress();
      }}
    >
      {toolButton({
        label: sidebarOpen ? f.hideSidebar : f.showSidebar,
        icon: <FolderTreeIcon />,
        onClick: () => setSidebarOpen((v) => !v),
        className: "md:hidden",
      })}
      {toolButton({
        label: f.back,
        hint: shortcut("⌘[", "Ctrl+["),
        icon: <ArrowLeftIcon />,
        disabled: !canGoBack(history),
        onClick: () => step(-1),
      })}
      {toolButton({
        label: f.forward,
        hint: shortcut("⌘]", "Ctrl+]"),
        icon: <ArrowRightIcon />,
        disabled: !canGoForward(history),
        onClick: () => step(1),
        className: "max-sm:hidden",
      })}
      {toolButton({
        label: f.up,
        hint: shortcut("⌘↑", "Alt+↑"),
        icon: <ArrowUpIcon />,
        disabled: parentPath === null,
        onClick: goParent,
      })}
      {addressBar}
      {/* Refresh is also on the list's context menu, which is where a phone reaches it. */}
      {toolButton({
        label: f.refresh,
        hint: "F5",
        icon: <RefreshCwIcon />,
        disabled: currentFolder === null && view.error === null,
        onClick: refresh,
        className: "max-sm:hidden",
      })}
    </div>
  );

  /**
   * The new-folder row, standing where the list's first row does: the folder mark, the name
   * field and the × that closes it. Enter makes the folder and Escape closes the row (the finder
   * stays open). The reason a name cannot be used reads under the field as a field description.
   */
  const newFolderNote =
    newFolder === null
      ? null
      : newFolderIssue?.kind === "invalid"
        ? f.newFolderInvalid(newFolderIssue.chars)
        : newFolderIssue?.kind === "trailing"
          ? f.newFolderTrailing
          : newFolderIssue?.kind === "reserved"
            ? f.newFolderReserved(newFolderIssue.name)
            : newFolderIssue?.kind === "hidden"
              ? f.newFolderHidden
              : newFolderIssue?.kind === "exists"
                ? f.newFolderExists(newFolderIssue.name)
                : newFolder.refusal;
  const newFolderRow = newFolder !== null && newFolder.dir === currentFolder && (
    <div className="flex items-start gap-2 border-b px-3 py-2">
      <FileIcon type="folder" className="mt-2" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Input
          ref={newFolderRef}
          autoFocus
          value={newFolder.name}
          readOnly={newFolder.busy}
          aria-label={S.files.newFolderName}
          aria-invalid={newFolderNote !== null ? true : undefined}
          aria-describedby={newFolderNote !== null ? newFolderNoteId : undefined}
          aria-busy={newFolder.busy}
          placeholder={f.newFolderPlaceholder}
          {...NO_AUTOFILL}
          onChange={(e) => {
            const name = e.target.value;
            setNewFolder((cur) => (cur === null ? cur : { ...cur, name, refusal: null }));
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              e.preventDefault();
              createFolder();
            } else if (e.key === "Escape") {
              // Closes the row (unless its create is on its way); never the finder.
              e.preventDefault();
              e.stopPropagation();
              cancelNewFolder();
            } else keepCaretKeys(e, false);
          }}
        />
        {/* A polite live region, there before it has anything to say: a note that comes and
            goes as the name is typed is read out when the typing pauses, not over it. */}
        <p
          id={newFolderNoteId}
          aria-live="polite"
          className="text-xs break-keep wrap-break-word text-muted-foreground empty:hidden"
        >
          {newFolderNote}
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={f.newFolderCancel}
        disabled={newFolder.busy}
        onClick={cancelNewFolder}
      >
        {newFolder.busy ? <Spinner /> : <XIcon />}
      </Button>
    </div>
  );

  /** What stands in the list's place while there is no listing to show. */
  let notice: ReactNode = null;
  if (view.error !== null) {
    // A refused folder says whose permission is missing and offers what can get it (see
    // deniedBox); any other failure names itself and offers Retry.
    const denied = permissionDenied
      ? deniedBox({
          platform,
          desktopShell: inShell && !shellUnreachable,
          machine,
          ask: access?.path === view.path ? access.ask : { phase: "idle" },
        })
      : null;
    const settingsPane = denied?.settings ?? null;
    notice = (
      <div className="p-3">
        <Alert variant={denied !== null ? "warning" : "destructive"}>
          <TriangleAlertIcon />
          <AlertTitle>{denied !== null ? f.deniedTitle : f.loadFailed}</AlertTitle>
          <AlertDescription>
            <p>
              {denied !== null
                ? f[denied.text]
                : failureNode(view.error, {
                    what: "a folder could not be listed",
                    privatePaths: [view.path],
                  })}
            </p>
            <p className="font-mono text-xs break-all">{view.path}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {denied !== null && denied.allow !== "none" && (
                <Button
                  size="sm"
                  disabled={denied.allow === "waiting" || loading}
                  onClick={askAccess}
                >
                  {denied.allow === "waiting" ? f.allowAccessWaiting : f.allowAccess}
                </Button>
              )}
              {settingsPane !== null && (
                <Button
                  size="sm"
                  variant={denied?.allow === "none" ? "default" : "outline"}
                  onClick={() => openSystemSettings(settingsPane)}
                >
                  {f.openSystemSettings}
                </Button>
              )}
              {(denied === null || denied.retry) && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={loading}
                  onClick={() => load(view.path, { record: false })}
                >
                  {S.common.retry}
                </Button>
              )}
            </div>
          </AlertDescription>
        </Alert>
      </div>
    );
  } else if (view.listing === null) {
    notice = (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia>
            <Spinner />
          </EmptyMedia>
          <EmptyDescription>{S.common.loading}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const rows = entries.map((entry) => {
    const folder = isFolder(entry);
    const item = (
      <CommandItem
        key={entry.path}
        value={entry.path}
        // Named by the folder alone: the date is the row's furniture.
        aria-label={entry.name}
        aria-disabled={folder ? undefined : true}
        data-finder-path={entry.path}
        data-finder-kind={folder ? "folder" : "file"}
        onSelect={() => {
          if (!folder) return;
          if (isCoarsePointer()) openEntry(entry.path);
          else setSelected(entry.path);
        }}
        onDoubleClick={() => folder && openEntry(entry.path)}
        className={cn(!folder && "text-muted-foreground")}
      >
        <FileIcon type={folder ? "folder" : "file"} name={entry.name} />
        <span className="min-w-0 flex-1 truncate">{entry.name}</span>
        {entry.mtime !== undefined && (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums max-sm:hidden">
            {formatDateTime(new Date(entry.mtime).toISOString())}
          </span>
        )}
        {/* One click on the chevron enters the folder (the row itself selects it). A pointer
            shortcut only, drawn as a button but not one: a control inside an option is nested
            interactive content, and the keyboard and screen readers open the active row with
            Enter or a double click already. */}
        {folder && (
          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  aria-hidden
                  data-finder-open={entry.path}
                  className={buttonVariants({
                    variant: "ghost",
                    size: "icon-xs",
                    className: "text-muted-foreground",
                  })}
                  onClick={(event) => {
                    event.stopPropagation();
                    openEntry(entry.path);
                  }}
                  onDoubleClick={(event) => event.stopPropagation()}
                />
              }
            >
              <ChevronRightIcon />
            </TooltipTrigger>
            <TooltipContent>{f.open}</TooltipContent>
          </Tooltip>
        )}
      </CommandItem>
    );
    // A file cannot be chosen, and its row says so on hover; a folder's name is all it shows.
    return folder ? (
      item
    ) : (
      <Tooltip key={entry.path}>
        <TooltipTrigger render={item} />
        <TooltipContent>{f.fileNotSelectable}</TooltipContent>
      </Tooltip>
    );
  });

  const clear = clearButton({
    offered: onClear !== undefined,
    stateDir: agentState !== null && agentState.agentId === agentId ? agentState.dir : null,
    machine,
  });
  const clearHint = clear?.fullPath ?? clearTitle;
  const clearAction = (
    <Button
      variant="ghost"
      size="sm"
      className="min-w-0 sm:me-auto"
      onClick={() => onClear?.(machine)}
    >
      <span className="min-w-0 truncate">{clearLabel}</span>
    </Button>
  );

  /** What the menu offers on the target a gesture resolved to. */
  const menuEntries = (target: FinderMenuTarget): RowActionItem[] =>
    finderMenuItems(target, inQuickAccess(target.path, target.machine)).map((item) => {
      const { icon: ItemIcon, group, hotkey } = MENU_ENTRY[item];
      // A folder that could not be read has nowhere to make one, and the entry says so in the
      // words of the box on screen; while a listing is on its way, the folder it would go in is
      // about to change.
      const blocked =
        item !== "newFolder"
          ? undefined
          : target.unreadable === true
            ? f.deniedTitle
            : loading
              ? S.common.loading
              : undefined;
      return {
        id: item,
        label: menuLabel(item, target),
        icon: <ItemIcon />,
        group,
        ...(item === "newFolder" && newFolderChord !== undefined
          ? { shortcut: newFolderChord }
          : { hotkey }),
        ...(blocked !== undefined ? { disabled: blocked } : {}),
        onSelect: () => runMenuItem(item, target),
      };
    });

  /** A context-menu area: the places column, or the list. One target, one open menu. */
  const contextArea = (area: MenuArea, children: ReactNode, className?: string) => (
    <ContextMenu
      open={menuArea === area}
      onOpenChange={(next) => {
        setMenuArea((cur) => (next ? area : cur === area ? null : cur));
        // A place's menu hands focus back to that place; the list's, to the filter.
        if (!next) {
          const at = area !== "list" ? menuPlace.current?.querySelector("button") : null;
          (at ?? filterRef.current)?.focus({ preventScroll: true });
        }
      }}
    >
      <ContextMenuTrigger
        render={<div />}
        onContextMenu={onAreaContextMenu}
        // From the list, the menu key opens the selected row's menu (the kit's own path would
        // open it at whatever has focus) and starts on its first item.
        onKeyDown={
          area === "list"
            ? (e) => {
                if (!isContextMenuKey(e)) return;
                e.preventDefault();
                e.stopPropagation();
                openMenuFromList();
              }
            : undefined
        }
        onClickCapture={swallowWhileMenu}
        className={cn("select-auto", className)}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent ref={onMenuPopup} className={ROW_MENU_WIDTH}>
        {menuTarget !== null && <RowMenuItems kind="context" items={menuEntries(menuTarget)} />}
      </ContextMenuContent>
    </ContextMenu>
  );

  /**
   * The list's keys come to the command root first (it acts on its own after them): Enter opens
   * the selected folder, Escape clears a filter before it closes the finder, and the rest is the
   * finder's key map.
   */
  const onListKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    const inFilter = target === filterRef.current;
    if (e.key === "Enter" && (inFilter || target === listRef.current)) {
      e.preventDefault();
      e.stopPropagation();
      run("open");
      return;
    }
    if (e.key === "Escape" && inFilter && filter !== "") {
      e.preventDefault();
      e.stopPropagation();
      setFilter("");
      return;
    }
    onKeyDown(e);
    // Nothing else is the command's own: its arrows, Home/End and Ctrl+N/P are the map's above.
    if (!e.defaultPrevented && isCaretKey(e.key)) e.preventDefault();
  };

  /** Keeps a text field's caret keys from the command around it, which would move its selection. */
  const keepCaretKeys = (e: ReactKeyboardEvent<HTMLInputElement>, inFilter: boolean) => {
    if (isCaretKey(e.key) && !(inFilter && finderKeyAction(e, isMac, false) !== null))
      e.stopPropagation();
  };

  const coverSlot = (
    // The slots and data-covered are the cover's contract with the tests and the files panel's
    // own cover: the same names, so one query finds either.
    <div data-slot="covered-pane" data-covered="" className="min-h-0 flex-1 overflow-y-auto">
      <div data-slot="cover" role="status" className="mx-auto w-full max-w-xl p-6">
        {machineCover}
      </div>
    </div>
  );

  const commandValue =
    selected !== null && selIndex !== -1 ? selected : commandResync % 2 ? "\u0000" : "\u0000\u0000";

  const listPane = (
    <Command
      shouldFilter={false}
      vimBindings={false}
      disablePointerSelection
      loop={false}
      // The selection is the finder's. The command picks its first row on its own whenever it
      // holds none; nothing chosen means the folder on screen here, so "none" is a value no row
      // has, and a pick of the command's own is undone by handing it the other such value.
      value={commandValue}
      onValueChange={(v) => {
        if (v !== commandValue) setCommandResync((n) => n + 1);
      }}
      label={title}
      onKeyDown={onListKeyDown}
      variant="plain"
      className="min-h-0 min-w-0 flex-1 p-1"
    >
      <CommandInput
        ref={filterRef}
        value={filter}
        onValueChange={setFilter}
        onKeyDown={(e) => keepCaretKeys(e, true)}
        placeholder={f.filter}
        aria-label={f.filter}
        {...NO_AUTOFILL}
      />
      {newFolderRow}
      {machineCover !== false && machineCover !== null
        ? coverSlot
        : contextArea(
            "list",
            notice !== null ? (
              // The message stands where the rows would, and its space is still the folder on
              // screen for the context menu (New folder there says why it cannot be made).
              <div
                ref={listRef}
                data-finder-here=""
                tabIndex={-1}
                aria-busy={loading}
                className="h-full overflow-y-auto outline-none"
              >
                {notice}
              </div>
            ) : (
              <CommandList
                ref={listRef}
                // Its empty space is the folder on screen, for the context menu.
                data-finder-here=""
                aria-label={crumbs[crumbs.length - 1]?.label || title}
                aria-busy={loading}
                className={cn(
                  "h-full max-h-none transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
                  loading && "opacity-60",
                )}
              >
                {/* Only when the folder (or the filter) leaves no rows: mounted beside rows, cmdk
                    would draw it for the frame before they register, a flash on every open. */}
                {rows.length === 0 && (
                  <CommandEmpty>
                    {filter.trim() !== "" ? f.noMatch(filter.trim()) : f.empty}
                  </CommandEmpty>
                )}
                {rows.length > 0 && <CommandGroup>{rows}</CommandGroup>}
              </CommandList>
            ),
            "min-h-0 flex-1",
          )}
    </Command>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      onOpenChangeComplete={(next) => {
        if (!next) setPresent(false);
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={filterRef}
        finalFocus={finalFocus}
        // Full screen on a phone; a fixed-height window from sm up, so a long folder scrolls
        // inside the list instead of growing the dialog.
        className="flex h-dvh max-w-full max-sm:max-h-dvh flex-col gap-0 overflow-hidden rounded-none p-0 after:hidden sm:h-142 sm:max-w-4xl sm:rounded-xl"
      >
        {/* What the folder is being chosen for, in words: the toolbar under it is any file
            manager's, and says nothing about what the choice does. */}
        <DialogHeader className="shrink-0 px-4 py-3">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <Separator />
        <div onKeyDown={onKeyDown} className="flex min-h-0 flex-1 flex-col">
          {toolbar}
          <div className="flex min-h-0 flex-1">
            {contextArea(
              "places",
              <nav aria-label={title} className="h-full overflow-y-auto p-2">
                {places}
              </nav>,
              "w-56 shrink-0 border-e bg-sidebar max-md:hidden",
            )}
            {listPane}
          </div>
        </div>
        {/* On a phone the places are a sheet from the start edge, opened from the toolbar. */}
        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetContent side="left" className="w-72 p-0">
            <SheetHeader>
              <SheetTitle>{f.sidebar}</SheetTitle>
            </SheetHeader>
            {contextArea(
              "sheet",
              <nav aria-label={title} className="p-2">
                {places}
              </nav>,
              "min-h-0 flex-1 overflow-y-auto",
            )}
          </SheetContent>
        </Sheet>
        {/* Its panes run to the edges, so a hairline ends them here; every other dialog has none.
            The key map reaches the footer's buttons too, so F5 from Choose refreshes rather
            than reloading the app. */}
        <Separator />
        <DialogFooter onKeyDown={onKeyDown} className="m-0 px-4 py-3">
          {/* The host's "no folder" choice; the folder a temporary Workspace would get is its
              tooltip. */}
          {clear !== null &&
            (clearHint !== undefined ? (
              <Tooltip>
                <TooltipTrigger render={clearAction} />
                <TooltipContent className="max-w-96 wrap-anywhere">{clearHint}</TooltipContent>
              </Tooltip>
            ) : (
              clearAction
            ))}
          <Button variant="outline" onClick={onClose}>
            {S.common.cancel}
          </Button>
          <Button disabled={chooseTarget === null || loading} onClick={choose}>
            {chooseLabel ?? f.choose}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

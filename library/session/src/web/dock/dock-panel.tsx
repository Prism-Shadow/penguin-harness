/**
 * One dock surface (dock-state.ts owns the arrangement): a tab strip across the top and
 * the active tab's body below — or, while the open dock has no tabs, its start page: what the
 * dock can open, as launch tiles. The chat page renders one per open dock — right and/or
 * bottom — or a single merged bottom surface below the desktop breakpoint.
 *
 * The drawing is the kit's `Dock` parts (dock-frame.tsx adds the fullscreen lift and the
 * controlled size the kit's dock lacks; dock-start-page.tsx draws the start page); this container
 * binds them to the dock store and the panel registry.
 *
 * Panel tabs' bodies are the registry's (panel-registry.ts: the page registers one definition
 * per panel, body included, and this surface never names a panel itself), each wrapped in the
 * provider that tells it about its own tab (panel-context.tsx). A tab whose id has no definition
 * registered — a plugin's panel before the plugin loads — shows a placeholder saying so and keeps
 * its × until the definition arrives. The terminal is one of these panels: its body lists the
 * conversation's shells as tabs of its own (terminal-panel.tsx), as the browser's lists its pages.
 * Every tab's body stays mounted while its tab is in the strip — switching tabs hides and
 * shows, and so does hiding the whole dock (which renders at zero size rather than
 * unmounting), so a panel keeps its scroll, its drill-down and its unsaved text.
 *
 * The header carries the strip, a "+" menu (what the start page offers, in its order), a
 * move-to-other-edge button, a fullscreen toggle, and the dock's × (hide — tabs and everything
 * their bodies hold stay; each tab's own always-visible × is what removes, and the last one
 * leaves the dock on its start page at the size it had). A terminal has no way
 * out of its conversation's dock: no window of its own, no background form — it is a tab of the
 * terminal panel, and fullscreen is how it gets large. Tabs drag sideways to reorder;
 * dragging a tab out of the strip brings up the edge overlay (dock-drag.tsx) and dropping on
 * the other edge moves that tab there. Dragging the header itself moves the whole dock the same
 * way. The boundary with the chat content resizes the dock — the right dock through the shared
 * side-panel width, the bottom dock through its height ratio.
 *
 * The right surface can expand across the Session. A bottom surface expands below its
 * conversation toolbar. Only the explicit header button toggles fullscreen. Resizing changes
 * the dimensions of a docked surface and preserves its tabs, bodies and fullscreen state.
 *
 * While the conversation's machine is out of reach, the chat page's cover (dock-cover.tsx)
 * stands over the tab bodies: every body stays mounted under it, and the header — the strip, the
 * "+", the move, fullscreen and hide buttons — stays usable.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Maximize2Icon,
  Minimize2Icon,
  PanelBottomIcon,
  PanelRightIcon,
  PlusIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";
import {
  ContextMenuTrigger,
  CoveredPane,
  DockActions,
  DockClose,
  DockContent,
  DockHeader,
  DockResizeHandle,
  DockTab as KitDockTab,
  DockTabList,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Empty,
  EmptyHeader,
  EmptyTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import {
  AppCrashBoundary,
  DockPanelTitle,
  ListIconButton,
  RowContextMenu,
  S,
  ScopedPanelSession,
  SessionAppDockBody,
  TAB_MENU_MARK,
  confirmClose,
  dockPageId,
  pageSessionId,
  panelHost,
  sessionWorkbenchKindAt,
  setAppMuted,
  shortcutTitle,
  useAppAudioOf,
  useCoarsePointer,
  useKeymap,
  usePageWorkspace,
  useProjectIfAny,
  WorkMark,
  sessionWorkLabel,
} from "@prismshadow/penguin-web/internal";
import type { OpenPage } from "@prismshadow/penguin-web/internal";
import { announceDockLayout } from "./dock-listeners";
import { DockDragOverlay, dockDropCandidate } from "./dock-drag";
import { DockPanelProvider, type DockPanelHandle } from "./panel-context";
import { useDockCover } from "./dock-cover";
import { useOwnDocks } from "./dock-owner";
import { DockFrame } from "./dock-frame";
import { DockStartPage, type DockStartChoice } from "./dock-start-page";
import { DockTabIcon } from "./dock-tab-icon";
import { dockTabMenu } from "./dock-tab-menu";
import { ToolIcon } from "./tool-icon";
import { usePointerDrag } from "./gesture";
import { fade, useSwapFade } from "./dock-motion";

import {
  DockPanelArea,
  NativePanelSlot,
  rightDockWidth,
  useNativePanelSlots,
  useDockAreaWidth,
  type PanelBodyProps,
} from "./dock-panel-bodies";
import type { ComponentProps, CSSProperties } from "react";
import type { RowActionItem } from "@prismshadow/penguin-web/internal";
import { flushSync } from "react-dom";
import {
  bottomDockHeight,
  bottomDockHeightCss,
  bottomDockMaxHeight,
  bottomDockMinHeight,
} from "./bottom-dock-size";
import {
  dockPanelDefinition,
  panelIcon,
  panelLabel,
  useDockPanels,
  type PanelId,
} from "./panel-registry";
import { composerChangedByRoom, useComposerHeight } from "./composer-height";

import {
  activateTab,
  borrowedDockPanel,
  bottomRatio,
  currentDockScope,
  dockVersion,
  fullscreenDock,
  hideView,
  isDockKeptBack,
  keptDockPage,
  moveDock,
  moveTab,
  openNativePanel,
  removeTab,
  reorderDock,
  resetBottomRatio,
  setBottomRatio,
  setDockFullscreen,
  subscribeDock,
  tabHome,
  tabKey,
  type DockPosition,
  type DockTab,
  type DockView,
} from "./dock-state";
import { ShortcutKeys, useSessionShortcuts, type SessionShortcut } from "./session-shortcuts";
import {
  dockWidthCss,
  maxWidthFor,
  panelMinWidth,
  persistPanelWidth,
  resetPanelWidth,
  setPanelWidth,
  usePanelWidthValue,
} from "./use-panel-width";

/**
 * Closes a tab once its close guards agree (the Files panel's editor asks about unsaved text),
 * in the conversation it was closed in: an answer given after the user moved to another
 * conversation must not close that conversation's tab of the same kind.
 */
function closeWhenAllowed(key: string): void {
  const asked = currentDockScope();
  void confirmClose([key]).then((ok) => {
    if (ok && currentDockScope() === asked) removeTab(key);
  });
}

type Workspace = NonNullable<ReturnType<typeof usePageWorkspace>>;

/** The page a tab shows: the open one, or, after a reload, what the tab kept of it. */
function pageShown(workspace: Workspace | null, key: string): OpenPage | undefined {
  const id = dockPageId(key);
  if (id === null) return undefined;
  return workspace?.layout.pages.find((page) => page.id === id) ?? keptDockPage(key) ?? undefined;
}

/** A tab's ×: its page closes with it, once it has been opened. */
function closeTabOf(workspace: Workspace | null, key: string): void {
  const id = dockPageId(key);
  if (workspace && id !== null && workspace.layout.pages.some((page) => page.id === id))
    workspace.close(id);
  else closeWhenAllowed(key);
}

/**
 * A panel tab's body: the registry's component for its id, inside the provider that tells the
 * body about its own tab. An id with no definition registered (a plugin's tab stored before the
 * plugin loads, or after it was removed) shows a placeholder that says so and keeps the tab
 * closable from the strip; the body appears the moment the definition is registered, since the
 * dock re-renders on registration.
 */
function PanelBody({ id, position, merged, active, fullscreen, loanKey }: PanelBodyProps) {
  const workspace = usePageWorkspace();
  const owner = useOwnDocks(pageShown(workspace, loanKey ?? id));
  const page = loanKey ? undefined : owner;
  const handle = useMemo<DockPanelHandle>(
    () => ({
      id,
      position,
      merged,
      active,
      fullscreen,
      // Only this surface's own fullscreen is this body's to end: a body in the other dock
      // asking for "off" must not cancel a fullscreen it is no part of.
      setFullscreen: (on) => {
        if (on) setDockFullscreen(position);
        else if (fullscreenDock() === position) setDockFullscreen(null);
      },
      // The tab's × path: a close guard the body registered (unsaved text) asks first.
      close: () => {
        closeTabOf(workspace, loanKey ?? id);
      },
    }),
    [id, position, merged, active, fullscreen, loanKey, workspace],
  );
  const session = useOwnDocks(workspace && panelHost(workspace.layout));
  // The right dock at full screen lies over the bottom one, whose page would be drawn over it. The
  // bottom one covers the conversation alone.
  const covered = useOwnDocks(fullscreenDock()) === "right" && position === "bottom";
  const Body = dockPanelDefinition(id)?.Body;
  return (
    <DockPanelProvider handle={handle}>
      <ScopedPanelSession path={owner?.path}>
        {page && session ? (
          <AppCrashBoundary resetKey={id}>
            <SessionAppDockBody page={page} host={session} active={active} covered={covered} />
          </AppCrashBoundary>
        ) : Body !== undefined ? (
          // A panel that crashes (a plugin's, or one of ours) takes down its own tab, not the
          // conversation beside it.
          <AppCrashBoundary resetKey={id}>
            {/* The panel's name, which a contributed body's draft placeholder wears as its title. */}
            <DockPanelTitle.Provider value={panelLabel(id)}>
              <Body active={active} />
            </DockPanelTitle.Provider>
          </AppCrashBoundary>
        ) : (
          <Empty className="h-full min-h-0 overflow-y-auto">
            <EmptyHeader>
              <EmptyTitle>{S.dock.panelUnavailable}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}
      </ScopedPanelSession>
    </DockPanelProvider>
  );
}

export function ChatDockArea(props: Omit<ComponentProps<typeof DockPanelArea>, "Body">) {
  return <DockPanelArea {...props} Body={PanelBody} />;
}

export interface DockPanelProps {
  view: DockView;
  /** What waits for the person in a panel: its tab wears the mark, and a press on it goes there. */
  panelBadges?: Partial<Record<PanelId, { count: number; onShow: () => void }>> | undefined;
  /** False only while the dock collapses on its way out (use-dock-mount keeps it mounted). */
  open?: boolean;
  /** Whether mounting plays the expand transition (false for instant changes — scope switches, moves). */
  animateEntrance?: boolean;
}

export function DockPanel({
  view,
  panelBadges,
  open = true,
  animateEntrance = true,
}: DockPanelProps) {
  useSyncExternalStore(subscribeDock, dockVersion);
  // The start page names a panel's keys (the terminal's toggle) and redraws when they are rebound.
  useKeymap();
  // The panels offered here, in registry order: what the "+" menu and the start page list, and
  // what re-renders the strip when a definition arrives for a tab it already shows.
  const offered = useOwnDocks(useDockPanels());
  const { position, merged, tabs, activeKey } = view;
  const shortcuts = useSessionShortcuts(offered, merged ? undefined : "right");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dockHost = () => rootRef.current?.closest<HTMLElement>("[data-dock-host]") ?? null;
  const hasSlot = useNativePanelSlots();
  const cover = useDockCover();
  const horizontal = position === "bottom";
  const other: DockPosition = position === "right" ? "bottom" : "right";

  // The store decides which surface (if any) is fullscreen; this one is it while it is open and
  // the store names its position (the merged view's is "bottom", like the bottom dock's).
  const fullscreen = useOwnDocks(open && fullscreenDock() === position);

  // ---------------------------------------------------------------------------- selection

  // A panel tab closes directly unless its body registered a close guard (the Files panel's
  // editor holding unsaved text), which asks first: the tab's × is the one gesture here that
  // really unmounts a body. Closing the terminal panel's tab leaves its shells running — its
  // own strip's × is what ends one.
  const workspace = usePageWorkspace();
  const shown = useOwnDocks(
    new Map(tabs.map((tab) => [tabKey(tab), pageShown(workspace, tabKey(tab))])),
  );
  const kept = useOwnDocks(new Map(tabs.map((tab) => [tabKey(tab), keptDockPage(tabKey(tab))])));
  const pageOf = (key: string) => shown.get(key);
  const projectId = useProjectIfAny()?.currentProject?.projectId ?? null;
  const audioOf = useAppAudioOf(
    projectId,
    tabs.some((tab) => pageOf(tab.panel)?.id.startsWith("app:") === true),
  );
  const closeTab = (tab: DockTab) => closeTabOf(workspace, tabKey(tab));
  /** What waits in a tab's panel. A panel opened beside the conversation sits under its page's key. */
  const badgeOf = (key: string) => {
    const page = pageOf(key);
    return panelBadges?.[(page && sessionWorkbenchKindAt(page.path)) ?? key];
  };
  const selectTab = (key: string) => {
    const page = pageOf(key);
    const session = workspace && panelHost(workspace.layout);
    if (page && session && workspace)
      workspace.openBesideSession(
        pageSessionId(session),
        page.kind === "catalog" ? { ...page, catalogDock: true } : page,
      );
    activateTab(key);
  };
  // Hiding puts the surface away and nothing else — every body stays mounted at zero size —
  // so there is nothing to ask about, however much unsaved work a tab is holding.
  const hide = useCallback(() => hideView(view), [view]);

  // The strip's node: the drag below hit-tests its tabs (the strip itself keeps the shown
  // tab in view and scrolls sideways under the wheel).
  const stripRef = useRef<HTMLDivElement | null>(null);

  // ------------------------------------------------------------------ header drag: move dock
  const [headerDrag, setHeaderDrag] = useState<{
    active: boolean;
    candidate: DockPosition | null;
  }>({ active: false, candidate: null });
  const clearHeaderDrag = () => setHeaderDrag({ active: false, candidate: null });

  const headerDragProps = usePointerDrag<object>({
    begin: (event) =>
      // The merged view spans both docks, so "move the dock" has no target of its own; a
      // fullscreen surface is not moved either — it has grown past its edge, and the move
      // controls are put away with it. A press in the add menu reaches the header through
      // React's tree, not the page's (the menu is portaled): it is the menu's, not a drag.
      merged ||
      fullscreen ||
      !event.currentTarget.contains(event.target as Node) ||
      (event.target as HTMLElement).closest("button, [data-testid='dock-tab']")
        ? null
        : {},
    onMove: (event) =>
      setHeaderDrag({
        active: true,
        candidate: dockDropCandidate(event.clientX, event.clientY, dockHost()),
      }),
    onEnd: (_payload, dragged) => {
      const candidate = headerDrag.candidate;
      clearHeaderDrag();
      if (dragged && candidate && candidate !== position) moveDock(position, candidate);
    },
    onCancel: clearHeaderDrag,
  });

  // --------------------------------------------------- tab drag: reorder or move to the other edge
  const [tabDrag, setTabDrag] = useState<{ active: boolean; candidate: DockPosition | null }>({
    active: false,
    candidate: null,
  });
  const clearTabDrag = () => setTabDrag({ active: false, candidate: null });

  const stripDragProps = usePointerDrag<{ id: string }>({
    threshold: 6,
    begin: (event) => {
      // Merged strips span both docks: a cross-dock reorder would silently move tabs
      // between docks, so the merged view keeps taps only (the buttons' own clicks).
      if (merged) return null;
      const target = event.target as HTMLElement;
      if (target.closest("[data-slot='dock-tab-close'], [data-audio]")) return null;
      const id = target.closest<HTMLElement>("[data-tab-id]")?.dataset.tabId;
      return id ? { id } : null;
    },
    onMove: (event, { id }) => {
      // The gesture is tracked on the window, so the strip comes from its ref rather than
      // from the event's target — which is wherever the pointer has travelled to.
      const stripEl = stripRef.current;
      if (!stripEl) return;
      // Out of the strip (with a little slack): the gesture becomes "move to the other
      // edge" — the same overlay as moving a dock, with the preview showing the landing.
      // Not while fullscreen, where the move controls are put away: the drag stays a reorder.
      const strip = stripEl.getBoundingClientRect();
      if (!fullscreen && (event.clientY < strip.top - 20 || event.clientY > strip.bottom + 20)) {
        setTabDrag({
          active: true,
          candidate: dockDropCandidate(event.clientX, event.clientY, dockHost()),
        });
        return;
      }
      setTabDrag({ active: false, candidate: null });

      // Within the strip: live reorder against the other tabs' midpoints.
      const tabEls = [...stripEl.querySelectorAll<HTMLElement>("[data-tab-id]")];
      const currentIds = tabEls.map((el) => el.dataset.tabId as string);
      const others = tabEls.filter((el) => el.dataset.tabId !== id);
      let insertAt = others.length;
      for (let i = 0; i < others.length; i += 1) {
        const rect = others[i]!.getBoundingClientRect();
        if (event.clientX < rect.left + rect.width / 2) {
          insertAt = i;
          break;
        }
      }
      const nextIds = others.map((el) => el.dataset.tabId as string);
      nextIds.splice(insertAt, 0, id);
      if (nextIds.some((nextId, index) => nextId !== currentIds[index]))
        reorderDock(position, nextIds);
    },
    onEnd: ({ id }, dragged) => {
      const { active, candidate } = tabDrag;
      clearTabDrag();
      // A tap resolves to select here: pointer capture retargets the browser click to the
      // strip, so the tab's own click handler never fires from a mouse press.
      if (!dragged) {
        const badge = badgeOf(id);
        if (badge) badge.onShow();
        else selectTab(id);
        return;
      }
      if (!active || !candidate || candidate === tabHome(id)) return;
      moveTab(id, candidate);
    },
    onCancel: clearTabDrag,
  });

  // ------------------------------------------------------------------------ boundary resize
  const preferredWidth = usePanelWidthValue();
  const sideWidth = useDockAreaWidth(rightDockWidth(preferredWidth));
  const coveredElement = () =>
    rootRef.current?.closest<HTMLElement>(
      horizontal ? "[data-dock-bottom-area]" : "[data-dock-row]",
    ) ?? null;

  const [column, setColumn] = useState({ host: 0, area: 0, find: 0 });
  /** The toolbar's height without a find bar. */
  const toolbarRest = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!horizontal) return;
    const host = rootRef.current?.closest<HTMLElement>("[data-dock-host]");
    const area = rootRef.current?.closest<HTMLElement>("[data-dock-bottom-area]");
    if (!host || !area) return;
    const measure = () => {
      // In parts of a pixel: rounded, a find bar's line would move the dock's edge by one.
      const whole = host.getBoundingClientRect().height;
      const below = area.getBoundingClientRect().height;
      const toolbar = whole - below;
      if (host.querySelector("[data-session-toolbar][data-find-open]") === null)
        toolbarRest.current = toolbar;
      const find = Math.max(0, toolbar - (toolbarRest.current ?? toolbar));
      const next = { host: whole, area: below, find };
      setColumn((last) =>
        next.host === last.host && next.area === last.area && next.find === last.find ? last : next,
      );
    };
    measure();
    // In the frame that measured: a plain update would lay the inside out one frame after the box.
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(host);
    observer.observe(area);
    return () => observer.disconnect();
  }, [horizontal]);

  // While the edge is dragged the kit's handle draws the dock itself, within the bounds it is given
  // (DockEdge), and nothing here renders. The store takes the size once, when the gesture ends:
  // the bottom dock as its share of the column, the right one as the shared side-panel width.
  const resizeEnd = (size: number): void => {
    if (!horizontal) {
      setPanelWidth(size);
      persistPanelWidth();
    } else if (column.host > 0) setBottomRatio(size / column.host);
  };

  const composer = useComposerHeight();
  const coarsePointer = useCoarsePointer();
  const bottomSpace = { ...column, composer, touch: coarsePointer };
  const bottomMax = bottomDockMaxHeight(bottomSpace);
  const bottomHeight = bottomDockHeight(bottomRatio(), bottomSpace);
  const bottomBox = bottomDockHeightCss(bottomRatio(), bottomSpace);

  const onResizerDoubleClick = useCallback(() => {
    if (horizontal) resetBottomRatio();
    else resetPanelWidth();
  }, [horizontal]);

  // ------------------------------------------------------------------------------ fullscreen

  // The header's button toggles in place (corners out ↔ corners in): a flip made there keeps the
  // focus where it is, and a quick second click lands on the same button rather than on whatever
  // slid into its slot. The header button toggles the fullscreen surface.
  const toggleFullscreen = () => setDockFullscreen(fullscreen ? null : position);
  // A layer that lays content over a panel's slot by coordinates caches, per slot, which
  // ancestors clip it and whether it sits in a lifted surface. The frame's phase — not the store's
  // flag — is what changes both: the box is lifted, and clipping, through its enter and exit
  // animations, and back in the flow only once the exit has ended. Each step is announced once it
  // is in the DOM (`DockModule.layoutListeners`), and the listener re-measures on its next frame.
  const onFullscreenPhase = () => announceDockLayout();

  // ------------------------------------------------------------------------------ add menu

  // What this dock opens, in the one order its "+" menu lists and its start page draws: on the
  // right (and the narrow merged surface, which has no edge of its own to insist on) the
  // conversation's shortcuts, which the launcher's fan offers too; at the bottom the panels the
  // registry offers, opened in this dock.
  const actions: SessionShortcut[] =
    position === "right" || merged
      ? shortcuts
      : offered.map((definition) => ({
          key: definition.id,
          label: definition.label(),
          name: definition.label(),
          icon: definition.icon,
          ...(definition.shortcut !== undefined ? { shortcut: definition.shortcut } : {}),
          choose: () => openNativePanel(definition.id, position),
        }));

  // Every bar action in a dock is the kit's ghost icon-sm (DockClose's default) with its 16px glyph.
  const headerButtonSize = "icon-sm";
  const addMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <ListIconButton label={S.dock.addTab} size={headerButtonSize} data-testid="dock-add">
            <PlusIcon />
          </ListIconButton>
        }
      />
      <DropdownMenuContent align="end" className="w-56">
        {actions.map((entry) => (
          <DropdownMenuItem
            key={entry.key}
            data-testid={`dock-add-${entry.key}`}
            onClick={entry.choose}
          >
            <ToolIcon id={entry.key} icon={entry.icon} />
            {entry.label}
            {entry.shortcut !== undefined && <ShortcutKeys id={entry.shortcut} />}
          </DropdownMenuItem>
        ))}
        {tabs.length > 0 && !merged && !fullscreen && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem data-testid="dock-move" onClick={() => moveDock(position, other)}>
              {horizontal ? <PanelRightIcon /> : <PanelBottomIcon />}
              {horizontal ? S.dock.moveAllToRight : S.dock.moveAllToBottom}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  // ------------------------------------------------------------------------------- render

  // Entrance expansion runs via CSS `@starting-style` on `DockFrame` (starting from 0 on initial
  // mount when `animateEntrance` is true), avoiding a synchronous `getBoundingClientRect()`
  // forced layout and a double React render on dock open.

  // Suppress motion for an instant scope change or cross-dock move, including the first
  // host measurement when the destination mounts. Restore motion after the new size paints.
  const [snap, setSnap] = useState(!animateEntrance);
  const lastOpen = useRef(open);
  if (lastOpen.current !== open) {
    lastOpen.current = open;
    if (!animateEntrance) setSnap(true);
  }
  // A ceiling that comes down past the bottom dock because the composer grew a line is room the
  // composer needs now: the dock gives it up in the same commit rather than through the layout
  // motion, under which the composer would sit beneath the dock's edge until the motion ended. A
  // dock growing back, or resized on purpose, still moves. A window that changes its height leaves
  // the box's text as it is: the dock follows by layout, and an opening under way goes on. Where the
  // window changes the composer too (its limit, or how its words wrap), the dock follows that at
  // once as well. A toolbar that takes a line or gives it back (the find bar's) changes the text and
  // not the height, so the dock, and the composer over it, stand still.
  const toolbar = column.host === 0 ? null : column.host - column.area;
  const [lastBottom, setLastBottom] = useState({
    toolbar,
    max: bottomMax,
    height: bottomHeight,
    box: bottomBox,
    composer,
  });
  if (
    horizontal &&
    (lastBottom.max !== bottomMax ||
      lastBottom.height !== bottomHeight ||
      lastBottom.box !== bottomBox)
  ) {
    setLastBottom({ toolbar, max: bottomMax, height: bottomHeight, box: bottomBox, composer });
    const toolbarMoved = lastBottom.toolbar !== null && toolbar !== lastBottom.toolbar;
    const composerGave = composer !== lastBottom.composer && composerChangedByRoom();
    const gaveWay = bottomMax < lastBottom.max && bottomHeight < lastBottom.height;
    if (bottomBox !== lastBottom.box && (toolbarMoved || composerGave || gaveWay)) setSnap(true);
  }
  useEffect(() => {
    if (!snap) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setSnap(false));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [snap]);

  const overlayActive = headerDrag.active || tabDrag.active;
  const overlayCandidate = headerDrag.active ? headerDrag.candidate : tabDrag.candidate;

  // The strip's items: panel tabs by their panel's name and icon (DockTabIcon; the id and the
  // default app icon while no definition is registered). A docked app's tab wears its speaker
  // while the app sounds or is muted, as its sidebar row does (lib/app-audio.ts).
  const stripTabs = tabs.map((tab) => {
    const page = pageOf(tab.panel);
    const panel = (page && sessionWorkbenchKindAt(page.path)) ?? tab.panel;
    const appKey = page?.id.startsWith("app:") ? page.id.slice(4) : null;
    const audio = appKey === null ? null : audioOf(appKey);
    return {
      key: tabKey(tab),
      label: page?.title ?? panelLabel(tab.panel),
      icon: {
        tool: panel,
        glyph: panelIcon(panel),
        appKey,
        page: page?.kind,
        kept: kept.get(tabKey(tab))?.icon,
      },
      badge: badgeOf(tabKey(tab)),
      ...(appKey !== null &&
        audio !== null &&
        projectId !== null && {
          audio: {
            state: audio,
            label: audio === "muted" ? S.appAudio.unmute : S.appAudio.mute,
            onToggle: () => setAppMuted(projectId, appKey, audio !== "muted"),
          },
        }),
    };
  });
  // A tab that joins the strip fades in where it lands, and so does its body when it mounts
  // shown into a pane already on screen (the kit's cross-fade covers only a switch between
  // mounted panels; the first tab's body comes with the pane, which fades in whole — below). Its
  // neighbours make room at once. Nothing fades in a dock that is away.
  const shownKeys = useRef<ReadonlySet<string> | null>(null);
  useLayoutEffect(() => {
    const keys = new Set(stripTabs.map((tab) => tab.key));
    const before = shownKeys.current;
    shownKeys.current = keys;
    if (before === null || !open) return;
    for (const key of keys) {
      if (before.has(key)) continue;
      const tab = stripRef.current
        ?.querySelector(`[data-tab-id="${CSS.escape(key)}"]`)
        ?.closest<HTMLElement>("[data-slot='dock-tab']");
      if (tab) fade(tab);
      if (before.size === 0) continue;
      const body = rootRef.current?.querySelector<HTMLElement>(
        `[data-dock-panel="${CSS.escape(key)}"]:not([hidden])`,
      );
      if (body) fade(body);
    }
  });
  const closeByKey = (key: string): void => {
    const tab = tabs.find((t) => tabKey(t) === key);
    if (tab) closeTab(tab);
  };
  /** What a right-click on a tab offers: the header's own moves on that tab, and closing. */
  const tabMenu = (key: string): RowActionItem[] =>
    dockTabMenu({
      fullscreen,
      onFullscreen: () => {
        if (!fullscreen) selectTab(key);
        toggleFullscreen();
      },
      ...(!merged && !fullscreen ? { moveTo: other, onMove: () => moveTab(key, other) } : {}),
      onClose: () => closeByKey(key),
      ...(tabs.length > 1
        ? {
            onCloseOthers: () => {
              for (const tab of tabs) if (tabKey(tab) !== key) closeTab(tab);
            },
          }
        : {}),
    });

  // An open dock with no tabs shows its start page: the "+" menu's choices as destination cards,
  // in its order (the terminal only with a Session to own its shells, the built-in browser only
  // where it can be shown: the desktop app's own window). Each wears its tool's full-colour icon,
  // as the App Center draws it (dock-start-page.tsx). A card whose panel names a command says
  // that command's keys in its hint.
  const startChoices: DockStartChoice[] = actions.map((action) => ({
    key: action.key,
    name: action.name,
    icon: action.icon,
    ...(action.shortcut !== undefined ? { hint: shortcutTitle(action.name, action.shortcut) } : {}),
    onLaunch: action.choose,
  }));

  // The start page that takes the place of the last tab, in a dock already on screen, is content
  // swapped into a settled surface: it fades in (the frame's `swapKey`), and it takes the focus
  // the closed tab's × had, never focus that is somewhere else (the composer).
  //
  // The other way, a pick on the start page fades through: the page and its header label stay
  // where they were, lifted out of the flow and out of reach, and are gone within a few frames
  // while the tabs and the pane fade in there from the same frame.
  const startRef = useRef<HTMLDivElement | null>(null);
  const startLabelRef = useRef<HTMLSpanElement | null>(null);
  const [hadTabs, setHadTabs] = useState(tabs.length > 0);
  const [swappedIn, setSwappedIn] = useState(false);
  const [startEntries, setStartEntries] = useState(0);
  const [tabEntries, setTabEntries] = useState(0);
  const [startLeaving, setStartLeaving] = useState<CSSProperties | null>(null);
  if (hadTabs !== tabs.length > 0) {
    setHadTabs(tabs.length > 0);
    setSwappedIn(tabs.length === 0 && open);
    if (tabs.length === 0) {
      setStartLeaving(null);
      if (open) setStartEntries((n) => n + 1);
    } else {
      if (open) setTabEntries((n) => n + 1);
      // Read while the page still sits in the flow: this render comes before the commit that
      // shows the tabs.
      const page = startRef.current;
      setStartLeaving(
        open && page !== null
          ? { top: page.offsetTop, height: page.offsetHeight, width: page.offsetWidth }
          : null,
      );
    }
  }
  const coveredPaneRef = useRef<HTMLDivElement | null>(null);
  const leaving = startLeaving !== null;
  useLayoutEffect(() => {
    if (!leaving) return;
    if (coveredPaneRef.current) fade(coveredPaneRef.current);
    const outs = [startRef.current, startLabelRef.current]
      .map((el) => (el ? fade(el, true, true) : undefined))
      .filter((animation): animation is Animation => animation !== undefined);
    let done = false;
    void Promise.all(outs.map((animation) => animation.finished)).then(
      () => {
        // Gone in the frame its fade ends, not a render later.
        if (!done) flushSync(() => setStartLeaving(null));
      },
      () => {},
    );
    return () => {
      done = true;
      for (const animation of outs) animation.cancel();
    };
  }, [leaving]);

  // The bar's actions change with fullscreen (the toggle's corners turn round) and with a first tab
  // (the fullscreen button comes): they fade their new set in. A last tab's going is the whole surface's swap, which the frame fades.
  const actionsRef = useRef<HTMLDivElement | null>(null);
  useSwapFade(actionsRef, `${fullscreen}:${tabEntries}`);
  useEffect(() => {
    if (!swappedIn) return;
    const focused = document.activeElement;
    if (focused !== null && focused !== document.body && !rootRef.current?.contains(focused))
      return;
    startRef.current?.querySelector<HTMLElement>("[data-launch-key]")?.focus();
  }, [swappedIn]);

  // A tab brought back by a reload holds its page once it has been in front, and from then on.
  const seen = useRef(new Set<string>()).current;
  if (open && activeKey !== null) seen.add(activeKey);

  const bodies = (
    <>
      {(tabs.length === 0 || leaving) && (
        <DockStartPage
          key="start"
          ref={startRef}
          choices={startChoices}
          horizontal={horizontal}
          label={S.dock.startPage}
          leaving={leaving}
          style={startLeaving ?? undefined}
        />
      )}
      {tabs.length > 0 && (
        <CoveredPane
          key="tabs"
          ref={coveredPaneRef}
          cover={cover}
          coverClassName="px-(--dock-gutter)"
          className="min-h-0 flex-1"
        >
          {tabs.map((tab) => {
            const key = tabKey(tab);
            const native = borrowedDockPanel(key) ?? key;
            const active = key === activeKey;
            return (
              // The kit's panel hides an inactive tab itself (`data-hidden`) once its cross-fade
              // ends: a `hidden` class here would cut the leaving body before it faded.
              <DockContent
                key={key}
                value={key}
                data-dock-panel={key}
                className="flex h-full min-h-0 flex-col overflow-hidden"
              >
                {/* A hidden dock's shown tab is no more on screen than a covered one: the
                  bodies gate their polling and their reload-on-return on this, and a
                  collapsed dock should cost nothing while it is away. */}
                {hasSlot(native) ? (
                  <NativePanelSlot id={native} />
                ) : kept.get(key) && !seen.has(key) ? null : (
                  <PanelBody
                    id={tab.panel}
                    position={position}
                    merged={merged}
                    active={active && open}
                    fullscreen={fullscreen}
                  />
                )}
              </DockContent>
            );
          })}
        </CoveredPane>
      )}
    </>
  );

  const handle = (
    <DockEdge
      bottom={horizontal ? [bottomDockMinHeight(bottomSpace), bottomMax] : null}
      onValueCommitted={resizeEnd}
      onDoubleClick={onResizerDoubleClick}
    />
  );

  const settledSize = horizontal ? bottomHeight : sideWidth;
  const boxSize = horizontal ? bottomBox : dockWidthCss(preferredWidth);

  // While the strip is dragged it holds the pointer, so a tap on a tab lands as the drag's end
  // (which selects it); the kit's own selection reports keyboard moves.
  const strip = (
    <DockTabList
      ref={stripRef}
      data-testid="dock-tab-strip"
      onWheel={(event) => {
        const el = event.currentTarget;
        if (el.scrollWidth > el.clientWidth && event.deltaX === 0) el.scrollLeft += event.deltaY;
      }}
      {...stripDragProps}
    >
      {stripTabs.map((tab) => (
        <RowContextMenu key={tab.key} getItems={() => tabMenu(tab.key)}>
          <ContextMenuTrigger
            render={
              <KitDockTab
                value={tab.key}
                data-slot="dock-tab-trigger"
                data-testid="dock-tab"
                data-tab-id={tab.key}
                onClose={() => closeByKey(tab.key)}
                closeLabel={`${S.dock.closeTab}: ${tab.label}`}
                // A tap in a strip that is not dragged (the merged one) and the keyboard's press land here.
                {...(tab.badge
                  ? {
                      onClick: tab.badge.onShow,
                      "aria-description": sessionWorkLabel({
                        kind: "approvals",
                        count: tab.badge.count,
                      }),
                    }
                  : {})}
                className={cn(TAB_MENU_MARK, coarsePointer && "h-8")}
              />
            }
          >
            {/* The mark of what waits stands over the icon's place, which the icon keeps: no tab
                moves as it comes and goes. The icon is a hair wider than its place. */}
            <span
              aria-hidden
              className="relative flex size-3.5 shrink-0 items-center justify-center"
            >
              <span className={cn("flex shrink-0", tab.badge && "invisible")}>
                <DockTabIcon {...tab.icon} />
              </span>
              {tab.badge && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <span
                        data-slot="waiting"
                        className="absolute inset-0 flex items-center justify-center [&_svg]:size-3.5"
                      />
                    }
                  >
                    <WorkMark kind="approvals" />
                  </TooltipTrigger>
                  <TooltipContent>
                    {sessionWorkLabel({ kind: "approvals", count: tab.badge.count })}
                  </TooltipContent>
                </Tooltip>
              )}
            </span>
            <span className="min-w-0 truncate">{tab.label}</span>
            {tab.audio !== undefined && <TabSpeaker {...tab.audio} />}
          </ContextMenuTrigger>
        </RowContextMenu>
      ))}
    </DockTabList>
  );

  return (
    <DockFrame
      position={horizontal ? "bottom" : "right"}
      open={open}
      size={boxSize}
      contentSize={settledSize}
      keptBack={!horizontal && isDockKeptBack()}
      animate={!snap}
      animateEntrance={animateEntrance}
      value={tabs.length > 0 ? activeKey : null}
      onHide={hide}
      onValueChange={(key) => {
        if (key !== activeKey) selectTab(key);
      }}
      rootRef={rootRef}
      fullscreen={fullscreen}
      fullscreenHost={coveredElement}
      onFullscreenPhase={onFullscreenPhase}
      swapKey={startEntries}
      header={
        <DockHeader
          data-testid="dock-header"
          {...headerDragProps}
          className={cn("relative", !merged && !fullscreen && "cursor-grab active:cursor-grabbing")}
        >
          {(tabs.length === 0 || leaving) && (
            <span
              ref={startLabelRef}
              aria-hidden={leaving || undefined}
              className={cn(
                "min-w-0 flex-1 truncate px-1.5 text-xs font-medium text-muted-foreground",
                // Leaving: over the strip's start, out of the flow, while it fades.
                leaving &&
                  "pointer-events-none absolute inset-y-0 start-1.5 flex items-center in-data-[side=right]:start-2",
              )}
            >
              {S.dock.startPage}
            </span>
          )}
          {strip}
          <DockActions ref={actionsRef}>
            {addMenu}
            {/* Not on an empty dock's start page: with no tab there is nothing to show full
                screen. While fullscreen it stays where it was, as the one way back — on the start
                page its last tab left too. */}
            {(tabs.length > 0 || fullscreen) && (
              <ListIconButton
                label={fullscreen ? S.dock.exitFullscreen : S.dock.fullscreen}
                size={headerButtonSize}
                data-testid="dock-fullscreen"
                aria-pressed={fullscreen}
                onClick={toggleFullscreen}
              >
                {fullscreen ? <Minimize2Icon /> : <Maximize2Icon />}
              </ListIconButton>
            )}
            {/* Hides the surface (the kit's DockClose, through the frame's onHide): every body
                stays mounted at zero size. A right dock has its switch right beside this. */}
            {horizontal && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <DockClose
                      size={headerButtonSize}
                      aria-label={S.dock.hideDock}
                      data-testid="dock-close"
                    />
                  }
                />
                <TooltipContent>{S.dock.hideDock}</TooltipContent>
              </Tooltip>
            )}
          </DockActions>
        </DockHeader>
      }
      handle={handle}
      overlays={
        overlayActive && <DockDragOverlay candidate={overlayCandidate} element={dockHost()} />
      }
    >
      {bodies}
    </DockFrame>
  );
}

/**
 * The dock's edge to drag, within what the dock may take: its own component, as a right dock's
 * bound follows the area's width while the sidebar is dragged.
 */
function DockEdge({
  bottom,
  ...props
}: {
  /** The least and the tallest a bottom dock may be; null for a dock at the right. */
  bottom: [min: number, max: number] | null;
} & Pick<ComponentProps<typeof DockResizeHandle>, "onValueCommitted" | "onDoubleClick">) {
  const rightMax = useDockAreaWidth((width) =>
    rightDockWidth(maxWidthFor(window.innerWidth))(width),
  );
  return (
    <DockResizeHandle
      data-testid="dock-resizer"
      aria-label={S.dock.resize}
      min={bottom?.[0] ?? panelMinWidth()}
      max={bottom?.[1] ?? rightMax}
      {...props}
    />
  );
}

/**
 * A docked app's speaker, just before the tab's ×, as a browser tab wears it: a speaker while the
 * app sounds, a crossed one while it is muted. A click mutes or unmutes and selects nothing. It
 * sits inside the tab's trigger, so it is a pointer target only (the trigger owns the keyboard;
 * the sidebar's row offers the same toggle as a button).
 */
function TabSpeaker({
  state,
  label,
  onToggle,
}: {
  state: "playing" | "muted";
  label: string;
  onToggle: () => void;
}) {
  const Glyph = state === "muted" ? VolumeXIcon : Volume2Icon;
  const stop = (event: { stopPropagation: () => void; preventDefault: () => void }) => {
    event.stopPropagation();
    event.preventDefault();
  };
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          // ui-allow clickable-box: for the pointer only, inside the tab's own button; the sidebar's row has the button
          <span
            role="button"
            aria-label={label}
            data-audio={state}
            className="-me-1 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground [&_svg]:pointer-events-none [&_svg]:size-3.5"
            onPointerDown={stop}
            onMouseDown={stop}
            onClick={(event) => {
              stop(event);
              onToggle();
            }}
          />
        }
      >
        <Glyph aria-hidden />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

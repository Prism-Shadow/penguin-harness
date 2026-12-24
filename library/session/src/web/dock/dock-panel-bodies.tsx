import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useLayoutEffect,
  useState,
  type ComponentType,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  contextualDockPage,
  dockPageId,
  usePageWorkspace,
} from "@prismshadow/penguin-web/internal";
import { borrowedDockPanel, dockTabs, fullscreenDock, type DockPosition } from "./dock-state";
import {
  dockWidthFor,
  MIN_CONVERSATION_WIDTH,
  MIN_WIDTH_REM,
  RESIZE_HANDLE_PX,
  usePanelWidthValue,
} from "./use-panel-width";
import { LiveSize, useLiveSize } from "@prismshadow/penguin-ui";
import { DockOwnerProvider, type DockOwner } from "./dock-owner";
import type { DockMount } from "./use-dock-mount";

export interface PanelBodyProps {
  id: string;
  loanKey?: string;
  position: DockPosition;
  merged: boolean;
  active: boolean;
  fullscreen: boolean;
}

// A native editor belongs to its Session, across a temporary change of dock edge.
// Each Body keeps one React key and one portal container; only its placement changes.
interface PanelContainers {
  nodes: Map<string, HTMLElement>;
  parking: RefObject<HTMLDivElement | null>;
}
const Area = createContext<LiveSize | null>(null);

/** The dock area's measured size, for a component that reads it once (null outside an area). */
export function useDockArea(): { readonly value: number | null } | null {
  return useContext(Area);
}

/**
 * What `of` makes of the area's width, as a value that re-renders its component when the result
 * changes. The width itself changes on every move of a drag (the sidebar's edge, the window's), so
 * a component asks for what it draws, not for the width.
 */
export function useDockAreaWidth<T extends string | number | boolean | null>(
  of: (width: number | null) => T,
): T {
  return useLiveSize(useContext(Area), of);
}

/** The width of a dock at the right: the one the reader chose, within what the area leaves it. */
export const rightDockWidth = (preferred: number) => (width: number | null) =>
  width === null ? preferred : dockWidthFor(preferred, width);

const Containers = createContext<PanelContainers | null>(null);

type Offset = readonly [top: number, left: number];
/** Where the scrolled boxes in a container stand: moving it in the document puts them all at 0. */
const offsets = new WeakMap<HTMLElement, Map<Element, Offset>>();

function createContainer(): HTMLElement {
  const container = document.createElement("div");
  container.className = "flex h-full min-h-0 flex-col";
  const boxes = new Map<Element, Offset>();
  offsets.set(container, boxes);
  container.addEventListener(
    "scroll",
    ({ target }) => {
      if (!(target instanceof Element)) return;
      if (!boxes.has(target))
        for (const box of boxes.keys()) if (!box.isConnected) boxes.delete(box);
      boxes.set(target, [target.scrollTop, target.scrollLeft]);
    },
    { capture: true, passive: true },
  );
  return container;
}

function place(container: HTMLElement, slot: HTMLElement) {
  if (container.parentNode === slot) return;
  if (
    container.isConnected &&
    slot.isConnected &&
    "moveBefore" in slot &&
    typeof slot.moveBefore === "function"
  )
    slot.moveBefore(container, null);
  else slot.appendChild(container);
}

export function NativePanelSlot({ id }: { id: string }) {
  const pool = useContext(Containers);
  const container = pool?.nodes.get(id);
  const attach = useCallback(
    (slot: HTMLDivElement | null) => {
      if (!slot || !pool || !container) return;
      place(container, slot);
      for (const [box, [top, left]] of offsets.get(container) ?? []) {
        box.scrollTop = top;
        box.scrollLeft = left;
      }
      return () => {
        if (container.parentNode === slot && pool.parking.current)
          place(container, pool.parking.current);
      };
    },
    [container, pool],
  );
  return <div ref={attach} className="flex h-full min-h-0 flex-col" />;
}

/**
 * Which tabs have their body in a container that moves with them from dock to dock: every panel
 * this page draws itself, a Session's tools in their own tabs included. An app that runs in its
 * own frame has none, as the shell lays that frame over the dock and it is never moved.
 */
function useMovesWithTab(): (id: string) => boolean {
  const pages = usePageWorkspace()?.layout.pages;
  return (id) => {
    const pageId = dockPageId(id);
    if (pageId === null) return true;
    const page = pages?.find((item) => item.id === pageId);
    return page !== undefined && contextualDockPage(page.path) !== null;
  };
}

/**
 * The same, for a dock: never, where no {@link DockPanelArea} holds the containers. A body the area
 * holds has its container, also on a page being left, whose tools may have lost their page already.
 */
export function useNativePanelSlots(): (id: string) => boolean {
  const pool = useContext(Containers);
  const moves = useMovesWithTab();
  return (id) => pool !== null && (pool.nodes.has(id) || moves(id));
}

/**
 * The row the conversation and its right dock stand in. It alone hears of the width a drag of the
 * dock's edge ends with: what stands in it, a whole file tree among it, has nothing to draw for
 * that and is laid out by CSS.
 */
function DockRow({
  row,
  size,
  children,
}: {
  row: RefObject<HTMLDivElement | null>;
  size: LiveSize;
  children: ReactNode;
}) {
  const width = useLiveSize(size, rightDockWidth(usePanelWidthValue()));
  return (
    <div
      ref={row}
      data-dock-area
      data-dock-row
      data-right-dock-width={width}
      className="relative flex min-h-0 min-w-0 flex-1"
    >
      {children}
    </div>
  );
}

export function DockPanelArea({
  mounts,
  owner = null,
  Body,
  toolbar,
  right,
  switches,
  children,
}: {
  mounts: DockMount[] | null;
  /** Whose docks these are. While they are not on screen, `mounts` are the ones it last had. */
  owner?: DockOwner | null;
  Body: ComponentType<PanelBodyProps>;
  toolbar: ReactNode;
  right: ReactNode;
  /** The panels' switches, at the window's end whatever the panels do. */
  switches?: ReactNode;
  children: ReactNode;
}) {
  const area = useRef<HTMLDivElement>(null);
  const [size] = useState(() => new LiveSize());
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const hasNativeRO =
      typeof ResizeObserver !== "undefined" && String(ResizeObserver).includes("[native code]");
    if (!hasNativeRO) {
      size.set(element.clientWidth);
      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(() => size.set(element.clientWidth));
      observer.observe(element);
      return () => observer.disconnect();
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries?.[0];
      const w = entry?.contentRect ? Math.round(entry.contentRect.width) : element.clientWidth;
      if (w > 0) size.set(w);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [size]);
  const parking = useRef<HTMLDivElement>(null);
  const pool = useRef<PanelContainers>({ nodes: new Map(), parking }).current;
  const last = useRef(new Map<string, PanelBodyProps>());
  const movesWithTab = useMovesWithTab();
  // A page that is not on screen keeps its bodies where they were: on the page being left they stay
  // drawn until it is gone, and the actual editor is there again when it is come back to, even
  // after visiting another page. None of them is active: it neither asks for, starts nor writes
  // anything while another conversation is on screen.
  const owns = mounts !== null && owner?.live !== false;
  const placements = new Map<string, PanelBodyProps>();
  if (owns) {
    for (const position of ["right", "bottom"] as const) {
      for (const { panel: id } of dockTabs(position)) {
        if (last.current.has(id) && movesWithTab(id))
          placements.set(id, { id, position, merged: false, active: false, fullscreen: false });
      }
    }
  } else {
    for (const [id, body] of last.current)
      placements.set(id, {
        ...body,
        active: false,
        fullscreen: mounts !== null && body.fullscreen,
      });
  }
  // A tab on its way from one dock to the other is in both while the first one closes: it is in
  // the open one.
  for (const { view, open } of owns ? [...mounts].sort((a, b) => +a.open - +b.open) : []) {
    if (!view) continue;
    for (const { panel } of view.tabs) {
      const id = borrowedDockPanel(panel) ?? panel;
      if (!movesWithTab(id)) continue;
      placements.set(id, {
        id,
        ...(id !== panel ? { loanKey: panel } : {}),
        position: view.position,
        merged: view.merged,
        active: open && view.activeKey === panel,
        fullscreen: open && fullscreenDock() === view.position,
      });
    }
  }
  if (owns) last.current = placements;
  for (const id of pool.nodes.keys()) if (!placements.has(id)) pool.nodes.delete(id);
  for (const id of placements.keys()) {
    if (!pool.nodes.has(id) && typeof document !== "undefined") {
      pool.nodes.set(id, createContainer());
    }
  }
  return (
    <Containers.Provider value={pool}>
      <DockOwnerProvider value={owner}>
        <Area.Provider value={size}>
          <DockRow row={area} size={size}>
            {switches}
            <div ref={parking} hidden />
            <div
              data-session-column
              className="flex min-h-0 flex-1 flex-col"
              style={{
                // A window pulled narrower passes widths with no room for both until the sidebar has gone.
                minWidth: `min(${MIN_CONVERSATION_WIDTH}px, calc(100% - ${MIN_WIDTH_REM}rem - ${RESIZE_HANDLE_PX}px))`,
              }}
            >
              {toolbar}
              {children}
            </div>
            {right}
            {/* The switches stand first, so the Tab key goes from them to the bar beside them. What
                the window leaves out of its drag regions counts only after those: their place, once
                more, at the end. */}
            {switches && <div data-no-drag="" aria-hidden className="panel-switches-place" />}
            {[...placements.values()].map((props) => {
              const node = pool.nodes.get(props.id);
              return node ? createPortal(<Body {...props} />, node, props.id) : null;
            })}
          </DockRow>
        </Area.Provider>
      </DockOwnerProvider>
    </Containers.Provider>
  );
}

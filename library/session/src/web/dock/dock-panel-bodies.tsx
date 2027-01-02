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
import { RESIZE_HANDLE_PX } from "@prismshadow/penguin-ui";
import { PageIdentity, useTheme } from "@prismshadow/penguin-web/internal";
import {
  borrowedDockPanel,
  dockTabs,
  matchesDockOwner,
  fullscreenDock,
  type DockPosition,
} from "./dock-state";
import { conversationWidthFor, dockWidthLimit, usePanelWidthValue } from "./use-panel-width";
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
const WidthLimit = createContext(Number.POSITIVE_INFINITY);

export function useDockWidthLimit() {
  return useContext(WidthLimit);
}

const Containers = createContext<PanelContainers | null>(null);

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
      return () => {
        if (container.parentNode === slot && pool.parking.current)
          place(container, pool.parking.current);
      };
    },
    [container, pool],
  );
  return <div ref={attach} className="flex h-full min-h-0 flex-col" />;
}

export function useNativePanelSlots() {
  return useContext(Containers) !== null;
}

export function DockPanelArea({
  mounts,
  sessionId,
  Body,
  toolbar,
  right,
  bottom,
  children,
}: {
  mounts: DockMount[] | null;
  sessionId: string | null;
  Body: ComponentType<PanelBodyProps>;
  toolbar: ReactNode;
  right: ReactNode;
  bottom: ReactNode;
  children: ReactNode;
}) {
  const fullscreen = fullscreenDock();
  const preferred = usePanelWidthValue();
  const area = useRef<HTMLDivElement>(null);
  const [hostWidth, setHostWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const measure = () => setHostWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const { textSize } = useTheme();
  const limit = hostWidth === null ? Number.POSITIVE_INFINITY : dockWidthLimit(hostWidth, textSize);
  const width = Math.min(preferred, limit);
  const page = useContext(PageIdentity);
  const parking = useRef<HTMLDivElement>(null);
  const pool = useRef<PanelContainers>({ nodes: new Map(), parking }).current;
  const last = useRef(new Map<string, PanelBodyProps>());
  // Changing routes briefly detaches the conversation from the foreground dock.
  // Return its actual editor when it is shown again, even after visiting another page.
  const owns = mounts !== null && (sessionId === null || matchesDockOwner(sessionId, page?.id));
  const placements = new Map<string, PanelBodyProps>();
  if (owns) {
    for (const position of ["right", "bottom"] as const) {
      for (const { panel: id } of dockTabs(position)) {
        if (last.current.has(id))
          placements.set(id, { id, position, merged: false, active: false, fullscreen: false });
      }
    }
  } else {
    for (const [id, body] of last.current)
      placements.set(id, { ...body, active: false, fullscreen: false });
  }
  for (const { view, open } of owns ? mounts : []) {
    if (!view) continue;
    for (const { panel } of view.tabs) {
      const id = borrowedDockPanel(panel) ?? panel;
      if (id.startsWith(":")) continue;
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
      const container = document.createElement("div");
      container.className = "flex h-full min-h-0 flex-col";
      pool.nodes.set(id, container);
    }
  }
  return (
    <Containers.Provider value={pool}>
      <WidthLimit.Provider value={limit}>
        <div
          ref={area}
          data-dock-area
          data-right-dock-width={width}
          className="relative grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)_auto]"
        >
          <div ref={parking} hidden />
          {/* Share the toolbar track with the outer grid. Its height also sets the top of
              the bottom dock's fullscreen bounds, even when the draft has no toolbar. */}
          <div
            data-dock-row
            className="col-start-1 row-span-2 row-start-1 grid min-h-0 min-w-0 grid-rows-subgrid"
            style={{
              gridTemplateColumns: `minmax(min(${conversationWidthFor(textSize)}px, calc(100% - ${RESIZE_HANDLE_PX}px)), 1fr) auto`,
            }}
          >
            <div
              data-session-column
              className="row-span-2 grid min-h-0 min-w-0 grid-rows-subgrid"
              inert={fullscreen === "right"}
            >
              <div className="min-w-0">{toolbar}</div>
              <div className="flex min-h-0 min-w-0 flex-col" inert={fullscreen === "bottom"}>
                {children}
              </div>
            </div>
            <div className="row-span-2 flex min-h-0 min-w-0" inert={fullscreen === "bottom"}>
              {right}
            </div>
          </div>
          <div
            data-dock-bottom-area
            aria-hidden
            className="pointer-events-none absolute inset-0 col-start-1 row-start-2 row-end-4"
          />
          <div className="col-start-1 row-start-3 min-w-0" inert={fullscreen === "right"}>
            {bottom}
          </div>
          {[...placements.values()].map((props) => {
            const node = pool.nodes.get(props.id);
            return node ? createPortal(<Body {...props} />, node, props.id) : null;
          })}
        </div>
      </WidthLimit.Provider>
    </Containers.Provider>
  );
}

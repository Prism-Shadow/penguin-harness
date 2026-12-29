/**
 * Dragging a tab, or a whole dock by its header, to the page's other edge: from the moment it
 * leaves the strip that place is drawn as large as the panel will be, and only a release there
 * moves anything. The place is measured once, as the drag begins.
 */
import { useRef, useState, type RefObject } from "react";
import { useDrag } from "@prismshadow/penguin-kit";
import { COARSE_POINTER_QUERY } from "@prismshadow/penguin-web/internal";
import { dockWidthFor, panelWidth } from "./use-panel-width";
import { bottomDockHeight } from "./bottom-dock-size";
import { composerHeight } from "./composer-height";
import { bottomRatio, moveDock, moveTab, reorderDock, type DockPosition } from "./dock-state";

type DockLanding = Pick<DOMRect, "left" | "top" | "width" | "height">;

/**
 * The room a dock at `position` will have after the drop: an open dock there gives its own box,
 * otherwise the kept sizes apply. `emptied`: the drag takes the last tab of the other dock, which
 * closes and leaves its room too.
 */
function dockLanding(host: HTMLElement, position: DockPosition, emptied: boolean): DockLanding {
  const page = host.getBoundingClientRect();
  const open = host
    .querySelector<HTMLElement>(
      `[data-testid='dock'][data-position='${position}'][data-open='true']`,
    )
    ?.getBoundingClientRect();
  if (position === "right") {
    const width = open?.width ?? dockWidthFor(panelWidth(), page.width);
    return { left: page.right - width, top: page.top, width, height: page.height };
  }
  const area = host.querySelector("[data-dock-bottom-area]")?.getBoundingClientRect() ?? page;
  const height =
    open?.height ??
    bottomDockHeight(bottomRatio(), {
      host: page.height,
      area: area.height,
      composer: composerHeight(),
      touch: window.matchMedia(COARSE_POINTER_QUERY).matches,
    });
  const across = emptied ? page : area;
  return {
    left: across.left,
    top: area.bottom - height,
    width: across.width,
    height,
  };
}

/** Whether a pointer is over the place, where a release moves the panel. */
function overLanding({ left, top, width, height }: DockLanding, x: number, y: number) {
  return x >= left && x <= left + width && y >= top && y <= top + height;
}

/** The drag of one dock's tabs: along the strip it puts them in order, out of it it moves them. */
export function useDockDrag({
  root,
  strip,
  position,
  other,
  merged,
  fullscreen,
  tabs,
  activeKey,
}: {
  root: RefObject<HTMLElement | null>;
  strip: RefObject<HTMLElement | null>;
  position: DockPosition;
  other: DockPosition;
  merged: boolean;
  fullscreen: boolean;
  /** How many the strip has. */
  tabs: number;
  activeKey: string | null;
}) {
  /** Out of the strip a drag has one place to go to: where, and if it is over it. */
  const [landing, setLanding] = useState<{ box: DockLanding; over: boolean } | null>(null);
  const landingRef = useRef(landing);
  const changeLanding = (next: typeof landing) => {
    landingRef.current = next;
    setLanding(next);
  };
  const { props } = useDrag<string | null>({
    // The merged view spans both docks: it has no other edge, and a reorder there would move tabs
    // between docks unseen. A press in the add menu comes through React's tree, not the page's.
    sourceAt: (target) => {
      const header = target.closest<HTMLElement>("[data-testid='dock-header']");
      if (merged || !header || !root.current?.contains(header)) return null;
      const tab = target.closest<HTMLElement>("[data-slot='dock-tab']");
      const key = tab?.querySelector<HTMLElement>("[data-tab-id]")?.dataset.tabId;
      if (tab && key)
        return target.closest("[data-slot='dock-tab-close'], [data-audio]")
          ? null
          : { element: tab, item: key };
      // By its header the whole dock goes; a fullscreen one has grown past its edge.
      const bar = strip.current;
      if (fullscreen || tabs === 0 || !bar || target.closest("button")) return null;
      return { element: bar, item: null };
    },
    onMove: ({ x, y, item: key }) => {
      const bar = strip.current;
      const host = root.current?.closest<HTMLElement>("[data-dock-host]");
      if (!bar || !host) return;
      const { top, bottom } = bar.getBoundingClientRect();
      // Out of the strip, with a little slack: the place at the right lies over a bottom dock's own
      // header, and a press that slips there moves nothing. Not while fullscreen: a reorder only.
      if (!fullscreen && (y < top - 20 || y > bottom + 20)) {
        const now = landingRef.current;
        // Measured once: nothing moves until it is let go.
        const box = now?.box ?? dockLanding(host, other, key === null || tabs === 1);
        const over = overLanding(box, x, y);
        if (over !== now?.over) changeLanding({ box, over });
        return;
      }
      if (landingRef.current) changeLanding(null);
      if (key === null) return;

      // Within the strip: live reorder against the other tabs' midpoints.
      const tabEls = [...bar.querySelectorAll<HTMLElement>("[data-tab-id]")];
      const others = tabEls.filter((el) => el.dataset.tabId !== key);
      const before = others.findIndex((el) => {
        const rect = el.getBoundingClientRect();
        return x < rect.left + rect.width / 2;
      });
      const next = others.map((el) => el.dataset.tabId as string);
      next.splice(before === -1 ? next.length : before, 0, key);
      reorderDock(position, next);
    },
    onDrop: ({ item: key }) => {
      if (!landingRef.current?.over) return;
      const host = root.current?.closest<HTMLElement>("[data-dock-host]");
      const shownKey = key ?? activeKey;
      if (key === null) moveDock(position, other);
      else moveTab(key, other);
      // The picture goes to the tab where it now stands.
      return () =>
        shownKey === null
          ? null
          : host
              ?.querySelector(`[data-position='${other}'] [data-tab-id="${CSS.escape(shownKey)}"]`)
              ?.closest<HTMLElement>("[data-slot='dock-tab']");
    },
    onEnd: () => changeLanding(null),
  });
  return { landing, props };
}

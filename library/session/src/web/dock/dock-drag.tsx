/**
 * Dragging a tab, or a whole dock by its header, to the page's other edge: from the moment it
 * leaves the strip that place is drawn as large as the panel will be, and only a release there
 * moves anything. The place is measured once, as the drag begins.
 */
import { COARSE_POINTER_QUERY } from "@prismshadow/penguin-web/internal";
import { dockWidthFor, panelWidth } from "./use-panel-width";
import { bottomDockHeight } from "./bottom-dock-size";
import { composerHeight } from "./composer-height";
import { bottomRatio, type DockPosition } from "./dock-state";

export type DockLanding = Pick<DOMRect, "left" | "top" | "width" | "height">;

/**
 * The room a dock at `position` will have after the drop: an open dock there gives its own box,
 * otherwise the kept sizes apply. `emptied`: the drag takes the last tab of the other dock, which
 * closes and leaves its room too.
 */
export function dockLanding(
  host: HTMLElement,
  position: DockPosition,
  emptied: boolean,
): DockLanding {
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
export function overLanding({ left, top, width, height }: DockLanding, x: number, y: number) {
  return x >= left && x <= left + width && y >= top && y <= top + height;
}

/**
 * The app window's dock column (`AppShell`'s `dock` slot): a panel that belongs to the whole app
 * rather than to a page, docked on the window's right edge beside the main column, and, where the
 * caller lets the reader size it, the handle on its start edge.
 *
 * Width. The column is the theme's own width (no wider than the window's bounds allow) until the
 * reader drags the edge, and from then on the dragged width in px, brought within the current
 * window's bounds (dock-width.ts) as it is drawn: a window that narrows shows the column at its ceiling without touching the width the
 * caller keeps. While a drag holds the handle the column follows the pointer, and the caller
 * hears of the width once, on the release; an arrow key, and a double click back to the theme's
 * width, reach the caller at once.
 *
 * The handle lies inside the column along its start edge rather than straddling it: a theme may
 * clip the column to its rounded frame, which would cut a straddling handle's outer half away.
 * The column is in flow and makes no stacking context, so the main column reflows beside it and
 * the menus the column opens are not trapped.
 */
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useMeasuredWidth } from "../../layout/measure/use-measured-width";
import { ResizeHandle } from "../../layout/resize-handle/resize-handle";
import { clampDockWidth, DOCK_MIN_WIDTH, dockMaxWidth } from "./dock-width";
import { useWindowWidth } from "./use-window-width";

/** Lets the reader size the column by dragging its start edge. */
export interface DockResize {
  /** The width the reader gave the column, in px; null keeps the theme's own width. */
  width: number | null;
  /** The handle's accessible name and tooltip. */
  label: string;
  /**
   * The width to keep, once per gesture (a drag's release, an arrow key), already within the
   * bounds; null on a double click, back to the theme's own width.
   */
  onChange: (width: number | null) => void;
}

/**
 * The theme's own width, as a class, until the edge is dragged: room for a file name, and for a
 * transfer's speed and time left beside its amount on one line.
 */
const THEME_WIDTH = " w-80";

export function DockColumn({ resize, children }: { resize?: DockResize; children: ReactNode }) {
  const windowWidth = useWindowWidth();
  const columnRef = useRef<HTMLDivElement | null>(null);
  const [live, setLive] = useState<number | null>(null);
  const requested = useRef<number | null>(null);

  const chosen = resize?.width ?? null;
  const width = live ?? (chosen === null ? null : clampDockWidth(chosen, windowWidth));
  const themeWidth = useMeasuredWidth(columnRef);
  const shown = width ?? (themeWidth > 0 ? themeWidth : undefined);

  const follow = (event: PointerEvent): void => {
    // Against the column's own end edge, so a drag that outruns the bounds comes back in step.
    const end = columnRef.current?.getBoundingClientRect().right ?? windowWidth;
    const next = clampDockWidth(end - event.clientX, windowWidth);
    requested.current = next;
    setLive(next);
  };
  const begin = (): void => {
    requested.current = null;
  };
  const finish = (committed: boolean): void => {
    const next = requested.current;
    requested.current = null;
    // A press that never moved (each half of a double click) keeps the width it found.
    if (committed && next !== null) resize?.onChange(next);
    setLive(null);
  };
  // A positive step moves the edge right, which narrows a column docked on the right.
  const step = (delta: number): void => {
    if (shown !== undefined) resize?.onChange(clampDockWidth(shown - delta, windowWidth));
  };

  return (
    <div
      ref={columnRef}
      data-slot="dock"
      style={
        width !== null
          ? { width }
          : windowWidth > 0
            ? { maxWidth: dockMaxWidth(windowWidth) }
            : undefined
      }
      className={`relative flex min-h-0 shrink-0 flex-col border-l border-line${width === null ? THEME_WIDTH : ""}`}
    >
      {children}
      {resize !== undefined && (
        <div className="absolute inset-y-0 left-0 z-handle flex">
          <ResizeHandle
            axis="x"
            label={resize.label}
            value={shown}
            min={DOCK_MIN_WIDTH}
            max={dockMaxWidth(windowWidth)}
            onResizeStart={begin}
            onResize={follow}
            onResizeEnd={finish}
            onStep={step}
            onReset={() => resize.onChange(null)}
          />
        </div>
      )}
    </div>
  );
}

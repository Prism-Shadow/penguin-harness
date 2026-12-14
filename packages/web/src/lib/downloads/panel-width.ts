/**
 * The download panel's width as the reader dragged it, while it is docked on the window's right
 * edge: a layout preference of this browser, in px, kept like the sidebar's (sidebar-width.ts).
 * Nothing stored, or anything that does not read as a positive number, is the theme's own width;
 * a double click on the handle clears the key. The shell brings the width within the current
 * window's bounds as it draws it, so a value carried over from a larger screen is not rewritten
 * here. Written once per gesture (a drag's release, an arrow key), never per frame.
 */
import { useCallback, useState } from "react";
import { parseSidebarWidth } from "../sidebar-width";

export const PANEL_WIDTH_KEY = "penguin.downloads.width";

function readWidth(): number | null {
  try {
    return parseSidebarWidth(localStorage.getItem(PANEL_WIDTH_KEY));
  } catch {
    return null;
  }
}

function writeWidth(width: number | null): void {
  try {
    if (width === null) localStorage.removeItem(PANEL_WIDTH_KEY);
    else localStorage.setItem(PANEL_WIDTH_KEY, String(Math.round(width)));
  } catch {
    /* best-effort persistence (quota limits / private browsing) */
  }
}

/** The stored width and its setter, in the shape `AppShell`'s `dockResize` takes. */
export function useDownloadsPanelWidth(): {
  width: number | null;
  onChange: (width: number | null) => void;
} {
  const [width, setWidth] = useState(readWidth);
  const onChange = useCallback((next: number | null) => {
    setWidth(next);
    writeWidth(next);
  }, []);
  return { width, onChange };
}

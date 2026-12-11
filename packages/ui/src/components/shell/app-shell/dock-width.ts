/**
 * The dock column's width bounds, as numbers (node-testable). They hold the width a reader drags
 * the column to; the theme's own width, which the column has until it is first dragged, is a
 * class and follows the text size instead.
 *
 * Pixels, not rem, for the reason the navigation column's are (nav-width.ts): the bounds are
 * compared with pointer positions and stored as the reader left them, and the root font size is
 * the reader's own setting.
 */

/** Narrowest the column may be dragged: a file name and a row's actions still fit side by side. */
export const DOCK_MIN_WIDTH = 240;

/** Widest the column may be dragged on any window. */
export const DOCK_MAX_WIDTH = 480;

/**
 * The share of the window the column may take at most. Less than the navigation column's: the
 * main column between the two holds the page, and on a chat page the conversation's own docks.
 */
const DOCK_MAX_SHARE = 0.3;

/**
 * The widest the column may be on a window this wide: the hard ceiling, or the window's share
 * when that is less, never under the minimum. An unknown window (0) takes the hard ceiling.
 */
export function dockMaxWidth(windowWidth: number): number {
  if (windowWidth <= 0) return DOCK_MAX_WIDTH;
  return Math.max(
    DOCK_MIN_WIDTH,
    Math.min(DOCK_MAX_WIDTH, Math.round(windowWidth * DOCK_MAX_SHARE)),
  );
}

/** A width brought within the bounds of a window this wide, in whole pixels. */
export function clampDockWidth(width: number, windowWidth: number): number {
  const asked = Number.isFinite(width) ? Math.round(width) : DOCK_MIN_WIDTH;
  return Math.min(dockMaxWidth(windowWidth), Math.max(DOCK_MIN_WIDTH, asked));
}

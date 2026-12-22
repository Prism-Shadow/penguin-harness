/**
 * The navigation column's width bounds, as numbers (node-testable). They hold the width a reader
 * drags the column to; the theme's own width, which the column has until it is first dragged,
 * is a class and follows the theme's spacing unit and the text size instead.
 *
 * Pixels, not rem: the bounds are compared with pointer positions and stored as the reader left
 * them, and the root font size is the reader's own setting, so a rem bound would move under a
 * stored width every time the text size changed.
 */

/** Narrowest the column may be dragged: the menu rows and a conversation title still read. */
export const NAV_MIN_WIDTH = 240;

/** Leave the page and its controls room as the navigation column grows. */
const MIN_PAGE_WIDTH = 480;

export function navMaxWidth(shellWidth: number): number {
  return Math.max(NAV_MIN_WIDTH, shellWidth - MIN_PAGE_WIDTH);
}

/** A width brought within the bounds of the shell, in whole pixels. */
export function clampNavWidth(width: number, shellWidth: number): number {
  const asked = Number.isFinite(width) ? Math.round(width) : NAV_MIN_WIDTH;
  return Math.min(navMaxWidth(shellWidth), Math.max(NAV_MIN_WIDTH, asked));
}

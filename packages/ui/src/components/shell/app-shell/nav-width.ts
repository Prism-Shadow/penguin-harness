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

/** Reserve space for the page, up to half of a narrow shell. */
const PAGE_RESERVE = 480;

export function navMaxWidth(shellWidth: number): number {
  const reserved = Math.min(PAGE_RESERVE, Math.ceil(shellWidth / 2));
  return Math.max(NAV_MIN_WIDTH, shellWidth - reserved);
}

/** A width brought within the bounds of the shell, in whole pixels. */
export function clampNavWidth(width: number, shellWidth: number): number {
  const asked = Number.isFinite(width) ? Math.round(width) : NAV_MIN_WIDTH;
  return Math.min(navMaxWidth(shellWidth), Math.max(NAV_MIN_WIDTH, asked));
}

/**
 * The floating dock launcher's fixed geometry (px), with no imports: the bottom dock's height
 * rule (bottom-dock-size.ts) reserves room for the ball, and the dock store reaches that rule,
 * so anything imported here would load with the store. dock-launcher-state.ts re-exports these
 * beside the decisions that use them.
 */

/** The ball's diameter (px). Raised from 44 on 2026-09-15: the ball, its entries and the caption read too small. */
export const LAUNCHER_SIZE = 56;
/** Room kept between the ball and the body's top and bottom edges (px). */
export const LAUNCHER_EDGE_MARGIN = 12;
/**
 * The always-visible caption below the ball (px): its gap to the ball plus the pill's own
 * height. It hangs outside the ball's box, so the vertical clamp has to reserve it or the
 * caption would be the first thing the composer covers.
 */
export const LAUNCHER_CAPTION_HEIGHT = 30;
/**
 * The shortest body that holds the ball and its caption whole with the margin above and below
 * (px). In a shorter one the bounds pin the ball at the top margin and the caption hangs onto
 * the composer.
 */
export const LAUNCHER_BODY_MIN_HEIGHT =
  LAUNCHER_SIZE + LAUNCHER_CAPTION_HEIGHT + 2 * LAUNCHER_EDGE_MARGIN;

/**
 * The clear margin the ball needs beside the transcript's column to rest out (px): the kit's
 * resting inset from the pane's edge (16), the ball at the app's largest spacing unit
 * (LAUNCHER_SIZE covers 48px at 0.25rem and 53.76px at 0.28rem) and an 8px gap to the column.
 * With less room the resting ball would sit on the column (a Result well's copy button, a row's
 * chevron), so it waits tucked in its edge tab instead.
 */
export const LAUNCHER_COLUMN_CLEARANCE = 16 + LAUNCHER_SIZE + 8;

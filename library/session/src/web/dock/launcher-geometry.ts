/**
 * The floating dock launcher's fixed geometry (px), with no imports: the bottom dock's height
 * rule (bottom-dock-size.ts) reserves room for the ball, and the dock store reaches that rule,
 * so anything imported here would load with the store. dock-launcher-state.ts re-exports these
 * beside the decisions that use them.
 */

/** The ball's diameter (px). Raised from 44 on 2026-09-15: the ball, its entries and the caption read too small. */
export const LAUNCHER_SIZE = 56;
/**
 * The ball's inset from the body's right edge (px): the ball floats well clear of the edge
 * rather than sitting against it, and that room is what keeps the caption centred. A caption
 * centred under the ball may be up to LAUNCHER_SIZE + 2·LAUNCHER_EDGE_INSET − 12 ≈ 108px wide
 * before it touches the body's edge — wider than the longest name it shows ("Hide launcher"),
 * so nothing has to slide sideways to stay inside.
 */
export const LAUNCHER_EDGE_INSET = 32;
/**
 * The right gutter the transcript keeps clear while the ball is up (px): the ball's inset, the
 * ball, and 24px of air — the stream's own side padding — between the ball and the column. Its
 * caption at rest is narrower than the ball's 56px plus 2 × 22px, so it stays in the gutter too.
 * The launcher publishes it on its body as LAUNCHER_GUTTER_VAR, and the message stream's right
 * padding grows into it only where the column's own centred margin is narrower (2026-12-15:
 * the ball used to sit on approval cards and bubbles at 1024px).
 */
export const LAUNCHER_GUTTER = LAUNCHER_EDGE_INSET + LAUNCHER_SIZE + 24;
/** The CSS custom property that carries LAUNCHER_GUTTER to the message stream (unset: no gutter). */
export const LAUNCHER_GUTTER_VAR = "--launcher-gutter";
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
 * (LAUNCHER_SIZE covers 48px at 0.25rem and 53.76px at 0.28rem, and grows with the text size as
 * the ball does: `rootPx` is the page's font size) and an 8px gap to the column.
 * With less room the resting ball would sit on the column (a Result well's copy button, a row's
 * chevron), so it waits tucked in its edge tab instead.
 */
export const launcherColumnClearance = (rootPx: number): number =>
  16 + LAUNCHER_SIZE * ((rootPx || 16) / 16) + 8;

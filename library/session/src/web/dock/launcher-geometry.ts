/**
 * The floating dock launcher's fixed geometry (px), with no imports: the dock store reaches it by
 * the bottom dock's height rule (bottom-dock-size.ts), and anything imported here would load with it.
 */

/** The ball's diameter. */
const LAUNCHER_SIZE = 56;

/** The shortest body that holds the ball and its name whole, with a margin of 12 above and below. */
export const LAUNCHER_BODY_MIN_HEIGHT = LAUNCHER_SIZE + 30 + 2 * 12;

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

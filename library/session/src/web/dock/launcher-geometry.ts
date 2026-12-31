/**
 * The floating dock launcher's fixed geometry (px), with no imports: the dock store reaches it by
 * the bottom dock's height rule (bottom-dock-size.ts), and anything imported here would load with it.
 */

/** The ball's diameter. */
const LAUNCHER_SIZE = 56;

/** The shortest body that holds the ball and its name whole, with a margin of 12 above and below. */
export const LAUNCHER_BODY_MIN_HEIGHT = LAUNCHER_SIZE + 30 + 2 * 12;

/**
 * The margin the ball needs beside the transcript's column to rest out (px): the kit's inset from
 * the edge (16), the ball at the largest spacing (it grows with the text, `rootPx`) and an 8px gap.
 */
export const launcherColumnClearance = (rootPx: number): number =>
  16 + LAUNCHER_SIZE * ((rootPx || 16) / 16) + 8;

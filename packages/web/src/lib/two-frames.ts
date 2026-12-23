/**
 * Runs `work` once the frame now being made has painted, as the next one begins. A page that is not
 * drawn waits until it is; work that must not wait for that takes `afterPaint` (palette/frames.ts).
 */
export function twoFrames(work: () => void): void {
  requestAnimationFrame(() => requestAnimationFrame(work));
}

/**
 * Barrel for shared background-session infrastructure.
 */
export { BackgroundRegistry } from "./registry.js";
export type { BackgroundTask } from "./registry.js";
export { clampYield, maxYieldMs, tailForReport, reportLabel } from "./limits.js";
export { afterRunTime, runTimeText } from "./run-time.js";
export { collectUntil } from "./detach.js";
export { WakeSignal } from "./wake-signal.js";
export { CappedTextBuffer } from "./capped-buffer.js";

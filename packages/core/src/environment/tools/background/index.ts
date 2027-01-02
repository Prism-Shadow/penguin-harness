/**
 * Barrel for shared background-session infrastructure.
 */
export { BackgroundRegistry } from "./registry.js";
export type { BackgroundTask } from "./registry.js";
export { callLabel, clampYield, tailForReport, reportLabel, subagentLabel } from "./limits.js";
export { collectUntil } from "./detach.js";
export { WakeSignal } from "./wake-signal.js";
export { CappedTextBuffer } from "./capped-buffer.js";

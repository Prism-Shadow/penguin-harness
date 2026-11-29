/**
 * The engine's entry: the ReAct loop and the contract it is composed through. The modules
 * beside this one are the loop's parts and are imported from here by nothing outside it, save
 * the pure builders Trace replay shares (compaction-carry.ts, rejected-images.ts).
 */
export { ContextEngine } from "./context-engine.js";
export { compactAvailability } from "./compaction-policy.js";
export { reconnectDelayMs } from "./reconnect.js";
export type {
  CompactAvailability,
  CompactionSettings,
  CompactionToolGate,
  CompactionToolVerdict,
} from "./compaction-policy.js";
export type {
  ContextEngineDeps,
  EngineInitialState,
  OpenContextOptions,
  OpenedContext,
  RunOptions,
  TraceSink,
} from "./engine-deps.js";

/**
 * Barrel for the long-running command session module.
 */
export { CommandSessionManager } from "./session-manager.js";
export { ManagedSession, commandMetaForExit, isStopSignal, resultForExit } from "./session.js";
export type { CommandExitMetaOptions, ProcessExit, SpawnOptions } from "./session.js";
export { resolveShell, sessionShell } from "./shell.js";
export {
  appendPathEnv,
  mergeEnvLayers,
  pathAppendPrefix,
  pathPrependPrefix,
  pathShellPrefix,
  prependPathEnv,
} from "./path-prepend.js";
export {
  bundledRipgrepDir,
  ensureSafeRipgrepDir,
  resolveBundledRipgrepDir,
  setRipgrepAssetsSource,
} from "./ripgrep.js";
export type { ResolveBundledRipgrepOptions } from "./ripgrep.js";
export type { ShellInvocation, ResolveShellOptions } from "./shell.js";
export {
  DEFAULT_EXEC_YIELD_MS,
  DEFAULT_WRITE_YIELD_MS,
  DEFAULT_EMPTY_POLL_YIELD_MS,
} from "./limits.js";
export { ServiceUrlScanner, extractLastLocalUrl } from "./service-url.js";
export {
  parsePsPids,
  parseSsListenPorts,
  parseLsofListenPorts,
  parseWindowsProbe,
  probeGroupListenPorts,
} from "./port-probe.js";
export type { ListenSocket } from "./port-probe.js";

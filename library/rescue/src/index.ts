/**
 * Hard-embedded rescue and harness-history domain. Not a plugin: `packages/server` and
 * `packages/web` link this package directly so version rollback and crash recovery remain
 * available even when plugins or the app's module tree fail to boot.
 */
export {
  BOOT_KEEP_DELAY_MS,
  HISTORY_KEEP,
  HarnessHistoryBuilds,
  HarnessHistoryChannels,
  HarnessHistoryIface,
  HarnessHistoryPaths,
  HarnessHistoryRuntime,
  HarnessHistoryStore,
  HarnessHistoryTable,
  KEEP_VERSIONS,
  versionId,
} from "./harness-history.js";
export type { HarnessInfo, HarnessTable } from "./harness-history.js";
export type {
  HarnessHistory,
  HarnessHistoryEntry,
  IfaceChange,
  IfacesDiff,
  IfacesSummary,
  MemberChange,
  ModuleChange,
  RollbackFailure,
  VersionHistoryDiffResponse,
  VersionHistoryResponse,
  VersionRollbackResponse,
} from "./types.js";

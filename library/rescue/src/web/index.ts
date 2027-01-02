/**
 * Hard-embedded Web rescue surface: root error boundary, boot-failure fallback panel, safe mode,
 * command palette, and harness history overlay. Compiled directly into `packages/web` outside the
 * plugin/module tree so it stays reachable when plugins or the app tree fail to boot.
 */
export { ErrorBoundary } from "./error-boundary";
export { HarnessHistoryOverlay } from "./harness-history-overlay";
export { ModuleTreeView } from "./module-tree-view";
export { RescuePalette, hostCommandActions } from "./palette";
export { RescuePanel, bootFailedRoot } from "./rescue-panel";
export { SAFE_PARAM, adoptSafeModeParam, isSafeMode, setSafeMode, useSafeMode } from "./safe-mode";
export { SafeModeMarker } from "./safe-mode-marker";

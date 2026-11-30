/**
 * The web app's internals the domain packages' web halves compile against, one surface: each
 * domain's web half under library/ consumes the web host through this subpath
 * (`@prismshadow/penguin-web/internal`), so its imports name one seam instead of reaching into
 * the host's file tree.
 *
 * Leaf sources only: every file a statement here forwards from is free of runtime imports of the
 * moved halves' faces, so loading this hub can never loop back into a moved module. (The one face
 * mention, lib/strings.ts's model group sort, is a type-only import and compiles away.) The
 * forwards from the app's feature modules — whose pages import the moved halves' faces — live in
 * the sibling hub (`@prismshadow/penguin-web/internal-hub`, src/internal-hub.ts), which the moved
 * halves read their feature names through only where the name is read after loading.
 *
 * The re-export order is the load cycle's protection: the library-face re-exports below pull the
 * moved code back in while this file is still loading, and a moved module's body can run then —
 * so every leaf a moved module's body reads is re-exported above those faces.
 *
 * Deliberately a re-export hub and nothing more: no logic, no defaults.
 */

// Top-of-file leaf bindings read at module evaluation time by moved session modules:
export { subscribeAccountApplied, syncedStorage, writeCached } from "./lib/account-sync/cache";
export { LAUNCHER_HIDDEN_KEY, STEER_MODE_KEY } from "./lib/account-sync/prefs";
export { onCommand } from "./lib/shortcuts/dispatcher";
export { chordEquals, chordOf, parseChord } from "./lib/shortcuts/chord";
export * from "./api/client";
export * from "./api/endpoints";
export * from "./api/tool-types";
export * from "./api/sse";
export { useMachines } from "./state/machines";
export * from "./components/ui/avatar-picker";
export * from "./components/ui/stat-hint";
export * from "./lib/agent-avatar";
export * from "./lib/agent-deletion-progress";
export * from "./lib/agent-employment";
export * from "./lib/agent-location";
export * from "./lib/agent-plugin-install";
export * from "./lib/api-error";
export * from "./lib/app-center-path";
export * from "./lib/archive-download";
export * from "./lib/builtin-agents";
export * from "./lib/card-open";
export * from "./lib/chat-session";
export * from "./lib/context";
export * from "./lib/default-models-request";
export * from "./lib/desktop-renderer";
export * from "./lib/dock-panel-empty";
export * from "./lib/failure";
export * from "./lib/format";
export * from "./lib/history/history-read";
export * from "./lib/instant-setting";
export * from "./lib/local-first";
export * from "./lib/machine-agent-lists";
export * from "./lib/machine-link";
export * from "./lib/model-grouping";
export * from "./lib/model-group-order";
export * from "./lib/model-onboarding";
export * from "./lib/model-tags";
export * from "./lib/nav-icons";
export * from "./lib/plugin-modules";
export * from "./lib/project-change-events";
export * from "./lib/project-scope";
export * from "./lib/project-settings-location";
export * from "./lib/protocol-client-types";
export * from "./lib/read-store";
export * from "./lib/running-apps";
export * from "./lib/semantic-id";
export * from "./lib/sidebar-contributions";
export * from "./lib/skill-use";
export * from "./lib/stat-icons";
export * from "./lib/status-tone";
export * from "./lib/strings";
export * from "./lib/system-app-notes";
export * from "./lib/system-apps";
export * from "./lib/todo-dismissals";
export * from "./lib/toast-api-error";
export * from "./lib/tone";
export * from "./lib/use-document-title";
export * from "./lib/use-opened-in-project";
export * from "./lib/use-project-todos";
export * from "./lib/use-update-badges";
export * from "./lib/workbench-shortcut";
export * from "./lib/workbench-tabs";
export * from "./state/auth";
export * from "./state/locale";
export * from "./state/machines";
export * from "./state/project";
export * from "./state/theme";
export * from "./state/use-tool-bindings";

// Additional leaf bindings consumed by library/session/src/web:
export * as api from "./api/endpoints";
export { probeSession } from "./api/session-probe";
export * from "./api/socket";
export { VersionStamp } from "./components/account/version-stamp";
export { chordKeys } from "./components/ui/chord-kbd";
export {
  GROUP_MODE_ICONS,
  GroupPager,
  Icon,
  SORT_MODE_ICONS,
  initialGroupMode,
  newEntityForGroupMode,
  storeGroupMode,
} from "./components/ui/group-list";
export type { GroupMode } from "./components/ui/group-list";
export {
  CONTEXT_MENU_ACTIONS,
  HOVER_ROW_ACTIONS,
  sessionRowActions,
} from "./components/ui/session-row-menu";
export type { SessionRowAction } from "./components/ui/session-row-menu";
export { restoreSelection } from "./components/ui/text-selection";
export { Truncated } from "./components/ui/truncated";
export { a2uiDrafts } from "./lib/a2ui-drafts";
export { isDesktopShellWindow } from "./lib/account-menu";
export {
  compactionDegraded,
  compactionResultVisible,
  compactionShortOfRoom,
  compactionSummaryAsked,
  compactionSummaryText,
  refusalHandoff,
} from "./lib/amsp/compaction-summary";
export { handoverNoteText } from "./lib/amsp/context-opening";
export {
  aggregateMemoryChanges,
  isFolderFilePath,
  memoryRowKey,
  orderUnderTopics,
  sameMemoryChanges,
} from "./lib/amsp/memory-changes";
export type {
  MemoryChangeOp,
  MemoryChangeRow,
  MemoryLocateTarget,
} from "./lib/amsp/memory-changes";
export {
  FIRST_PAINT_BYTES,
  TAIL_UNITS,
  createStreamController,
} from "./lib/amsp/stream-controller";
export type {
  HistoryTransfer,
  OlderHistoryState,
  PendingApproval,
  StreamController,
} from "./lib/amsp/stream-controller";
export {
  approvalKey,
  createStreamModel,
  elidedRecordsOf,
  finalizeHistory,
  hasPendingWithinOrigin,
  localWorkTime,
  pushMessage,
  pushMessages,
  seedHistoryWindow,
} from "./lib/amsp/stream-model";
export type {
  ChatItem,
  CompactionHandover,
  CompactionItem,
  LlmErrorItem,
  McpConnectItem,
  McpServerOutcome,
  McpToolSummary,
  NestedSessionMeta,
  ReconnectItem,
  StreamModel,
  ThinkingItem,
  ToolCallItem,
} from "./lib/amsp/stream-model";
export {
  bucketCostUsd,
  formatTaskStats,
  liveSessionElapsedMs,
  mergedIntervalMs,
  sessionElapsedBreakdown,
} from "./lib/amsp/task-stats";
export type { BucketPricing, TaskStats, TaskStatsTracker } from "./lib/amsp/task-stats";
export { attachmentFileName, splitAttachments } from "./lib/attachments";
export { PENGUIN_LOGO_URL } from "./lib/brand-logo";
export { CONTEXT_PART_COLORS } from "./lib/category-colors";
export { writeClipboard } from "./lib/clipboard";
export { useCompany as useCompanyContext } from "./lib/company-context";
export { confirmClose, setCloseGuard } from "./lib/dock-close-guard";
export {
  dockPanelDefinition,
  dockPanels,
  dockPanelsVersion,
  panelGlyphPath,
  panelLabel,
  registerDockPanel,
  subscribeDockPanels,
  useDockPanels,
  useSessionWorkbenchPanels,
} from "./lib/dock-panel-registry";
export type { DockPanelBodyProps, DockPanelDefinition, PanelId } from "./lib/dock-panel-registry";
export {
  draftUploads,
  forgetDraftUploads,
  hasDraftUploads,
  parkDraftUploads,
} from "./lib/draft-uploads";
export type { DraftUploads } from "./lib/draft-uploads";
export { dropRegionAction, isFileDrag, splitDroppedFiles } from "./lib/file-drop";
export type { DragSignal, DropRegionAction } from "./lib/file-drop";
export { isFilePathLike, toWorkspaceRelative } from "./lib/file-path";
export { FIND_LOAD_OLDER_EVENT, FIND_MORE_ATTR } from "./lib/find-dom";
export { FindRevealContext, useRegionRevealed } from "./lib/find-expand";
export { elidedArgumentsPreview, elidedPreview } from "./lib/history/elided-preview";
export { transferAmount } from "./lib/history/transfer-amount";
export { isLongPaste, longPasteFileName } from "./lib/long-paste";
export { cachedMachineAgents, rememberMachineAgents } from "./lib/machine-cache";
export { useMachineModels } from "./lib/machine-models";
export type {
  MainSidebarProps,
  SidebarBindingReader,
  SidebarNavSelector,
  SidebarPagesReader,
} from "./lib/main-sidebar-bindings";
export {
  DRAFTS_GROUP_KEY,
  DRAG_POINTER_QUERY,
  GROUP_ACTION_CLASS,
  GROUP_DRAG_MIME,
  NEW_CHAT_ICON,
  SESSION_DRAG_MIME,
  collapsedGroupsKey,
  isGroupDrag,
  loadGroupSet,
  pinnedGroupsKey,
  saveGroupSet,
} from "./lib/main-sidebar-persistence";
export { createDeps } from "./lib/module-deps";
export {
  contributionShown,
  gatedComponent,
  subscribeModuleGates,
  useContributionShown,
  useModuleGates,
} from "./lib/module-gate";
export { publishPageAgent, usePageAgent } from "./lib/page-agent";
export { PageIdentity, usePaneFocus } from "./lib/page-focus";
export { PAGE_DRAG_TYPE, pageSessionId } from "./lib/page-layout";
export type { OpenPage } from "./lib/page-layout";
export {
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
  clampView,
  fitView,
  panBy,
  viewTransform,
  wheelZoomFactor,
  zoomAt,
} from "./lib/canvas-view";
export type { CanvasSize, CanvasView } from "./lib/canvas-view";
export * from "./lib/page-slot";
export { usePageWorkspace } from "./lib/page-workspace-context";
export {
  PERMISSION_LEVEL_GLYPH,
  PERMISSION_LEVEL_TONE,
  UNCONFINED,
  approvalModePick,
  draftSandboxAfter,
  firstUnavailableBackend,
  matchPreset,
  menuRowLevel,
  permissionLevel,
  permissionMenu,
  presetBlock,
  presetEffects,
  presetPick,
  presetsOf,
  sandboxSwitchOff,
} from "./lib/permission-level";
export type { PermissionLevel, PermissionPick, PresetBlock } from "./lib/permission-level";
export { onPluginConfigSaved } from "./lib/plugin-config-event";
export { randomHex } from "./lib/random-id";
export { resolveReplyLink } from "./lib/reply-link";
export { inEditable, writeSelectionCopy } from "./lib/selection-copy";
export {
  LINK_MENU_ITEMS,
  SELECTION_MENU_ITEMS,
  excerptLabel,
  excerptReference,
  linkAnchor,
  menuLinkHref,
  selectionEndAnchor,
  streamMenuContent,
} from "./lib/selection-menu";
export { apiUrl } from "./lib/server-context";
export {
  sessionActivity,
  sessionActivityLabel,
  sessionBackgroundTasks,
  sessionRowActivity,
} from "./lib/session-activity";
export type { SessionActivity } from "./lib/session-activity";
export * from "./lib/session-app-dock";
export * from "./lib/session-grouping";
export * from "./lib/session-machines";
export {
  applyManualReorder,
  initialSessionSortMode,
  loadSessionOrder,
  moveInSequence,
  orderSessionRows,
  orderWithinPinPartitions,
  readStringArray,
  removeFromSessionOrder,
  saveSessionOrder,
  storeSessionSortMode,
  writeStringArray,
} from "./lib/session-order";
export type { SessionOrderStorage, SessionSortMode } from "./lib/session-order";
export { closeSessionResources, listSessionResourceCounts } from "./lib/session-resource-counts";
export type {
  RowAction,
  SessionRowEntry,
  SessionRowMark,
  SessionRowMarkKind,
  WorkspaceEntryHost,
  WorkspaceGroupEntry,
  WorkspaceTarget,
} from "./lib/session-row-contributions";
export { forgetSession, noteSessionSeen, useSessionSeen } from "./lib/session-seen";
export { backgroundSourceMark, programSource } from "./lib/session-source-mark";
export {
  isSessionWorkbenchKind,
  parseSessionWorkbenchPage,
  sessionWorkbenchAppKey,
  sessionWorkbenchEntries,
  sessionWorkbenchKindAt,
  sessionWorkbenchPage,
} from "./lib/session-workbenches";
export type { SessionWorkbenchKind } from "./lib/session-workbenches";
export { currentPlatform } from "./lib/shortcuts/platform";
export * from "./lib/shortcuts/use-keymap";
export type { Chord, CommandId, Keymap } from "./lib/shortcuts/types";
export { currentModeIndex, sectionsIn } from "./lib/sidebar-modes";
export { stripAnsi } from "./lib/strip-ansi";
export * from "./lib/terminal-machines";
export { fitTextarea } from "./lib/textarea-fit";
export { toolDisplayName } from "./lib/tool-alias";
export { versionBadgeFor } from "./lib/update-flow";
export * from "./lib/upload-limits";
export { useCoarsePointer } from "./lib/use-coarse-pointer";
export { useFreshRead } from "./lib/use-fresh-read";
export { openAppInfo, useUpdateFlow } from "./lib/use-update-flow";
export { useVersionInfo } from "./lib/use-version-info";
export * from "./lib/workspace-machines";
export * from "./lib/workspace-tree";
export { useSessions } from "./state/sessions";
export { useSafeMode } from "./rescue/safe-mode";
export { DRAFT_SESSION_ID } from "@prismshadow/penguin-server/api";
export { modelCalledKeyless, providerInfo } from "@prismshadow/penguin-server/model-catalog";

export * from "@prismshadow/penguin-library-agent/web";
export * from "@prismshadow/penguin-library-model/web";
export * from "@prismshadow/penguin-library-project/web";
export * from "@prismshadow/penguin-library-trace/web";

// Additional leaf bindings consumed by library/{machine,sandbox,terminal,workspace}:
export { DraftPanelEmpty } from "./lib/dock-panel-empty";
export { useChatSession } from "./lib/chat-session";
export { filesApi, filesScopeKey, type FilesScope } from "./api/workspace-files";
export { cardBodyClick } from "./lib/card-open";
export {
  dismissNotice,
  envOnlyNoticeId,
  skippedNoticeId,
  useNoticeDismissed,
} from "./lib/notice-dismissals";
export { useDocumentTitle } from "./lib/use-document-title";
export { useReaderFind } from "./lib/reader-find";
export { fetchTextPreview } from "./lib/text-preview";
export { isShortcut } from "./lib/shortcuts/match";
export { keymap } from "./lib/shortcuts/store";
export { joinWorkspacePath } from "./lib/file-path";
export { dropRegionAction, isFileDrag, type DragSignal } from "./lib/file-drop";
export { STAT_ICONS } from "./lib/stat-icons";
export { isElectronRenderer } from "./lib/desktop-renderer";
export { replyLinkBehavior } from "./lib/reply-link";
export { adminGetSettings, adminPutSettings, getSession, getWorkbenches } from "./api/endpoints";
export { locatedAppKey, appWindowPath } from "./lib/app-center-path";
export { localizedText } from "./lib/skill-use";
export {
  launchApp,
  useRestoreApp,
  useRunningAppRecords,
  type RunningShortcut,
} from "./lib/running-apps";
export { shortcutOfWorkbench } from "./lib/workbench-shortcut";
export { runningWorkbenches, WORKBENCH_UPDATED_EVENT } from "./lib/workbench-tabs";
export { ErrorBoundary } from "./rescue/error-boundary";
export { RescuePanel } from "./rescue/rescue-panel";
export { NAV_ICONS } from "./lib/nav-icons";
export { useVisualViewportHeight } from "./lib/use-visual-viewport-height";
export { terminalClipboardAction } from "./lib/shortcuts/terminal-clipboard";
export { terminalKeyAction } from "./lib/shortcuts/terminal-keys";
export { HttpStatusError, fetchJson, probeJson } from "./lib/terminal-http";
export { SETTINGS_SCOPE } from "./lib/unsaved/scopes";

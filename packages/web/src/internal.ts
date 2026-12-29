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
export * from "./lib/account-sync/cache";
export { A2uiActionsProvider, type A2uiActions } from "./reply-cards/actions";
export {
  LAUNCHER_HIDDEN_KEY,
  PLUGINS_LAYOUT_KEY,
  STEER_MODE_KEY,
  UPLOAD_ORIGINAL_KEY,
} from "./lib/account-sync/prefs";
export { AppCrashBoundary } from "./lib/app-crash-boundary";
export { onCommand } from "./lib/shortcuts/dispatcher";
export * from "./lib/shortcuts/chord";
export * from "./api/client";
export * from "./api/endpoints";
export * from "./api/tool-types";
export * from "./api/sse";
export { useMachines } from "./state/machines";
export { useReadAgainOnReturn } from "./state/machines-return";
export * from "./components/ui/avatar-picker";
export * from "./components/ui/plugin-icon";
export * from "./components/ui/machine-tile";
export * from "./components/ui/plugin-icon";
export * from "./components/ui/stat-hint";
export * from "./lib/agent-avatar";
export * from "./lib/agent-deletion-progress";
export * from "./lib/agent-employment";
export * from "./lib/agent-location";
export * from "./lib/agent-plugin-install";
export * from "./lib/api-error";
export * from "./lib/app-center-path";
export * from "./lib/archive-download";
export { downloadsStore, startDownload } from "./lib/downloads";
export { useKeepCornerClear } from "./lib/corner-clearance";
export type { DownloadRequest } from "./lib/downloads";
export * from "./lib/builtin-agents";
export * from "./lib/card-open";
export * from "./lib/chat-session";
export * from "./lib/context";
export { copyAndSay } from "./lib/copy-and-say";
export * from "./lib/default-models-request";
export * from "./lib/model-settings-request";
export * from "./lib/desktop-renderer";
export * from "./lib/dock-panel-empty";
export * from "./lib/failure";
export * from "./lib/frame-unsaved";
export { inKitShell } from "./kit-beside/shell";
export * from "./lib/report";
export { redactSecrets } from "./lib/report/redact";
export * from "./lib/format";
export * from "./lib/history/history-read";
export * from "./lib/instant-setting";
export * from "./lib/local-first";
export * from "./lib/machine-agent-lists";
export * from "./lib/machine-link";
export * from "./lib/model-grouping";
export * from "./lib/model-group-order";
export * from "./lib/model-onboarding";
export * from "./lib/model-recents";
export * from "./lib/model-tags";
export * from "./lib/arrived";
export { mayPass, useAskAgain } from "./lib/ask-again";
export * from "./components/ui/read-failed";
export * from "./lib/nav-icons";
export * from "./lib/plugin-modules";
export * from "./lib/project-change-events";
export * from "./lib/project-scope";
export * from "./lib/project-settings-location";
export * from "./lib/project-create-location";
export { NoProjectState } from "./components/ui/no-project-state";
export { ListFailedLine, ListFailedState } from "./components/ui/list-failed";
export * from "./lib/protocol-client-types";
export * from "./lib/read-store";
export * from "./lib/pinyin";
export * from "./lib/running-apps";
export * from "./lib/defer-after-paint";
export { documentGrammar, renderDocumentFence } from "./lib/document-grammar";
export { LiveSize, useLiveSize } from "./lib/live-size";
export { useCodeLayout } from "./lib/highlight/use-code-layout";
export { caretAfterReplace, lineStartOffset } from "./lib/reading/caret";
export { readCodePlace, restoreCodePlace, type CodePlace } from "./lib/reading/code-place";
export { leaveFarTextOut } from "./lib/reading/far-blocks";
export { bodyWithoutFrontmatter } from "./lib/reading/frontmatter";
export { useMarkdownReader, type MarkdownReaderState } from "./lib/reading/markdown-reader";
export { keepReadingPlace, type KeptPlace, type ReadingPlace } from "./lib/reading/reading-place";
export * from "./lib/passing-failure";
export { usePrefersReducedMotion } from "./lib/use-reduced-motion";
export * from "./lib/reader-jump";
export * from "./lib/stood";
export * from "./lib/approval-request";
export * from "./lib/schedule-when";
export * from "./lib/semantic-id";
export { WhenField, type WhenFieldProps } from "./components/ui/when-field";
export * from "./lib/sidebar-contributions";
export * from "./lib/skill-use";
export * from "./lib/stat-icons";
export * from "./lib/status-tone";
export * from "./lib/strings";
export * from "./lib/system-app-notes";
export * from "./lib/nav-note";
export { LucideByName } from "./lib/lucide-mark";
export { markHueOf } from "./lib/app-mark-hue";
export { useImagesSettled } from "./lib/use-images-settled";
export { useEscapeLeaves } from "./lib/escape-leaves";
export * from "./lib/system-apps";
export * from "./lib/todo-dismissals";
export * from "./lib/offer-undo";
export * from "./lib/toast-api-error";
export * from "./lib/server-reach";
export * from "./lib/deletion-leftovers";
export * from "./lib/tone";
export * from "./lib/use-document-title";
export * from "./lib/use-opened-in-project";
export * from "./lib/use-project-todos";
export * from "./lib/use-update-badges";
export * from "./lib/workbench-shortcut";
export * from "./lib/workbench-tabs";
export { hasEscLayers } from "./kit-beside/escape";
export { useEscLayer } from "@prismshadow/penguin-ui";
export * from "./lib/brand-logo";
export { ControlIcon, DestinationIcon, pageApp } from "./web-app/sidebar/nav-icon";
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
export * from "./components/ui/chord-kbd";
export * from "./components/ui/exact-text";
export * from "./components/ui/group-list";
export * from "./components/ui/work-mark";
export * from "./lib/keep-equal";
export * from "./components/ui/session-row-menu";
export * from "./components/ui/thing-menu";
export {
  noteSessionPressed,
  settleOverlays,
  useAskingPage,
  useCloseOutsidePages,
} from "./lib/page-overlays";
export { onSelection, restoreSelection } from "./components/ui/text-selection";
export * from "./components/waiting-chats";
export * from "./components/ui/truncated";
export { MENU_KEY, menuGroups, type MenuGroup } from "./lib/menu-keys";
export { a2uiDrafts } from "./lib/a2ui-drafts";
export * from "./lib/account-menu";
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
export type { WaitingFollowUp } from "./lib/amsp/pending-follow-ups";
export {
  FIRST_PAINT_BYTES,
  FIRST_READ,
  TAIL_UNITS,
  createStreamController,
  windowOfItem,
} from "./lib/amsp/stream-controller";
export type {
  HistoryTransfer,
  NamedFilesReading,
  OlderHistoryState,
  PendingApproval,
  StreamController,
  UnreadHistory,
} from "./lib/amsp/stream-controller";
export {
  approvalKey,
  agentIdFromStatePath,
  buildDedupIndex,
  createStreamModel,
  discardFragmentFor,
  elidedRecordsOf,
  finalizeHistory,
  findToolCard,
  hasPendingWithinOrigin,
  isDuplicate,
  localWorkTime,
  pushMessage,
  pushMessages,
  seedHistoryWindow,
  sessionRunning,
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
  SubagentItem,
  ThinkingItem,
  TaskStatsItem,
  ToolCallItem,
} from "./lib/amsp/stream-model";
export {
  bucketCostUsd,
  createTaskStatsTracker,
  formatTaskStats,
  liveSessionElapsedMs,
  mergedIntervalMs,
  sessionElapsedBreakdown,
} from "./lib/amsp/task-stats";
export type { BucketPricing, TaskStats, TaskStatsTracker } from "./lib/amsp/task-stats";
export {
  attachedFileUrl,
  attachmentFileName,
  imageRecordSrc,
  splitAttachments,
} from "./lib/attachments";
export * from "./lib/brand-logo";
export * from "./lib/brand-logo-image";
export * from "./lib/category-colors";
export * from "./lib/clipboard";
export { useCompany as useCompanyContext } from "./lib/company-context";
export { confirmClose, endWhenAllowed, setCloseGuard } from "./lib/dock-close-guard";
export {
  dockPanelDefinition,
  dockPanels,
  dockPanelsVersion,
  panelIcon,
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
  adoptDraftUploads,
  draftUploadsWait,
  forgetSessionUploads,
  hasDraftUploads,
  onSessionForgotten,
  parkDraftUploads,
  passOnDraftUploads,
  sessionUploads,
  takeUpDraftUploads,
} from "./lib/draft-uploads";
export type { DraftUploads } from "./lib/draft-uploads";
export {
  AttachmentTray,
  filesSettled,
  forgetKeptFiles,
  forgetSentFiles,
  forgetSessionFiles,
  keepFiles,
  leftFilesDraft,
  sessionFilesDraft,
} from "./lib/attachment-tray";
export type {
  ImageQuality,
  IntakeContext,
  IntakeRefusal,
  TrayFile,
  TrayImage,
  TraySnapshot,
} from "./lib/attachment-tray";
export {
  dropRegionAction,
  isFileDrag,
  isImageFile,
  isPhotoFile,
  splitDroppedFiles,
} from "./lib/file-drop";
export type { DragSignal, DropRegionAction } from "./lib/file-drop";
export { readPaste } from "./lib/paste-files";
export { TEXT_ONLY_BOX, refusePastedFiles } from "./lib/text-only-box";
export * from "./lib/file-path";
export { FindSlot } from "./components/find/find-slot";
export { FIND_LOAD_OLDER_EVENT, FIND_MORE_ATTR } from "./lib/find-dom";
export { FindRevealContext, useRegionRevealed } from "./lib/find-expand";
export { useAssistiveTechnology } from "./lib/window-bridge";
export { elidedArgumentsPreview, elidedPreview } from "./lib/history/elided-preview";
export { transferAmount } from "./lib/history/transfer-amount";
export { isLongPaste, longPasteFileName } from "./lib/long-paste";
export * from "./lib/machine-cache";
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
  collapsedGroupsKey,
  loadGroupSet,
  pinnedGroupsKey,
  saveGroupSet,
  withChange,
} from "./lib/main-sidebar-persistence";
export { createDeps } from "./lib/module-deps";
export {
  contributionShown,
  gatedComponent,
  subscribeModuleGates,
  useContributionShown,
  useModuleGates,
} from "./lib/module-gate";
export * from "./lib/page-agent";
export { pageDropArea, takePages } from "./lib/page-drop";
export { pageSessionId } from "./lib/page-layout";
export {
  PageArrival,
  PageIdentity,
  PaneFocus,
  usePageArrival,
  usePaneFocus,
} from "./lib/page-focus";
export {
  addressIsAhead,
  goAhead,
  isSessionLeft,
  useIsPageLeft,
  usePageSession,
} from "./lib/page-asked";
export type { OpenPage } from "./lib/page-layout";
export { onceLeft } from "./lib/swap-fade";
export * from "./lib/canvas-view";
export * from "./lib/page-slot";
export * from "./lib/page-workspace-context";
export * from "./lib/page-reload";
export {
  BUILTIN_PRESETS,
  UNCONFINED,
  approvalModePick,
  draftSandboxAfter,
  firstUnavailableBackend,
  fsModeBlock,
  matchPreset,
  menuPresets,
  menuRowLevel,
  networkBlock,
  permissionLevel,
  permissionMenu,
  presetBlock,
  presetEffects,
  presetPick,
  presetsOf,
  readOnlyApprovalGuidance,
  sandboxSwitchOff,
  shownPermission,
  withPick,
} from "./lib/permission-level";
export type {
  PermissionLevel,
  PermissionMenuRow,
  PermissionPick,
  LevelBlock,
  PresetBlock,
  ReadOnlyApprovalGuidance,
} from "./lib/permission-level";
export * from "./lib/plugin-config-event";
export { randomHex } from "./lib/random-id";
export * from "./lib/reply-link";
export * from "./lib/app-route";
export { inEditable, writeSelectionCopy } from "./lib/selection-copy";
export {
  excerptLabel,
  excerptReference,
  linkAnchor,
  menuLinkHref,
  selectionEndAnchor,
  streamMenuContent,
  isLongPressPointer,
} from "./lib/selection-menu";
export * from "./lib/server-context";
export * from "./lib/session-activity";
export * from "./lib/lasting-mark";
export * from "./lib/lasting-wait";
export * from "./lib/session-app-dock";
export * from "./lib/session-grouping";
export { useSidebarFolded } from "./web-app/sidebar/fold-row";
export { KUBAI_STROKE, kubaiSize } from "./lib/kubai-size";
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
export * from "./lib/session-row-contributions";
export { forgetSession, noteSessionSeen, useSessionSeen, watchSession } from "./lib/session-seen";
export * from "./lib/session-source-mark";
export * from "./lib/session-workbenches";
export * from "./lib/app-marks";
export {
  focusFirstInvalid,
  inOpenDialog,
  kitLayerOpen,
  kitMenuOpen,
  menusClosed,
} from "./lib/kit-layers";
export * from "./lib/shortcuts/plain-key";
export * from "./lib/shortcuts/platform";
export * from "./lib/shortcuts/use-keymap";
export * from "./lib/shortcuts/types";
export { currentModeIndex, sectionsIn } from "./lib/sidebar-modes";
export { stripAnsi } from "./lib/strip-ansi";
export * from "./lib/terminal-machines";
export * from "./lib/textarea-fit";
export { toolDisplayName } from "./lib/tool-alias";
export * from "./lib/upload-limits";
export { COARSE_POINTER_QUERY, useCoarsePointer } from "./lib/use-coarse-pointer";
export { openAppInfo, useUpdateFlow } from "./lib/use-update-flow";
export { AppInfoPanel } from "./components/account/app-info-dialog";
export { useVersionInfo } from "./lib/use-version-info";
export * from "./lib/workspace-machines";
export * from "./lib/workspace-tree";
export * from "./state/sessions";
export { createSessionsStore } from "./state/sessions-store";
export { saysTheSame } from "./lib/keep-rows";
export { asItWasLast, isAtWork, stillRows, type LaidOutSession } from "./lib/still-rows";
export * from "./rescue/safe-mode";
export { DRAFT_SESSION_ID } from "@prismshadow/penguin-server/api";
export { modelCalledKeyless, providerInfo } from "@prismshadow/penguin-server/model-catalog";

// Additional leaf bindings consumed by library/organization and library/workbench:
export { TICKET_SLUG_PATTERN, ticketCreatedDate } from "@prismshadow/penguin-server/ticket-id";
export * from "./lib/app-audio";
export * from "./lib/app-window-address";
export * from "./lib/bulk-update";
export * from "./lib/catalog-storage";
export * from "./lib/company-context";
export * from "./lib/company-nav";
export * from "./lib/default-agent";
export * from "./lib/frame-address";
export * from "./lib/frame-audio";
export * from "./lib/frame-context";
export * from "./lib/frame-location";
export * from "./lib/frame-messages";
export * from "./lib/frame-print";
export * from "./lib/host-history";
export * from "./lib/machine-catalogs";
export * from "./lib/page-frame";
export * from "./lib/page-workspace";
export * from "./lib/palette-actions";
export * from "./lib/palette/palette-store";
export * from "./lib/palette/palette-types";
export { matchItems } from "./lib/palette/palette-match";
export * from "./lib/web-app-pages";
export * from "./lib/work-mode";
export * from "./lib/workbench-actions";
export * from "./lib/workbench-load-failure";
export * from "./lib/workbench-theme";
export * from "./state/user-events";

// Additional leaf bindings consumed by library/{messaging,observability,plugin,setting}:
export * from "./components/account/change-password-dialog";
export * from "./lib/account-sync/theme-packs";
export * from "./lib/amsp/user-events";
export * from "./lib/file-path";
export * from "./lib/module-gate";
export * from "./lib/notification-pref";
export {
  notificationSettingsOpener,
  shellShowsNotices,
  tryShellNotice,
} from "./lib/completion-notice";
export * from "./lib/send-shortcut-pref";
export * from "./lib/sending-prefs";
export * from "./lib/reader-find";
export * from "./lib/settings-request";
export * from "./lib/settings-categories";
export * from "./lib/settings-map";
export * from "./lib/route-sidebar";
export * from "./lib/shortcuts/format";
export { COMMAND_ICONS } from "./lib/shortcuts/command-icons";
export * from "./lib/shortcuts/registry";
export * from "./lib/shortcuts/reserved";
export * from "./lib/shortcuts/store";
export * from "./lib/usage-controls";
export * from "./state/background";
export * from "./state/sidebar-clarity";
export * from "./state/theme-entries";
export * from "./lib/own-theme";
export { anchorSave } from "./lib/downloads/download-sinks";
export { readBaseLook, readablePaint } from "./lib/own-theme-paint";
export * from "./state/theme-prefs";
// Additional leaf bindings consumed by library/{machine,sandbox,terminal,workspace}:
export * from "./api/workspace-files";
export * from "./lib/notice-dismissals";
export * from "./lib/text-preview";
export * from "./lib/shortcuts/match";
export { adminGetSettings, adminPutSettings, getSession, getWorkbenches } from "./api/endpoints";
export * from "./rescue/error-boundary";
export * from "./rescue/rescue-panel";
export * from "./lib/use-visual-viewport-height";
export * from "./lib/shortcuts/terminal-clipboard";
export * from "./lib/shortcuts/terminal-keys";
export * from "./lib/terminal-http";
export * from "./lib/terminal-failure";
export { SETTINGS_SCOPE } from "@prismshadow/penguin-library-setting/web/lib/unsaved/scopes";

// Leaf bindings for the plugin web half's shared lib layer (moved in S20-S22; the entities
// live in the plugin package, the hosts and pages read them here):
export * from "@prismshadow/penguin-library-plugin/web/install-progress";
export * from "@prismshadow/penguin-library-plugin/web/lib/plugin-source-assist";

export * from "@prismshadow/penguin-library-agent/web";
export * from "@prismshadow/penguin-library-model/web";
export * from "@prismshadow/penguin-library-project/web";
export * from "@prismshadow/penguin-library-trace/web";

// Leaf bindings consumed by the moved schedules/skills/ai-create/admin web halves:
export * from "./lib/install-scope";
export { ReportEnvironmentSync } from "./lib/report-environment";
export {
  ReportIssueAction,
  UNKNOWN_ENVIRONMENT,
  useCodeHighlighter,
  buildReport,
  languageForFileName,
  toldReport,
  type CodeHighlighter,
  closeReport,
  openReport,
  reportStore,
  type Failure,
  type ReportMask,
  type ToldFailure,
} from "@prismshadow/penguin-ui";
export * from "./lib/strings-en";
export * from "./lib/unsaved/unsaved-prompt";

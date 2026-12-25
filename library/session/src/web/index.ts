/**
 * The sessions domain's web half (`./web`), which the Web App compiles in at build time: the
 * chat page and its drafts, the session list (the sidebar's controller and rows), and the dock
 * — with the module classes the composition root lists. The app's own surfaces reach this half
 * only through the names exported here; the half consumes the app through the app's internals
 * face (`@prismshadow/penguin-web/internal`).
 */
export { ChatModule } from "./chat/module";

export { SessionListModule } from "./session-list/module";

export { DockModule } from "./dock/module";

export { SchedulesModule } from "./schedules/module";

// The scheduled tasks' public face: the store the session list's alarm-clock marks and the
// dock's panel read, the panel and its dialog, and the row actions the module binds.
export {
  ScheduleCreate,
  ScheduleFormModal,
  SchedulePanel,
  ScheduleRow,
  ScheduleSuggestions,
  noteScheduleEvent,
  pendingScheduleSessions,
  scheduleExamples,
  taskTitle,
  toggleBody,
  useProjectSchedules,
  useSchedulesAcross,
} from "./schedules";

// The chat page's public face: the drafts interface the sidebar and the session list `@Use`,
// the draft cache a channel composer or a plugin surface shares, and the keys the app's own
// preference storage reads.
export {
  APPROVAL_MODES,
  AgentTopologyView,
  ChatDrafts,
  DRAFT_SESSION_ID,
  HistoryFileLoading,
  MachineCover,
  MessageItems,
  STEER_MODE_KEY,
  afterEdit,
  clearDraft,
  clearDraftChatDefaults,
  clearDraftModelRef,
  createStreamFollow,
  dispatchChatDefaultsChanged,
  draftKey,
  layoutTopology,
  loadDraft,
  machineAway,
  onPageLeave,
  parkActiveDraft,
  prepareNewChatDraft,
  saveDraft,
  storedDraft,
  stickToBottom,
  useMachineReach,
  useNewChat,
  useProjectApps,
} from "./chat";
export type {
  ChatDefaultsChangedDetail,
  DraftCache,
  DraftStorage,
  MachineCoverReading,
  MachineReach,
  StreamRenderContext,
  TopologyNode,
} from "./chat";

// The session list's public face: the sidebar controller the frame binds and the rows and
// dialogs it renders.
export {
  MainSidebarFragments,
  renderMainSessionDialogs,
  conversationMenu,
  loadPinnedSessions,
  renderMainSessionList,
  useConversationActs,
  useMainSidebarController,
  usePinnedSessions,
  useSidebarApps,
} from "./session-list";
export type { ConversationActOptions, ConversationActs, MainSidebarState } from "./session-list";

// The dock's public face: the panel registry the other modules' panels register through, the
// state the app's own surfaces subscribe to, and the terminal the dock hosts.
export {
  LAUNCHER_HIDDEN_KEY,
  TERMINAL_PANEL,
  closeDockPage,
  clearDockPages,
  createShell,
  currentDockScope,
  detachDockPage,
  dockActiveKey,
  dockVersion,
  emptyTerminal,
  giveSidebarRoom,
  instantVersion,
  isDockVisible,
  isNarrow,
  isTabShown,
  keepDockBack,
  keptDockPage,
  launcherHiddenVersion,
  noteShells,
  offerPanel,
  openPanel,
  ownTerminals,
  panelLabel,
  readLauncherHidden,
  revealDockPage,
  rightDockCrowdsChat,
  rootFontPx,
  selectTerminal,
  setCloseGuard,
  showDockPage,
  shownTerminalId,
  sidebarPutAway,
  subscribeDock,
  subscribeLauncherHidden,
  subscribeTerminalPanelOffered,
  tabHome,
  tabKey,
  terminalMachineOf,
  terminalPanelOffered,
  useDockCovered,
  useDockOwner,
  useDockSessionId,
  useHeld,
  writeLauncherHidden,
} from "./dock";
export type { DockPanelBodyProps, PanelId } from "./dock";
export { QUIET_MS } from "./quiet-time";

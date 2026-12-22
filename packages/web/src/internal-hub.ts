/**
 * The web app's feature modules' names the domain packages' web halves consume, one surface beside
 * the leaf hub (`@prismshadow/penguin-web/internal`): these forwards come from the app's feature
 * modules, whose pages import the moved halves' faces, so this file's graph reaches into the moved
 * code and its names are for reading after loading (a render, a call), never while a module body
 * runs — the leaf names a moved module's body needs come from the leaf hub.
 *
 * Deliberately a re-export hub and nothing more: no logic, no defaults.
 */

export * from "./features/semantic-id";

export {
  ConversationCitedFiles,
  PathCapsulesProvider,
  openTempSession,
  parseOrgKey,
  switchDeskModel,
  useCompany,
} from "@prismshadow/penguin-library-organization/web";

// Domain halves that already moved out of features/ into library/*/src/web:
export * from "@prismshadow/penguin-library-session/web";
export * from "@prismshadow/penguin-library-session/web/chat/history-loading";
export * from "@prismshadow/penguin-library-agent/web/skills";
export * from "@prismshadow/penguin-library-agent/web/ai-create";
export * from "@prismshadow/penguin-library-auth/web";
export {
  AgentSelect,
  CreateAgentDialog,
  defaultPicks,
  pluginPickItems,
} from "@prismshadow/penguin-library-agent/web";
export type { CreateAgentDraft, PluginPickItem } from "@prismshadow/penguin-library-agent/web";
export {
  dropsEmployeeGroup,
  employeesLast,
  employmentsOf,
  isEmployee,
} from "./lib/agent-employment";
export {
  ModelCatalogSelect,
  ModelPickerModal,
  SELECTABLE_THINKING_LEVELS,
  ThinkingLevelSelect,
  appliedLevel,
  compactionTally,
  effectiveThinkingLevel,
  heldThinkingSwitch,
  isOnOffLadder,
  modelDefaultLevel,
  modelLabel,
  needsThinkingSwitchConfirm,
  offersThinkingChoice,
  pickerLevelLabel,
  pickerLevels,
  sessionThinkingLevel,
  thinkingLevelLabel,
  thinkingLevelName,
  thinkingOnOffNames,
  trailingCompaction,
} from "@prismshadow/penguin-library-model/web";
export {
  defaultChatModel,
  hasConfiguredKey,
  sameModelRef,
  turnPricing,
} from "./lib/model-grouping";
export type {
  StagedThinkingSwitch,
  ThinkingRow,
  ThinkingSwitchItem,
} from "@prismshadow/penguin-library-model/web";
export { groupShape } from "@prismshadow/penguin-library-model/web/models/connection";

// Moved in S16-S19 (machine, terminal, workspace):
export * from "@prismshadow/penguin-library-workspace/web";
export {
  MachinePicker,
  jobFor,
  readMachine,
  retryReading,
  retryStatus,
} from "@prismshadow/penguin-library-machine/web";
export type { MachineChoice, RetryReading } from "@prismshadow/penguin-library-machine/web";
export { HttpStatusError, fetchJson } from "./lib/terminal-http";
export {
  liveTerminals,
  noteTerminalCreated,
  noteTerminalReowned,
  refreshTerminals,
  subscribeTerminals,
  terminalApiSupported,
  terminalsOf,
  watchTerminals,
} from "@prismshadow/penguin-library-terminal/web/terminal-list";
export type { TerminalInfo } from "@prismshadow/penguin-library-terminal/web/terminal-view";
// Moved in S20-S22 (messaging, observability, plugin, setting):
export * from "@prismshadow/penguin-library-plugin/web";
export { MessagingBindingModal } from "@prismshadow/penguin-library-messaging/web";
export { SettingsDialog } from "@prismshadow/penguin-library-setting/web";
export { systemShortcutsOf } from "./lib/system-apps";
export {
  useWorkbenchActions,
  useWorkbenchPaletteActions,
  type LoadFailedActions,
} from "./lib/workbench-actions";
export { workbenchLoadFailure } from "./lib/workbench-load-failure";
export type { FailedWorkbench, WorkbenchLoadError } from "./lib/workbench-load-failure";

/**
 * The web app's feature modules' names the domain packages' web halves consume, one surface beside
 * the leaf hub (`@prismshadow/penguin-web/internal`): these forwards come from the app's feature
 * modules, whose pages import the moved halves' faces, so this file's graph reaches into the moved
 * code and its names are for reading after loading (a render, a call), never while a module body
 * runs — the leaf names a moved module's body needs come from the leaf hub.
 *
 * Deliberately a re-export hub and nothing more: no logic, no defaults.
 */

export * from "./features/admin";
export * from "./features/ai-create";
export * from "./features/schedules";
export * from "./features/semantic-id";
export * from "./features/skills";
export * from "./features/todos";
export * from "./features/workbenches";
export * from "./features/workspace";

export { TileIcon, systemShortcutsOf } from "./features/app-center/index";
export {
  PathCapsulesProvider,
  parseOrgKey,
  switchDeskModel,
  useCompany,
} from "./features/company/index";
export { MachinePicker, jobFor } from "./features/machines";
export type { MachineChoice } from "./features/machines";
export { retryStatus } from "./features/machines/index";
export { readMachine, retryReading } from "./features/machines/machines-view";
export type { RetryReading } from "./features/machines/machines-view";
export {
  HttpStatusError,
  fetchJson,
  liveTerminals,
  noteTerminalCreated,
  noteTerminalReowned,
  refreshTerminals,
  subscribeTerminals,
  terminalApiSupported,
  terminalsOf,
  watchTerminals,
} from "./features/terminal/index";
export type { TerminalInfo } from "./features/terminal/index";

// Domain halves that already moved out of features/ into library/*/src/web:
export * from "@prismshadow/penguin-library-session/web";
export * from "@prismshadow/penguin-library-session/web/chat/history-loading";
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
  compactionTally,
  effectiveThinkingLevel,
  heldThinkingSwitch,
  modelLabel,
  needsThinkingSwitchConfirm,
  sessionThinkingLevel,
  thinkingLevelLabel,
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
  ThinkingSwitchItem,
} from "@prismshadow/penguin-library-model/web";
export { groupShape } from "@prismshadow/penguin-library-model/web/models/connection";

// Moved in S20-S22 (messaging, observability, plugin, setting):
export * from "@prismshadow/penguin-library-plugin/web";
export { MessagingBindingModal } from "@prismshadow/penguin-library-messaging/web";
export { SettingsDialog } from "@prismshadow/penguin-library-setting/web";

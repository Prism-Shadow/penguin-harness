/**
 * The model picker's public face: the catalog select and its dialog, a model's display label, and
 * the thinking-level vocabulary every picker and the chat page's switch guard share.
 */
export { ModelCatalogSelect, ModelWords, modelLabel } from "./model-select";
export { ModelPickerModal } from "./model-picker-modal";
export {
  SELECTABLE_THINKING_LEVELS,
  appliedLevel,
  compactionTally,
  effectiveThinkingLevel,
  heldThinkingSwitch,
  isOnOffLadder,
  modelDefaultLevel,
  needsThinkingSwitchConfirm,
  offersThinkingChoice,
  pickerLevelLabel,
  pickerLevels,
  sessionThinkingLevel,
  thinkingLevelLabel,
  trailingCompaction,
} from "./thinking-level";
export type { StagedThinkingSwitch, ThinkingRow, ThinkingSwitchItem } from "./thinking-level";

export {
  ThinkingLevelChoices,
  ThinkingLevelSelect,
  thinkingLevelName,
  thinkingLevelSuffix,
  thinkingOnOffNames,
} from "./thinking-level-select";

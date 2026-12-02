/**
 * LLM interface module entry point.
 *
 * Exports `GenerativeModel` (the LLMInterface implementation), along with internal
 * pure conversion functions for unit testing (message merging, event translation,
 * token accounting, UniConfig construction, retry determination).
 */
export {
  GenerativeModel,
  EventTranslator,
  groupHistoryToUniMessages,
  mergeRecordsToUniMessage,
  translateEvents,
  usageToTokenCounts,
  isUnusableResponseError,
  isFatalProviderRejection,
  providerRejectionCode,
  isRateLimitError,
  isAuthenticationError,
  isFastModeUnsupportedError,
  FAST_MODE_UNSUPPORTED_GUIDANCE,
  mapThinkingLevel,
  toolDefinitionsToSchemas,
  buildUniConfig,
} from "./generative-model.js";
export { APP_URL, attributionHeaders } from "./app-attribution.js";
export { listEndpointModels } from "./list-models.js";
export { ModelCredentialError } from "./model-client.js";
export {
  ModelIdleTimeoutError,
  PROJECT_MODEL_IDLE_TIMEOUT_MS,
  projectModelClient,
  streamProjectModel,
} from "./project-model-request.js";
export type {
  ProjectModelClientOptions,
  ProjectModelRequest,
  ProjectModelRequestEnd,
  ProjectModelRequestOptions,
} from "./project-model-request.js";
export type { ListEndpointModelsOptions } from "./list-models.js";
export { ToolCallIdAllocator, stripToolCallIdSuffix } from "./tool-call-ids.js";
export {
  DEFAULT_CONTEXT_WINDOW,
  DEFAULT_MAX_CONTEXT_LENGTH,
  OUTPUT_SAFETY_MARGIN,
  MIN_OUTPUT_TOKENS,
  COMPACTION_RESERVE_MIN,
  COMPACTION_RESERVE_MAX,
  compactionReserve,
  resolveContextWindow,
  approximateTokens,
  approximateMessagesTokens,
  effectiveMaxOutputTokens,
  effectiveMaxContextLength,
} from "./context-limits.js";
export {
  OMITTED_REASONING_PLACEHOLDER,
  OMITTED_TOOL_IMAGE_NOTE,
  buildConnectionKey,
  isNativeTurnOrigin,
  projectWireMessages,
} from "./wire-projection.js";
export type {
  TurnOriginIdentity,
  WireProjectionInput,
  WireProjectionResult,
  WireTargetCapabilities,
} from "./wire-projection.js";
export {
  MODEL_SWITCH_MODES,
  computeTargetSwitchBudget,
  estimateTargetSwitchTokens,
  isModelSwitchMode,
  resolveSwitchModeDecision,
  usableTargetContextCeiling,
} from "./switch-budget.js";
export type { ModelSwitchMode, SwitchModeDecision } from "./switch-budget.js";

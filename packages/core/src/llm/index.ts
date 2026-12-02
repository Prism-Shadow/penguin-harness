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
  LEGACY_THREE_BUCKET_MAX_CONTEXT_LENGTH,
  MIN_USABLE_CONTEXT_WINDOW,
  OUTPUT_SAFETY_MARGIN,
  MIN_OUTPUT_TOKENS,
  COMPACTION_RESERVE_MIN,
  COMPACTION_RESERVE_MAX,
  compactionReserve,
  compactionPricingKey,
  resolveContextWindow,
  approximateTokens,
  approximateMessagesTokens,
  effectiveMaxOutputTokens,
  resolveCompactionThreshold,
  effectiveMaxContextLength,
} from "./context-limits.js";
export type {
  CompactionPricingLike,
  CompactionPricingTierLike,
  CompactionThresholdMode,
  ResolvedCompactionThreshold,
} from "./context-limits.js";

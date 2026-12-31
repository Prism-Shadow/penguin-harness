/**
 * Penguin Go's key-authorization flow vocabulary: the platform's client id and the
 * normalized catalog shapes it publishes, and the wire shapes both key-authorization
 * flows (Penguin Go's and ModelScope's) answer with — deliberately the same, so the App
 * drives both with one dialog. The endpoints stay separate regardless; only the shapes
 * are shared.
 */
export const PLATFORM_CLIENT_ID = "penguin-harness";

// ---------------------------------------------------------------------------
// The platform's model catalog (the normalized shapes Penguin persists)
// ---------------------------------------------------------------------------

/** One platform model, normalized into the fields Penguin persists for a newly discovered row. */
export type {
  PlatformCatalogPricing,
  PlatformCatalogModel,
  PlatformModelCatalog,
  PlatformModelApplyResult,
} from "./model.js";

// ---------------------------------------------------------------------------
// The flow wire shapes (canonical declarations live in ./types.ts)
// ---------------------------------------------------------------------------

export type {
  ModelScopeAuthFlowErrorCode,
  ModelScopeAuthFlowStatusResponse,
  ModelScopeAuthStartResponse,
  PlatformAuthFlowErrorCode,
  PlatformAuthFlowStatusResponse,
  PlatformAuthStartResponse,
} from "./types.js";

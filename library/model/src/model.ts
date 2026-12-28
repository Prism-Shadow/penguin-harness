/**
 * The models domain vocabulary: the DTOs the models routes return and take (the Web App's
 * models page is their consumer), the platform catalog's shapes, the OAuth flow's words, and
 * the pricing/balance types. Declared apart from what implements them — the server's
 * ProjectConfigStore and model services implement the reads and writes these name.
 */
import type { ThinkingLevelName } from "@prismshadow/penguin-core";
import type { ModelRefDto } from "@prismshadow/penguin-library-agent-api";
import type { UsageRates } from "@prismshadow/penguin-core/usage-cost";
import type { OffPeakDiscount } from "./model-catalog/catalog.js";
import type {
  ConnectionSourceDto,
  CredentialInfo,
  DefaultModelOffer,
  EndpointModelListRequest,
  EndpointModelListResponse,
  ModelAudioDetectRequest,
  ModelAudioDetectResponse,
  ModelBalanceAmount,
  ModelBalanceErrorCode,
  ModelBalanceFailure,
  ModelBalanceReading,
  ModelBalanceResponse,
  ModelEffectiveConnection,
  ModelInfo,
  ModelOAuthErrorCode,
  ModelOAuthMode,
  ModelPricingDto,
  ModelProtocolDetectRequest,
  ModelProtocolDetectResponse,
  ModelProtocolProbeDto,
  ModelTestRequest,
  ModelTestResponse,
  ModelThinkingDto,
  ModelUpdateEntry,
  ModelVisionDetectRequest,
  ModelVisionDetectResponse,
  ModelVisionOutcome,
  ModelsResponse,
  ModelsUpdateRequest,
  PresetSyncMode,
  PresetSyncResponse,
  ProtocolProbeOutcome,
  ProviderConnectionDto,
  ProviderConnectionResponse,
  ProviderConnectionUpdate,
} from "./types.js";
export type {
  ConnectionSourceDto,
  CredentialInfo,
  DefaultModelOffer,
  EndpointModelListRequest,
  EndpointModelListResponse,
  ModelAudioDetectRequest,
  ModelAudioDetectResponse,
  ModelBalanceAmount,
  ModelBalanceErrorCode,
  ModelBalanceFailure,
  ModelBalanceReading,
  ModelBalanceResponse,
  ModelEffectiveConnection,
  ModelInfo,
  ModelOAuthErrorCode,
  ModelOAuthMode,
  ModelPricingDto,
  ModelProtocolDetectRequest,
  ModelProtocolDetectResponse,
  ModelProtocolProbeDto,
  ModelTestRequest,
  ModelTestResponse,
  ModelThinkingDto,
  ModelUpdateEntry,
  ModelVisionDetectRequest,
  ModelVisionDetectResponse,
  ModelVisionOutcome,
  ModelsResponse,
  ModelsUpdateRequest,
  PresetSyncMode,
  PresetSyncResponse,
  ProtocolProbeOutcome,
  ProviderConnectionDto,
  ProviderConnectionResponse,
  ProviderConnectionUpdate,
} from "./types.js";

// ---------------------------------------------------------------------------
// Pricing (per-model list price and its promotion fractions)
// ---------------------------------------------------------------------------

/**
 * A row's prices as the cost formula reads them: text prices in USD per million Tokens, the
 * optional per-modality overrides and the per-call tool price (core's `UsageRates`).
 */
export type PricingRates = UsageRates;

/** Peak/off-peak pricing. */
export interface TieredRates {
  peak: PricingRates;
  offPeak: PricingRates;
  /**
   * The schedule that decides which of the two a record ran at, when the Project prices the row
   * on one: the platform's stored schedule for the row, else the catalog's while the row stores
   * the catalog's price. Absent when the two tiers are one price.
   */
  schedule?: OffPeakDiscount;
}

/**
 * From packages/server (services/platform-auth-types.ts): a platform model's whole price table —
 * the three text prices and, where the platform states them, its `image` / `video` / `audio`
 * prices and the per-call `tool` price, the same shape as a row's ModelPricingDto. A Project
 * stores it as it comes (pricingTableOf).
 */
export interface PlatformCatalogPricing extends UsageRates {
  unit: "usd_per_mtok";
}

// ---------------------------------------------------------------------------
// The platform catalog (platform-auth-types.ts's normalized shapes)
// ---------------------------------------------------------------------------

/** From packages/server (services/platform-auth-types.ts): a platform model, normalized. */
export interface PlatformCatalogModel {
  modelId: string;
  displayName: string;
  contextWindow: number;
  /** The model's own output-token limit when the platform reports one; stored on the row as `max_output_tokens`. */
  maxOutputTokens?: number;
  supportsVision: boolean;
  /**
   * List price, which is what a Project stores: the platform's `listPricing` when it runs a
   * promotion on the model, its billed `pricing` otherwise.
   */
  pricing: PlatformCatalogPricing;
  /** Fraction off `pricing` the platform is running (0.5 = half price); absent when none. */
  discount?: number;
  /**
   * The platform's peak/off-peak schedule for the model: `pricing` is then its PEAK list price,
   * and the rate comes off outside the windows. Absent when the model has one price all day.
   */
  offPeak?: OffPeakDiscount;
  baseUrl: string;
  clientType: "mmsp";
}

/** From packages/server (services/platform-auth-types.ts): the platform's model catalog. */
export interface PlatformModelCatalog {
  models: PlatformCatalogModel[];
}

/** From packages/server (services/platform-auth-types.ts): the catalog merge result. */
export interface PlatformModelApplyResult {
  added: number;
  updated: number;
  applied: number;
  /**
   * The ids of the group's built-in presets (retired ones never) the table lacks and the
   * platform's catalog did not list, so the merge could not add them: "Add new models" can.
   * Absent when there are none.
   */
  unlisted?: string[];
  defaultOffer?: DefaultModelOffer;
}

/**
 * One tool-model binding as `GET …/models/tool-bindings` lists it: a plugin's declaration
 * (`ToolModelBindingsProvider.bindings`) joined with the Project's `[tools]` entry.
 */
export interface ToolModelBindingView {
  /** The `[tools]` key the plugin declared. */
  key: string;
  /** Its name, per language. */
  title: { en: string; zh: string };
  /** The plugin package that declares it. */
  package: string;
  /** The bound model; absent when none is, or the one bound is no longer configured. */
  model?: ModelRefDto;
  /** The configured models the binding accepts, in the models table's order. */
  candidates: ModelRefDto[];
}

/** GET / PATCH `…/models/tool-bindings`: every declared binding, in load order. */
export interface ToolModelBindingsResponse {
  bindings: ToolModelBindingView[];
}

/** PATCH `…/models/tool-bindings`: bind one key, or with `model: null` unbind it. */
export interface ToolModelBindingUpdate {
  key: string;
  model: ModelRefDto | null;
}

/** A group key written: how many of the group's rows use it, and the default it offers, if any. */
export interface GroupKeyApplied {
  applied: number;
  defaultOffer?: DefaultModelOffer;
}

/** The key a group's balance may be read with, and the address that key belongs to; server-side only. */
export interface GroupBalanceConnection {
  apiKey?: string;
  /** Where the group's requests go; absent when its models share no address. */
  baseUrl?: string;
}

export interface ModelOAuthStartResult {
  flowId: string;
  authorizeUrl: string;
  mode: ModelOAuthMode;
}

export type ModelOAuthStatus = "pending" | "done" | "error";

/**
 * Lifetime of a flow. The upstream one-time code is valid for ten minutes, so a flow that
 * outlived that window can only ever fail — expiring it here keeps the verifier's residency
 * in memory bounded by the same figure.
 */
export const FLOW_TTL_MS = 10 * 60 * 1000;

// ---------------------------------------------------------------------------
// Promotions and refresh tokens (the rows web.db keeps for the models plumbing)
// ---------------------------------------------------------------------------

export interface ModelPromotion {
  provider: string;
  modelId: string;
  discount: number;
}

export interface ModelProviderAuthToken {
  provider: string;
  refreshToken: string;
  accessTokenExpiresAt?: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Mechanisms (what the server's services implement)
// ---------------------------------------------------------------------------

import { Interface } from "@prismshadow/penguin-core/kernel";

/** One Project row's platform peak/off-peak schedule (web.db `model_off_peak`). */
export interface ModelOffPeak {
  provider: string;
  modelId: string;
  schedule: OffPeakDiscount;
}

/**
 * Per-Project platform peak/off-peak schedules (web.db `model_off_peak`): what Penguin Go's
 * catalog said each row it lists is billed on, as of the last authorization or sync.
 */
@Interface()
export abstract class ModelOffPeakSchedules {
  abstract get(projectId: string, provider: string, modelId: string): OffPeakDiscount | undefined;
  abstract list(projectId: string): ModelOffPeak[];
  /** Replaces every schedule of the Project, in one transaction. */
  abstract replaceAll(projectId: string, rows: readonly ModelOffPeak[]): void;
  /** Replaces the schedules of one provider group, in one transaction. */
  abstract replaceProvider(
    projectId: string,
    provider: string,
    rows: readonly ModelOffPeak[],
  ): void;
}

/** Per-Project model promotions (web.db `model_promotions`). */
@Interface()
export abstract class ModelPromotions {
  abstract get(projectId: string, provider: string, modelId: string): number | undefined;
  abstract list(projectId: string): ModelPromotion[];
  /** Replaces every promotion of the Project, in one transaction. */
  abstract replaceAll(projectId: string, rows: readonly ModelPromotion[]): void;
  /** Replaces the promotions of one provider group, in one transaction. */
  abstract replaceProvider(
    projectId: string,
    provider: string,
    rows: readonly ModelPromotion[],
  ): void;
}

/** Server-side OAuth refresh metadata for provider groups (web.db `model_provider_auth_tokens`). */
@Interface()
export abstract class ModelProviderAuthTokens {
  abstract get(projectId: string, provider: string): ModelProviderAuthToken | undefined;
  abstract upsert(projectId: string, row: Omit<ModelProviderAuthToken, "updatedAt">): void;
  abstract delete(projectId: string, provider: string): void;
}

/** ModelOAuth: the mechanism ModelOAuthService implements. */
@Interface()
export abstract class ModelOAuth {
  abstract start(input: {
    projectId: string;
    userId: string;
    provider: string;
    mode: ModelOAuthMode;
    callbackOrigin: string;
  }): ModelOAuthStartResult;
  abstract deposit(input: { flowId: string; projectId: string; code: string }): void;
  abstract poll(input: { flowId: string; userId: string; projectId: string }): Promise<{
    status: ModelOAuthStatus;
    provider: string;
    error?: ModelOAuthErrorCode;
    applied?: number;
    defaultOffer?: DefaultModelOffer;
  }>;
  abstract complete(input: {
    flowId: string;
    userId: string;
    projectId: string;
    code: string;
  }): Promise<({ ok: true } & GroupKeyApplied) | { ok: false; error: ModelOAuthErrorCode }>;
}

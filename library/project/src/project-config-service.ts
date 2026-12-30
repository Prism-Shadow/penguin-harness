/**
 * `.project_config.toml` read/write (single hidden config file).
 *
 * Doesn't reuse core's loadProjectConfig/saveProjectConfig (they only keep known
 * fields): reads and writes the complete object directly via core's raw TOML parser
 * (parseProjectConfigToml), preserving extension fields like `name`. Connection values (api_key / base_url / client_type) live in
 * two layers of the same file: once per group in `[providers.<id>]`, and on a model entry
 * only where that model overrides its group (core's effectiveConnection resolves them, row ->
 * group -> none, per field). The built-in catalog is a reference written into the file — a new
 * Project, "Add new models", "Restore defaults" — and never read when a request is built: the
 * file is the only truth. There's no supplementary section or secrets file; since the
 * file contains secrets, it's always written with mode 0600. Plaintext only ever hits disk,
 * and is always masked in responses.
 *
 * Model references are **fully split into separate fields**: an entry is
 * stored as two independent fields, `provider` and `model_id`; the `(provider,
 * model_id)` pair is the entry's unique key. `model_id` is the upstream request id,
 * sent to MMSP verbatim — string concatenation like `<provider>/<id>` is
 * forbidden everywhere in the pipeline. `default_model` / `vision_model` are `{
 * provider, model_id }` paired references (TOML tables).
 *
 * Reads are memoized on the file's mtime (see readTable): every consumer of this
 * service — scheduler model-ref validation, the models/schedules routes, usage
 * pricing — shares one parsed table per on-disk version instead of re-reading and
 * re-parsing the TOML per call. The service's own writes all funnel through
 * `writeRaw`, which invalidates synchronously; external edits (CLI, hand edits) are
 * caught by the stat. The cached table is shared between callers and must be treated
 * as immutable — every mutating method here copies before changing.
 */
import type {
  ChatDefaultsDto,
  ConnectToolBindings,
  CommandPolicyDto,
  CommandPolicyRuleDto,
  ModelTestRequestSource,
  ProjectConfigStore,
  Projects,
  RawTable,
  UtilityCompletion,
} from "./project.js";

export type { RawTable } from "./project.js";

import type {
  DefaultModelOffer,
  ModelEffectiveConnection,
  ModelInfo,
  ModelPricingDto,
  EndpointModelListRequest,
  EndpointModelListResponse,
  ModelProtocolDetectRequest,
  ModelProtocolDetectResponse,
  ModelTestRequest,
  ModelTestResponse,
  ModelVisionDetectRequest,
  ModelVisionDetectResponse,
  ModelAudioDetectRequest,
  ModelAudioDetectResponse,
  ModelsResponse,
  ModelsUpdateRequest,
  PresetSyncMode,
  PresetSyncResponse,
  ProviderConnectionDto,
  ProviderConnectionResponse,
  ProviderConnectionUpdate,
  PricingRates,
  TieredRates,
  GroupBalanceConnection,
  GroupKeyApplied,
  ModelPromotion,
  ModelOffPeak,
  ModelOffPeakSchedules,
  ModelProviderAuthToken,
  ModelProviderAuthTokens,
  ModelPromotions,
} from "@prismshadow/penguin-library-model";
import { sameOffPeakSchedule } from "@prismshadow/penguin-library-model/off-peak-schedule";
import { systemClock, type Clock } from "@prismshadow/penguin-library-sys";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  atomicWriteFile,
  DEFAULT_CHAT_THINKING_LEVELS,
  DEFAULT_COMMAND_POLICY_RULES,
  commandPolicyPatternError,
  effectiveCommandPolicyRules,
  readChatApprovalMode,
  readCommandPolicy,
  reportUnknownBlockKeys,
  reportUnreadApprovalMode,
  unknownBlockKeys,
  withRulesLackingPattern,
  parsePluginTables,
  pluginTablesToToml,
  GenerativeModel,
  canonicalClientType,
  listEndpointModels as coreListEndpointModels,
  DEFAULT_PROJECT_ID,
  defaultProjectConfig,
  effectiveConnection,
  groupKeyReaches,
  imageUrlMessage,
  inlineData,
  listProjectDirs,
  metaMaxTokens,
  migrateProjectConfigTable,
  parseProjectConfigToml,
  ProjectConfigSyntaxError,
  parseProviderTable,
  parseToolModelTable,
  projectConfigFromTable,
  projectConfigPath,
  providerConnectionShape,
  renderProjectConfigToml,
  resolveEntryCredential,
  userText,
  withholdsThinking,
  mapRates,
  pricingRatesOf,
  pricingTableOf,
  sameRates,
} from "@prismshadow/penguin-core";
import {
  MODELSCOPE_PROVIDER_ID,
  PENGUIN_GO_PROVIDER_ID,
  catalogEntryFor,
  fixedClientType,
  type OffPeakDiscount,
  fixedClientTypeRefuses,
  providerInfo,
  retainedCatalogPricing,
  unaddableModel,
  unroutableVendorModel,
  vendorClientType,
} from "@prismshadow/penguin-library-model/model-catalog/catalog";
import {
  modelEnvPreviewKey,
  providerEnvFallbackKey,
  providerRequestUrl,
} from "@prismshadow/penguin-library-model/model-catalog/env-keys";
import {
  catalogGroupConnection,
  presetModelEntries,
  presetPromotions,
} from "@prismshadow/penguin-library-model/model-catalog/seed";
import { sameClientType, sameEndpoint } from "@prismshadow/penguin-core/model-connection";
import type {
  PluginTables,
  CommandPolicyRule,
  GenerativeModelConfig,
  LLMOutcome,
  ModelRequestContext,
  ModelRef,
  AmspRecord,
  ModelEntry,
  ProjectConfig,
  ProviderConnection,
  ProviderConnectionShape,
  ProviderTable,
} from "@prismshadow/penguin-core";
import type { ModelRefDto } from "@prismshadow/penguin-library-agent-api";
import { HttpError, badRequest } from "@prismshadow/penguin-library-http/errors";
import { unreadableConfig } from "./config-fault.js";
import { cacheable } from "@prismshadow/penguin-library-session/mtime-gate";
import { acceptsConnectTool } from "@prismshadow/penguin-library-model/tool-model-bindings";
import { connectionDefaults, type ConnectionDefaults } from "./connect-default-offer.js";
import type {
  PlatformCatalogPricing,
  PlatformModelApplyResult,
  PlatformModelCatalog,
} from "@prismshadow/penguin-library-model/platform-auth-flow";
import { detectModelProtocol } from "./protocol-detect.js";
import {
  modelModalities,
  supportsChatAudio,
} from "@prismshadow/penguin-library-model/model-modalities";
import { testToolModel } from "@prismshadow/penguin-library-model/tool-model-test";
import {
  modelThinkingLevels,
  offeredThinkingLevels,
  readThinkingOverride,
  storedThinkingOverride,
} from "@prismshadow/penguin-library-model/model-thinking-levels";
import { migratePenguinGoRoutes } from "./project-config-migrations.js";
import { migrateGatewayKeysOnce } from "./gateway-key-migration.js";
import { migrateSeededPricesOnce } from "./seeded-price-migration.js";
import { migrateImageInputFlagsOnce } from "./image-input-migration.js";
import { platformStatesModalityPrices, withLocalModalityTables } from "./platform-price-guard.js";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";
import { presetProjectConfig } from "./project-config-seed.js";
import { AUDIO_PROBE_PROMPT, AUDIO_PROBE_WAV, classifyAudioProbe } from "./audio-detect.js";
import {
  VISION_PROBE_IMAGE,
  VISION_PROBE_PROMPT,
  classifyVisionProbe,
  classifyVisionProbeError,
} from "./vision-detect.js";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ProjectPaths } from "./ports.js";
import {
  migrateMaxOutputTokensOnce,
  type MaxOutputTokensMigrationDeps,
} from "./max-output-tokens-migration.js";
import { migratePenguinGoOffPeakOnce } from "./penguin-go-off-peak-migration.js";

// Re-exported from library-http so project-config callers keep their import path.
import { maskApiKey } from "@prismshadow/penguin-library-http/mask";

export { maskApiKey };

function asTable(v: unknown): RawTable {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as RawTable) : {};
}

function asArray(v: unknown): RawTable[] {
  return Array.isArray(v) ? v.map(asTable) : [];
}

function optNum(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/**
 * The platform's whole price table as a row stores it: the three text prices and every modality
 * table and per-call price it states. Penguin Go's prices are the platform's, so a table it lists
 * replaces the row's entirely — a modality table the platform does not state goes. TEMPORARY
 * (platform-price-guard.ts): while the platform states no modality price for the model at all,
 * only the text prices are replaced and the row's own (`stored`) modality tables stay.
 */
function platformPricingTable(pricing: PlatformCatalogPricing, stored?: unknown): RawTable {
  const table = pricingTableOf(pricing);
  return platformStatesModalityPrices(pricing) ? table : withLocalModalityTables(table, stored);
}

/** Whether a stored table is already exactly the one the platform's prices make for it. */
function platformPricingMatches(value: unknown, pricing: PlatformCatalogPricing): boolean {
  return sameValue(value, platformPricingTable(pricing, value));
}

/** A stored `pricing` table as prices (see pricing-table.ts), or undefined when it holds none. */
function pricingDtoOf(value: unknown): ModelPricingDto | undefined {
  return pricingRatesOf(value);
}

/** The same prices, or both absent. */
function samePricing(a: ModelPricingDto | undefined, b: ModelPricingDto | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return sameRates(a, b);
}

/** A promotion's fraction off every price, rounded to six decimals the way `tieredRates` rounds. */
function promotedRates(rates: PricingRates, discount: number): PricingRates {
  return mapRates(rates, (v) => Math.round(v * (1 - discount) * 1e6) / 1e6);
}

/**
 * Both tiers of a price read from a Project's config.
 *
 * A scheduled row stores its PEAK price — the one number that is true whatever hour it is
 * written — and the reduced rate is derived here. Both are returned rather than one of them
 * chosen, because the caller prices a RANGE: a week that straddles a boundary holds Tokens of
 * both kinds, and each is billed at the rate it actually ran at. Choosing here would mean
 * pricing a finished week at whichever tier happened to be in force when someone opened the
 * page, which moves a settled number twice a day.
 *
 * The schedule comes from one of two places. A platform that sells the row (Penguin Go) sends
 * its own with its catalog, and its sync stores it beside the row (`platform`): the stored price
 * is then the platform's peak list price — the platform wrote it too — and the schedule applies
 * to it whatever the catalog says. Without one, the catalog's schedule applies only while the
 * stored price is still exactly the catalog's peak: once the user has typed their own number,
 * nothing here knows whether it is a peak rate, and halving it would invent a discount. The
 * models page's badge decides by the same two rules, so the card and the bill always agree about
 * what this row costs.
 */
function tieredRates(
  provider: string,
  modelId: string,
  rates: PricingRates,
  platform: OffPeakDiscount | undefined,
): TieredRates {
  const schedule = platform ?? catalogScheduleFor(provider, modelId, rates);
  if (schedule === undefined) return { peak: rates, offPeak: rates };
  return {
    peak: rates,
    // The whole table comes off: modality and per-call prices are billed on the schedule too.
    offPeak: mapRates(rates, (v) => Math.round(v * (1 - schedule.rate) * 1e6) / 1e6),
    schedule,
  };
}

/** The catalog's schedule for the row, when it has one and the row stores the catalog's peak price. */
function catalogScheduleFor(
  provider: string,
  modelId: string,
  rates: PricingRates,
): OffPeakDiscount | undefined {
  const entry = catalogEntryFor(provider, modelId);
  const schedule = entry?.offPeakDiscount;
  if (schedule === undefined) return undefined;
  // "Untouched" compares the whole table: an edited modality price is an edited price.
  const peak = pricingRatesOf(entry?.pricing);
  return peak !== undefined && sameRates(rates, peak) ? schedule : undefined;
}

function optStr(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined;
}

/**
 * What a stored value is known by: another as soon as anything in it changes. Keys are sorted
 * first, because writing a table back moves its sub-tables behind its other keys.
 */
function revisionOf(stored: unknown): string {
  const sorted = (_key: string, value: unknown): unknown =>
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value;
  return createHash("sha256")
    .update(JSON.stringify(stored ?? null, sorted))
    .digest("hex")
    .slice(0, 16);
}

/** Command-policy rules as DTOs: per-rule `enabled` made explicit (stored absence = on); `action` only where it departs from `deny`, as it is stored. */
function toCommandPolicyRuleDtos(rules: readonly CommandPolicyRule[]): CommandPolicyRuleDto[] {
  return rules.map((r) => {
    // A stored pattern this engine cannot compile is skipped at match time; say so here, so
    // the settings page can mark the rule rather than show it as if it guarded anything.
    const patternError = commandPolicyPatternError(r.pattern);
    return {
      name: r.name,
      pattern: r.pattern,
      ...(r.description !== undefined ? { description: r.description } : {}),
      enabled: r.enabled !== false,
      ...(r.action === "ask" ? { action: "ask" as const } : {}),
      ...(patternError !== null ? { patternError } : {}),
    };
  });
}

/** Leniently reads a paired reference table (default_model / vision_model); returns undefined on a shape mismatch (including the old string format). */
function optRef(v: unknown): ModelRef | undefined {
  const t = asTable(v);
  const provider = optStr(t.provider);
  const modelId = optStr(t.model_id);
  return provider !== undefined && modelId !== undefined
    ? { provider, model_id: modelId }
    : undefined;
}

/** Whether an entry matches a paired reference (the entry's provider / model_id fields must be strings). */
function entryMatches(m: RawTable, provider: string, modelId: string): boolean {
  return m.provider === provider && m.model_id === modelId;
}

/** The `[tools]` bindings that name a row of the table, as DTOs: what the models view reports. */
function configuredToolModels(raw: RawTable): Record<string, ModelRefDto> {
  const rows = asArray(raw.models);
  const out: Record<string, ModelRefDto> = {};
  for (const [key, ref] of Object.entries(parseToolModelTable(raw.tools) ?? {})) {
    if (rows.some((m) => entryMatches(m, ref.provider, ref.model_id))) {
      out[key] = { provider: ref.provider, modelId: ref.model_id };
    }
  }
  return out;
}

/** In-process Map/Set key for a paired reference (\0-separated to avoid concatenation ambiguity; never persisted, not an id format). */
function refKey(provider: string, modelId: string): string {
  return `${provider}\0${modelId}`;
}

/** Display form of a paired reference (for error messages; display only, not a storage format). */
function showRef(provider: string, modelId: string): string {
  return `(provider=${provider}, model_id=${modelId})`;
}

/**
 * `400 penguin_go_protocol_fixed`: `what` is the refused write, said as a sentence's start. A
 * refused row names itself in `details`, as `model_not_addable` does, so a caller that can drop
 * one entry (a machine's config sync) skips it rather than the whole table.
 */
function protocolFixed(
  provider: string,
  what: string,
  entry?: { provider: string; modelId: string },
): HttpError {
  const group = providerInfo(provider)?.label ?? provider;
  return new HttpError(
    400,
    "penguin_go_protocol_fixed",
    `${what}: the ${group} group's protocol is fixed to ${fixedClientType(provider)}.`,
    undefined,
    entry,
  );
}

/**
 * Refuses a group connection change whose protocol the group's fixed protocol does not allow
 * (core's fixedClientTypeRefuses, judged against what the group stores now). `clientType`
 * undefined means the change leaves the protocol alone; null or blank clears it.
 */
function checkGroupProtocol(
  raw: RawTable,
  provider: string,
  clientType: string | null | undefined,
): void {
  if (clientType === undefined) return;
  const stored = optStr(asTable(asTable(raw.providers)[provider]).client_type);
  if (!fixedClientTypeRefuses(provider, "group", clientType, stored)) return;
  throw protocolFixed(
    provider,
    clientType?.trim()
      ? `The ${provider} group cannot use client type ${JSON.stringify(clientType)}`
      : `The ${provider} group's protocol cannot be cleared`,
  );
}

/**
 * The `[providers]` table as the resolver reads it — core's lenient narrowing, so this service
 * and a Session can never disagree about a group's connection; `{}` when the file sets none.
 */
function providerTableOf(raw: RawTable): ProviderTable {
  return parseProviderTable(raw.providers) ?? {};
}

/** One group's stored connection in the resolver's shape; undefined when the group stores none. */
function providerShapeOf(raw: RawTable, provider: string): ProviderConnectionShape | undefined {
  return providerConnectionShape(providerTableOf(raw)[provider]);
}

/** A row's own connection fields — its overrides of the group's — in the resolver's shape. */
function ownConnection(
  m: RawTable,
  provider: string,
  modelId: string,
): { provider: string; modelId: string; clientType?: string; baseUrl?: string; apiKey?: string } {
  return {
    provider,
    modelId,
    clientType: canonicalClientType(optStr(m.client_type)),
    baseUrl: optStr(m.base_url),
    apiKey: optStr(m.api_key),
  };
}

/**
 * The connection a probe of one row's form draft is built with (the connectivity, speed and
 * vision probes): the draft's own values — the request's, else the stored row's — then the
 * group's `[providers.<id>]` table, then the client's defaults (core's resolveEntryCredential;
 * a keyless base URL MMSP refuses throws when the probe's client is built, as a Session's
 * would). A row not stored yet is probed from the request alone. "Clear" drops the row's own key
 * and a `null` base URL its own endpoint: the draft then follows its group, as the saved row
 * would.
 */
/**
 * What a probe of a draft row sets beside its level: no level at all where the row is on an opt-in
 * client and not opted in (the saved row's override decides, as chat's requests would), so a
 * connection test does not fail on a parameter the endpoint was never going to be sent.
 */
function probeThinkingGate(
  raw: RawTable,
  req: { provider: string; modelId: string },
  clientType: string | undefined,
  baseUrl: string | undefined,
): { withholdThinking?: true } {
  const entry = asArray(raw.models).find((m) => entryMatches(m, req.provider, req.modelId));
  const override = entry?.thinking_levels as unknown[] | undefined;
  return withholdsThinking(req.modelId, override, clientType, baseUrl)
    ? { withholdThinking: true }
    : {};
}

function draftCredential(
  raw: RawTable,
  req: {
    provider: string;
    modelId: string;
    apiKey?: string;
    clearApiKey?: boolean;
    baseUrl?: string | null;
    clientType?: string;
  },
): { apiKey?: string; baseUrl?: string; clientType?: string } {
  const entry = asArray(raw.models).find((m) => entryMatches(m, req.provider, req.modelId)) ?? {};
  return resolveEntryCredential(
    {
      provider: req.provider,
      model_id: req.modelId,
      // The pre-0.4.2 "openai" spelling (request or stored entry) is normalized to the
      // canonical "openai-chat" (deprecated upstream alias; see canonicalClientType).
      client_type: canonicalClientType(req.clientType ?? optStr(entry.client_type)),
      base_url: req.baseUrl === null ? undefined : (req.baseUrl ?? optStr(entry.base_url)),
      api_key: req.clearApiKey ? undefined : (req.apiKey ?? optStr(entry.api_key)),
    },
    providerShapeOf(raw, req.provider),
  );
}

/**
 * How many of a group's rows follow its group key: the ones that hold no key of their own and
 * that the key reaches (core's groupKeyReaches — no base URL of their own, or one on the
 * group's origin; custom's Atria, on its own host, is not one of them).
 */
function rowsFollowingGroupKey(raw: RawTable, provider: string): number {
  const groupBaseUrl = providerTableOf(raw)[provider]?.base_url;
  return asArray(raw.models).filter(
    (m) =>
      m.provider === provider &&
      typeof m.model_id === "string" &&
      groupKeyReaches(optStr(m.base_url), groupBaseUrl) &&
      (optStr(m.api_key)?.trim() ?? "") === "",
  ).length;
}

/** The first chat-eligible model id of `provider` in `raw.models`, or undefined when it holds none. */
function firstChatModelOf(raw: RawTable, provider: string): string | undefined {
  for (const m of asArray(raw.models)) {
    if (m.provider !== provider || typeof m.model_id !== "string" || m.model_id === "") continue;
    if (catalogEntryFor(provider, m.model_id)?.tool === true) continue;
    return m.model_id;
  }
  return undefined;
}

/** Read the previous choices and both sides of the group key change. */
function defaultsForConnection(
  before: RawTable,
  next: RawTable,
  provider: string,
  wroteKey?: boolean,
): ConnectionDefaults {
  const current = optRef(before.default_model);
  return connectionDefaults({
    provider,
    hadKey: providerTableOf(before)[provider]?.api_key !== undefined,
    hasKey: providerTableOf(next)[provider]?.api_key !== undefined,
    ...(wroteKey !== undefined ? { wroteKey } : {}),
    current:
      current === undefined ? undefined : { provider: current.provider, modelId: current.model_id },
    holds: (modelId) => asArray(before.models).some((m) => entryMatches(m, provider, modelId)),
    firstChatModelId: firstChatModelOf(before, provider),
  });
}

/** A group's stored connection as the page reads it: the group's own values, the key masked. */
function providerDto(p: ProviderConnection): ProviderConnectionDto {
  return {
    ...(p.base_url !== undefined ? { baseUrl: p.base_url } : {}),
    ...(p.client_type !== undefined ? { clientType: p.client_type } : {}),
    ...(p.api_key !== undefined ? { apiKeyMasked: maskApiKey(p.api_key) } : {}),
    ...(p.created_at !== undefined ? { createdAt: p.created_at } : {}),
  };
}

/**
 * Applies one group's connection change to a copy of the raw `[providers]` table, per field:
 * a value sets it, `null` (or a blank string) clears it, absent keeps it; a key stamps
 * `created_at`, clearing it removes that too. A member left with nothing is dropped. Rows are
 * not touched: a model with its own value keeps it — a row's own protocol always wins over its
 * group's (OpenCode Go's rows each store theirs). Penguin Go's protocol is fixed, which the
 * callers check first (checkGroupProtocol).
 *
 * Returns the new table and whether the group key was written or cleared by hand.
 */
function patchProviderTable(
  providers: RawTable,
  provider: string,
  patch: ProviderConnectionUpdate,
): { table: RawTable; keyChanged: boolean } {
  const clientType = patch.clientType?.trim();
  const member: RawTable = { ...asTable(providers[provider]) };
  if (patch.baseUrl !== undefined) {
    const baseUrl = patch.baseUrl?.trim();
    if (baseUrl) member.base_url = baseUrl;
    else delete member.base_url;
  }
  if (patch.clientType !== undefined) {
    if (clientType) member.client_type = canonicalClientType(clientType);
    else delete member.client_type;
  }
  let keyChanged = false;
  if (patch.clearApiKey === true) {
    delete member.api_key;
    delete member.created_at;
    keyChanged = true;
  }
  const apiKey = patch.apiKey?.trim();
  if (apiKey) {
    member.api_key = apiKey;
    member.created_at = new Date().toISOString();
    keyChanged = true;
  }
  const table: RawTable = { ...providers };
  if (Object.keys(member).length > 0) table[provider] = member;
  else delete table[provider];
  return { table, keyChanged };
}

/**
 * The `[providers]` table a key is written into. A key belongs to the endpoint it was issued for
 * (groupKeyReaches), so a built-in group the file has never heard of, with neither rows nor a
 * table, starts from the catalog's connection: alone, the key would reach none of the rows that
 * are added next. One without an address whose rows each store theirs, all on the gateway's host,
 * takes the gateway's: no row moves, and the key reaches them. Any other group is as the file has
 * it.
 */
function providersToKey(raw: RawTable, provider: string): RawTable {
  const providers = asTable(raw.providers);
  const catalog = catalogGroupConnection(provider);
  if (catalog === undefined) return providers;
  const group = providers[provider];
  const rows = asArray(raw.models).filter((model) => model.provider === provider);
  if (rows.length === 0) {
    return group === undefined ? { ...providers, [provider]: { ...catalog } } : providers;
  }
  const address = catalog.base_url;
  const onGateway = (row: RawTable) => {
    const own = optStr(row.base_url)?.trim();
    return Boolean(own) && groupKeyReaches(own, address);
  };
  if (address === undefined || optStr(asTable(group).base_url)?.trim() || !rows.every(onGateway)) {
    return providers;
  }
  return { ...providers, [provider]: { ...asTable(group), base_url: address } };
}

/** Whether two parsed TOML values hold the same data, key order ignored. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => sameValue(v, b[i]))
    );
  }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  const ta = a as RawTable;
  const tb = b as RawTable;
  const keys = Object.keys(ta);
  return (
    keys.length === Object.keys(tb).length &&
    keys.every((k) => Object.hasOwn(tb, k) && sameValue(ta[k], tb[k]))
  );
}

// The CLI's initially empty model table is imported once. Never infer that an empty
// table should be filled at subsequent starts: the owner can remove every model.
const CLI_PRESETS = "2026-12-30-cli-project-presets";

/**
 * What the catalog adds to an existing file — "Add new models", and the preset backfill of a
 * Project with no models: the non-retired presets the file lacks, and a catalog table for a
 * group the file has never heard of. Only additions: no existing row or table changes.
 *
 * Each added row's protocol and endpoint are stored against the file's own group table, per
 * field, so the row runs where the file says its group runs and never falls to the client's
 * default with the group's key:
 *
 * - the table HAS the field: the row stores only its catalog row's own difference from the
 *   catalog's group value, as a new Project's row does — a group the user pointed at a proxy
 *   takes its new rows along (OpenCode Go's Messages rows still carry their own endpoint);
 * - the table LACKS the field (the user cleared it, or the one-time migration did not hoist
 *   it): the row stores the field's full catalog value (its own pin, else its group's);
 * - a group with neither rows nor a table gets the catalog's table (catalogGroupConnection),
 *   and its rows are stored against that, as at init. A group with rows but no table gets none.
 *
 * Returns the `[providers]` table to write (the file's, plus the new tables) and the rows to
 * append, in catalog order.
 */
function presetAdditions(raw: RawTable): { providers: RawTable; added: ModelEntry[] } {
  const current = asArray(raw.models);
  const stored = new Set(current.map((m) => refKey(String(m.provider), String(m.model_id))));
  const groupsWithRows = new Set(current.map((m) => String(m.provider)));
  const fileTables = providerTableOf(raw);
  const missing = presetModelEntries().filter((m) => !stored.has(refKey(m.provider, m.model_id)));
  const providers: RawTable = { ...asTable(raw.providers) };
  // The table each group's added rows are stored against, field by field (see above).
  const reference: ProviderTable = {};
  for (const provider of new Set(missing.map((m) => m.provider))) {
    const catalog = catalogGroupConnection(provider);
    if (catalog === undefined) continue; // custom and the vendors: the rows' own values, whole.
    const file = fileTables[provider];
    if (file === undefined && !groupsWithRows.has(provider)) {
      providers[provider] = { ...catalog };
      reference[provider] = catalog;
      continue;
    }
    reference[provider] = {
      ...(file?.base_url !== undefined && catalog.base_url !== undefined
        ? { base_url: catalog.base_url }
        : {}),
      ...(file?.client_type !== undefined && catalog.client_type !== undefined
        ? { client_type: catalog.client_type }
        : {}),
    };
  }
  const added = presetModelEntries(reference).filter(
    (m) => !stored.has(refKey(m.provider, m.model_id)),
  );
  return { providers, added };
}

/**
 * The ids of `provider`'s built-in presets (retired rows never, as "Add new models" would add
 * them) that `models` lacks and the platform's catalog (`advertised`) did not list: a merge of
 * that catalog cannot add them, and "Add new models" can. Penguin Go sells some models its
 * catalog does not list, Nano Banana 2.1 among them (read 2026-12-14).
 */
function unlistedPresets(
  provider: string,
  models: readonly RawTable[],
  advertised: ReadonlyMap<string, unknown>,
): string[] {
  const stored = new Set(
    models.filter((m) => m.provider === provider).map((m) => String(m.model_id)),
  );
  return presetModelEntries()
    .filter(
      (m) => m.provider === provider && !stored.has(m.model_id) && !advertised.has(m.model_id),
    )
    .map((m) => m.model_id);
}

/**
 * The one value every model the platform advertises shares (an endpoint or a protocol, compared
 * with `same`) — the platform's value for its group, as the catalog derives a group's from its
 * rows — or undefined when they differ or there are none.
 */
function sharedPlatformValue(
  values: readonly string[],
  same: (a: string, b: string) => boolean,
): string | undefined {
  const first = values[0];
  if (first === undefined) return undefined;
  return values.every((v) => same(v, first)) ? first : undefined;
}

/** The latest of some ISO 8601 timestamps (an unparseable one loses), or undefined when there are none. */
function latestTimestamp(values: readonly unknown[]): string | undefined {
  let latest: string | undefined;
  for (const value of values) {
    if (typeof value !== "string" || value.trim() === "") continue;
    const [t, l] = [Date.parse(value), latest === undefined ? NaN : Date.parse(latest)];
    if (latest === undefined || Number.isNaN(l) || (!Number.isNaN(t) && t > l)) latest = value;
  }
  return latest;
}

/**
 * "Restore defaults"' last step: a key held on a group's rows moves to the group when that is
 * where it belongs — a built-in group (custom excepted: its rows each reach their own endpoint)
 * with no group key, whose keyed rows all hold one and the same key, and that key, as the
 * group's, would reach every one of them (groupKeyReaches, against the group's restored base
 * URL). The group takes it with the latest of the rows' `created_at`, and the rows hold it no
 * more; every row runs on the key it ran on. Rows with differing keys, or one the group key
 * would not reach, keep theirs. A key is never deleted here: the caller passes the rows it is
 * about to drop as well, so a key one of them shares with its group's other rows reaches the
 * group before the row goes. Returns new tables and rows, in the order given; the inputs are
 * not changed.
 */
function relocateSharedKeys(
  providers: RawTable,
  models: readonly RawTable[],
): { providers: RawTable; models: RawTable[] } {
  const tables: RawTable = { ...providers };
  const rows = [...models];
  for (const provider of new Set(rows.map((m) => m.provider))) {
    if (typeof provider !== "string" || providerInfo(provider) === undefined) continue;
    if (provider === "custom") continue;
    const table = asTable(tables[provider]);
    if (optStr(table.api_key)?.trim()) continue;
    const keyed = rows.flatMap((m, i) =>
      m.provider === provider && optStr(m.api_key)?.trim() ? [i] : [],
    );
    const key = keyed.length > 0 ? rows[keyed[0]!]!.api_key : undefined;
    const groupBaseUrl = optStr(table.base_url);
    if (
      typeof key !== "string" ||
      !keyed.every(
        (i) => rows[i]!.api_key === key && groupKeyReaches(optStr(rows[i]!.base_url), groupBaseUrl),
      )
    ) {
      continue;
    }
    const createdAt = latestTimestamp(keyed.map((i) => rows[i]!.created_at));
    tables[provider] = {
      ...table,
      api_key: key,
      ...(createdAt !== undefined ? { created_at: createdAt } : {}),
    };
    for (const i of keyed) {
      const { api_key: _key, created_at: _createdAt, ...rest } = rows[i]!;
      rows[i] = rest;
    }
  }
  return { providers: tables, models: rows };
}

/**
 * A key as a row or a group table stores it — `api_key` and its `created_at` — or undefined
 * when it holds none (a blank key is none).
 */
function storedKey(table: RawTable): RawTable | undefined {
  if (!optStr(table.api_key)?.trim()) return undefined;
  return {
    api_key: table.api_key,
    ...(table.created_at !== undefined ? { created_at: table.created_at } : {}),
  };
}

/**
 * Connectivity probe prompt: asks for one word, so the whole exchange fits in a
 * single-digit output budget. The wording discourages reasoning and the trailing empty
 * <think></think> makes many reasoning models treat their thinking phase as already
 * closed - keeping the probe's tiny budget on actual output instead of burning it on
 * thinking.
 */
const PROBE_PROMPT =
  'ping - reply with the single word "pong" and nothing else. Do not think or explain.\n<think></think>';

/**
 * Endpoint model-listing bound: the SDK paginates `/models` under the hood, so one slow
 * or endless gateway must not pin the add-group dialog — 20s matches the connectivity
 * test's request timeout.
 */
const LIST_MODELS_TIMEOUT_MS = 20_000;

/**
 * Speed probe prompt: a one-word answer can't be timed (a compliant model emits 1-3
 * tokens, and the window is then dominated by the final usage chunk's round trip), so
 * speed mode asks for something long enough to run into its raised cap. Counting to 50 is
 * deterministic and needs no knowledge, so every model produces the same token stream at
 * its own decoding rate. Carries the same anti-thinking hint as the connectivity prompt.
 */
const SPEED_PROBE_PROMPT =
  "Count from 1 to 50 as a comma-separated list, and nothing else. Do not think or explain.\n<think></think>";

/**
 * Bounds for a one-off utility completion (see completeOnce). The budget is core's own
 * meta-request budget, the one `createBareLLM` sizes session titles and vision descriptions
 * with, tightened by the entry's pinned per-model cap: an identifier is a handful of tokens,
 * but on a reasoning model the thinking is spent out of the same cap, and a budget cut to the
 * size of the answer leaves the answer itself with nothing (`finish_reason=length` before a
 * single text token — the failure the connectivity probe's `probeVerdict` tolerates by name).
 * The caller is a dialog waiting on the answer, so the wait stays short.
 */
const UTILITY_COMPLETION_BUDGET = 300;
const UTILITY_COMPLETION_TIMEOUT_MS = 15_000;

/**
 * What one utility completion produced: the model's text, or why there is none. A bare null
 * would say "no answer" and nothing else — and every one of these failures (no model
 * configured, a missing credential, a provider rejection, a timeout, an answer that was all
 * thinking) is one the user can act on, so the reason travels to the caller, which records it.
 *
 * Declared with the contract (project.ts); re-exported here beside the code that produces it.
 */
export type { UtilityCompletion } from "./project.js";

/** How much of a failure detail is kept for display; the error recorder truncates again at its own bound. */
const MAX_FAILURE_DETAIL = 300;

/**
 * What a request that did not complete has to say: the provider's own message when the outcome
 * carries one, and the bare status (`aborted`, a `retryable` idle timeout) when it does not.
 */
function outcomeDetail(outcome: LLMOutcome): string {
  const detail = outcome.errorMessage ? outcome.errorMessage : outcome.status;
  return String(detail).slice(0, MAX_FAILURE_DETAIL);
}

/**
 * The model config one utility completion runs with, built from the Project's default model
 * entry. Exported because two of its fields decide whether an answer arrives at all, and
 * reading them here costs no network:
 *
 * - `thinkingLevel: "none"`, the level core's own out-of-band requests use. Every provider the
 *   product ships works with it; a level that leaves thinking on spends the budget below on
 *   reasoning nobody reads.
 * - `maxTokens`: the shared meta budget, tightened by the entry's pinned per-model cap — never
 *   a budget cut to the size of an identifier. A reasoning model spends its thinking out of the
 *   same cap, so a budget that small ends the request at `finish_reason=length` with the answer
 *   never started (see `probeVerdict`, which tolerates exactly that ending for the probe).
 */
export function utilityCompletionConfig(
  modelId: string,
  entry: Record<string, unknown>,
  provider?: ProviderConnection,
): GenerativeModelConfig {
  // The connection is the entry's effective one — its own values, then its group's
  // `[providers.<id>]` table, then the client's defaults — as every other client the harness
  // builds gets it (core's resolveEntryCredential). A keyless base URL MMSP refuses throws when
  // the client is built, which completeOnce reports as the failure it is.
  const { clientType, ...credential } = resolveEntryCredential(
    {
      provider: optStr(entry.provider) ?? "",
      model_id: modelId,
      client_type: canonicalClientType(optStr(entry.client_type)),
      base_url: optStr(entry.base_url),
      api_key: optStr(entry.api_key),
    },
    providerConnectionShape(provider),
  );
  return {
    modelId,
    ...credential,
    ...(clientType ? { clientType } : {}),
    tools: [],
    thinkingLevel: "none",
    ...(withholdsThinking(
      modelId,
      entry.thinking_levels as unknown[] | undefined,
      clientType,
      credential.baseUrl,
    )
      ? { withholdThinking: true }
      : {}),
    maxTokens: metaMaxTokens(UTILITY_COMPLETION_BUDGET, optNum(entry.max_tokens)),
    requestTimeoutMs: UTILITY_COMPLETION_TIMEOUT_MS,
  };
}

/**
 * Drains a model stream into the answer's text, or the reason there is none.
 *
 * Complete `text` messages only. Every partial fragment is backfilled into one complete `text`
 * message when the stream ends — on a normal finish and on an interrupted one alike (the
 * translator's `finish` and `finishInterrupted` both flush the text buffer) — so counting both
 * would return the answer twice, and counting only the partials would drop nothing but gain
 * nothing either. A stream that carried only thinking leaves the buffer empty, and the
 * terminal outcome is then what has something to say about why.
 */
export async function collectUtilityCompletion(
  stream: AsyncGenerator<AmspRecord, LLMOutcome>,
): Promise<UtilityCompletion> {
  let text = "";
  for (;;) {
    const step = await stream.next();
    if (step.done) {
      if (text.trim() !== "") return { ok: true, text };
      return { ok: false, cause: "failed", error: outcomeDetail(step.value) };
    }
    const p = step.value.payload as { type?: string; text?: string };
    if (p.type === "text" && typeof p.text === "string") text += p.text;
  }
}

@Component({
  name: "ProjectConfigServiceImpl",
})
export class ProjectConfigService implements ProjectConfigStore {
  /**
   * Parsed-table cache, one entry per Project, keyed by the config file's stat identity
   * (`mtimeNs:ctimeNs:size:ino`, matching core's `dir-stamp` / `compactionReader` contract; a
   * fresh mtime is never cached as clean, see mtime-gate). A repeat read while the stat still
   * matches costs one stat and zero parses; a mismatch (external edit or same-mtime replacement)
   * or a service write (writeRaw deletes the entry) falls back to a full read.
   */
  private readonly cache = new Map<string, { stamp: string; table: RawTable }>();
  private readonly providerCredentialLocks = new Map<string, Promise<unknown>>();
  private connectBindings?: ConnectToolBindings;
  private modelApiKeyResolver:
    ((context: ModelRequestContext) => Promise<string | undefined>) | undefined;

  @Use() private readonly paths!: ProjectPaths;
  @Use() private readonly projects?: Projects;
  /** Optional for narrow service tests; the production Projects module always provides it. */
  @Use() private readonly promotions?: ModelPromotions;
  /** Optional for narrow service tests; the production Projects module always provides it. */
  @Use() private readonly offPeakSchedules?: ModelOffPeakSchedules;
  /** Optional for narrow service tests; OAuth refresh metadata lives in web.db, not TOML. */
  @Use() private readonly providerAuthTokens?: ModelProviderAuthTokens;
  /**
   * The one-time migrations ledger, for the migrations migrateStoredConfigs runs
   * (seeded-price-migration.ts, image-input-migration.ts, max-output-tokens-migration.ts).
   * Optional for narrow service tests, which then run none.
   */
  @Use() private readonly dataMigrations?: ProjectDataMigrations;
  @Use() private readonly clock?: Clock;
  private get root(): string {
    return this.paths.root;
  }

  private filePath(projectId: string): string {
    return projectConfigPath(this.root, projectId);
  }

  setModelApiKeyResolver(
    resolver: (context: ModelRequestContext) => Promise<string | undefined>,
  ): void {
    this.modelApiKeyResolver = resolver;
  }

  /**
   * Whether a probe of this draft may use the key the host manages for the row's group: the draft
   * neither names nor clears a key, and the group's key reaches the draft's base URL.
   */
  private draftUsesManagedKey(
    raw: RawTable,
    req: {
      provider: string;
      modelId: string;
      apiKey?: string;
      clearApiKey?: boolean;
      baseUrl?: string | null;
    },
  ): boolean {
    if (req.apiKey !== undefined || req.clearApiKey === true) return false;
    const entry = asArray(raw.models).find((m) => entryMatches(m, req.provider, req.modelId));
    const own = req.baseUrl === null ? undefined : (req.baseUrl ?? optStr(entry?.base_url));
    return groupKeyReaches(own, providerShapeOf(raw, req.provider)?.baseUrl);
  }

  private requestApiKeyResolver(
    projectId: string,
    provider: string,
    modelId: string,
    enabled = true,
  ): Pick<GenerativeModelConfig, "resolveApiKey"> | Record<string, never> {
    if (!enabled || this.modelApiKeyResolver === undefined) return {};
    return {
      resolveApiKey: () => this.modelApiKeyResolver!({ projectId, provider, modelId }),
    };
  }

  private async withProviderCredentialLock<T>(
    projectId: string,
    provider: string,
    task: () => Promise<T>,
  ): Promise<T> {
    const key = `${projectId}\0${provider}`;
    const previous = this.providerCredentialLocks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const current = previous.catch(() => undefined).then(() => gate);
    this.providerCredentialLocks.set(key, current);
    await previous.catch(() => undefined);
    try {
      return await task();
    } finally {
      release();
      if (this.providerCredentialLocks.get(key) === current)
        this.providerCredentialLocks.delete(key);
    }
  }

  /**
   * When the Project config (models/credentials) last changed: the config file's mtime as
   * ISO — an honest persistent source that survives server restarts (every models update
   * rewrites the file). undefined when the file doesn't exist yet.
   */
  private async configUpdatedAt(projectId: string): Promise<string | undefined> {
    try {
      const st = await fs.stat(this.filePath(projectId));
      return st.mtime.toISOString();
    } catch {
      return undefined;
    }
  }

  /** The file, or the initial values of a newly committed Project without a file. */
  async readRaw(projectId: string): Promise<RawTable> {
    return (await this.readTable(projectId)) ?? {};
  }

  /**
   * Reads every Project's config once through readTable, so what the server's read path writes
   * back — core's one-time migrations and the server's own (project-config-migrations.ts:
   * Penguin Go's pre-MMSP routes) — is on disk before anything else opens a file: core's loader,
   * which a Session created or resumed through the SDK reads with, runs none of the server's.
   * Called once as the App starts, before the schedulers. A file that does not parse is left for
   * the next read that needs it to report. Exists for the one-time migrations alone, so it goes
   * with them at the 0.3.0 release preparation
   * (changelog/0.2.17/2026-10-15-backward-compatibility.md).
   *
   * Each file read is then given the one-time migrations, each once per Project as the ledger
   * records it and all kept until 1.0, in this order: the seeded prices
   * (seeded-price-migration.ts), the image-input flags (image-input-migration.ts), the output
   * limits (max-output-tokens-migration.ts), a gateway's key stored without its address
   * (gateway-key-migration.ts) and, for a Project connected to Penguin Go, its
   * DeepSeek rows' off-peak schedules (penguin-go-off-peak-migration.ts). An unparseable file is
   * given none, and is tried again at the next start, as is one whose write fails. Each migration
   * reads the file again, since the one before it may have rewritten it, and fails on its own.
   */
  async migrateStoredConfigs(): Promise<void> {
    const schedules = this.offPeakSchedules;
    const migrations: {
      log: string;
      what: string;
      run: (deps: MaxOutputTokensMigrationDeps) => Promise<void> | void;
    }[] = [
      { log: "seeded-prices", what: "prices", run: migrateSeededPricesOnce },
      { log: "image-input", what: "image-input flags", run: migrateImageInputFlagsOnce },
      { log: "max-output-tokens", what: "output limits", run: migrateMaxOutputTokensOnce },
      { log: "gateway-keys", what: "gateway connections", run: migrateGatewayKeysOnce },
      // The schedules live in web.db, so the file is read and never written.
      ...(schedules === undefined
        ? []
        : [
            {
              log: "penguin-go-off-peak",
              what: "off-peak schedules",
              run: ({ ledger, projectId, table, clock }: MaxOutputTokensMigrationDeps) =>
                migratePenguinGoOffPeakOnce({ ledger, schedules, projectId, table, clock }),
            },
          ]),
    ];
    // The CLI Project can have committed before its first file was written.
    // listProjectDirs, by design, only finds Projects that already have a file.
    if (this.dataMigrations?.get(CLI_PRESETS, DEFAULT_PROJECT_ID)?.finishedAt === null) {
      try {
        await this.ensurePresetModels(DEFAULT_PROJECT_ID);
      } catch (err) {
        console.error("[project] CLI models not backfilled, the next start tries again:", err);
      }
    }
    for (const { id } of await listProjectDirs(this.root)) {
      try {
        await this.readTable(id);
      } catch {
        // An unparseable file: the read that needs it reports it, with its own context.
        continue;
      }
      if (this.dataMigrations === undefined) continue;
      for (const { log, what, run } of migrations) {
        try {
          await run({
            ledger: this.dataMigrations,
            projectId: id,
            // Read again: the migration before this one may have rewritten the file.
            table: await this.readTable(id),
            write: (next) => this.writeRaw(id, next),
            clock: this.clock ?? systemClock,
          });
        } catch (err) {
          console.error(
            `[${log}] ${id}: ${what} not migrated yet, the next start tries again: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    }
  }

  private missingTable(projectId: string): RawTable | null {
    this.cache.delete(projectId);
    // For a new Project the committed name and presets are usable before the first file.
    const name = this.projects?.findById(projectId)?.initialName;
    return name === undefined ? null : this.initialConfig(name);
  }

  /** mtime-gated read. Callers never mutate the shared cached table (see the class header). */
  private async readTable(projectId: string): Promise<RawTable | null> {
    const file = this.filePath(projectId);
    let stamp: string;
    let mtimeMs: number;
    try {
      const st = await fs.stat(file, { bigint: true });
      mtimeMs = Number(st.mtimeMs);
      stamp = `${st.mtimeNs}:${st.ctimeNs}:${st.size}:${st.ino}`;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      return this.missingTable(projectId);
    }
    const cached = this.cache.get(projectId);
    if (cached && cached.stamp === stamp) return cached.table;
    let raw: string;
    try {
      raw = await fs.readFile(file, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      return this.missingTable(projectId);
    }
    let table: RawTable;
    try {
      table = parseProjectConfigToml(raw, file);
    } catch (err) {
      throw err instanceof ProjectConfigSyntaxError ? unreadableConfig(err) : err;
    }
    // The one-time migrations, both run on every call (`||` would skip the second whenever the
    // first changed something): core's first (MMSP 0.5.0's client types, the group-level hoist),
    // then the server's, which needs the catalog (project-config-migrations.ts): Penguin Go's
    // pre-MMSP routes.
    const migrated = migrateProjectConfigTable(table);
    const routed = migratePenguinGoRoutes(table) > 0;
    if (migrated || routed) {
      // A file from before MMSP 0.5.0 or before group-level connections, or one with pre-MMSP
      // Penguin Go routes: rewritten once, before it is served; the next read parses the
      // rewritten file (writeRaw drops the cache). Every file writeRaw renders carries a
      // `[providers]` table, which is what keeps the key hoist from ever running on it again,
      // and none of those routes, so the next read migrates nothing. All of them go at the 0.3.0
      // release preparation.
      await this.writeRaw(projectId, table);
      return table;
    }
    if (cacheable(mtimeMs) !== -1) this.cache.set(projectId, { stamp, table });
    else this.cache.delete(projectId);
    return table;
  }

  /**
   * Typed view of the same cached table, narrowed by core. Without a file or a committed
   * initial config, the fallback is core's default config, which carries no models.
   * Serves the scheduler's model-ref validation (see schedule-store).
   */
  async loadConfig(projectId: string): Promise<ProjectConfig> {
    const table = await this.readTable(projectId);
    if (table === null) return defaultProjectConfig();
    return projectConfigFromTable(this.filePath(projectId), table);
  }

  /**
   * Writes the whole object to disk: the file inlines secrets like api_key, always
   * written with mode 0600, and replaced atomically so a crash mid-write cannot
   * truncate it — matching core's saveProjectConfig behavior.
   */
  async writeRaw(projectId: string, data: RawTable): Promise<void> {
    const file = this.filePath(projectId);
    await fs.mkdir(path.dirname(file), { recursive: true });
    // Rendering goes through core's single writer: paired references become inline
    // tables, models is placed last — matching the CLI's output format exactly
    // (the same file should never have two formats).
    await atomicWriteFile(file, renderProjectConfigToml(data), {
      mode: 0o600,
      followSymlinks: true,
    });
    // Every service write funnels through here: invalidate synchronously so the next
    // read re-parses (external writers are caught by readTable's stat instead).
    this.cache.delete(projectId);
  }

  /**
   * Initial config for a newly created Project: display name + the built-in catalog's seed
   * (presetProjectConfig: no default model — the user chooses one — each built-in group's
   * `[providers.<id>]` table —
   * endpoint and protocol — and all preset entries; an entry stores its catalog facts, plus a
   * protocol or endpoint only where it differs from its group's table — and no key). From here
   * on the file alone says where every request goes; the catalog is not read again when one is
   * built. Users only need to fill in an API key as needed, once per group (left blank on a
   * first-party vendor group, which names no base URL, MMSP's client reads the vendor's
   * environment variable).
   */
  private initialConfig(name: string): RawTable {
    const preset = presetProjectConfig();
    return {
      name,
      // The factory command-policy rules are seeded exactly like the model presets:
      // copied in at creation, owned by the project from then on — with the policy off.
      ...(preset.command_policy !== undefined ? { command_policy: preset.command_policy } : {}),
      ...(preset.providers !== undefined ? { providers: preset.providers } : {}),
      models: preset.models,
    };
  }

  async writeInitialConfig(projectId: string, name: string): Promise<void> {
    await this.writeRaw(projectId, this.initialConfig(name));
  }

  /**
   * A CLI Project without models gets the presets, keeping its own provider tables and
   * unrelated settings. Never replace models supplied by its owner.
   */
  async ensurePresetModels(projectId: string): Promise<void> {
    const raw = await this.readRaw(projectId);
    if (asArray(raw.models).length === 0) {
      const { providers, added } = presetAdditions(raw);
      // Stale pointers into an empty table cannot name a valid model.
      const { default_model: _default, vision_model: _vision, ...rest } = raw;
      await this.writeRaw(projectId, { ...rest, providers, models: added });
    }
    this.dataMigrations?.finish(
      CLI_PRESETS,
      projectId,
      (this.clock ?? systemClock).now().toISOString(),
    );
  }

  /**
   * Stores the built-in catalog's flat promotions for a Project just seeded with the preset
   * models: the file carries their list prices, and these fractions are the rest of what the
   * presets bill. The rows reference the Project's `projects` row (foreign keys are enforced),
   * so this runs once that row exists.
   */
  seedPresetPromotions(projectId: string): void {
    this.promotions?.replaceAll(projectId, presetPromotions());
    // The CLI's backfill and its prices must be decided by the same Project commit.
    if (projectId === DEFAULT_PROJECT_ID) {
      this.dataMigrations?.begin(
        CLI_PRESETS,
        projectId,
        (this.clock ?? systemClock).now().toISOString(),
      );
    }
  }

  /** Project display name (the toml's name; returns undefined if unset, the frontend falls back to displaying the id). */
  async getName(projectId: string): Promise<string | undefined> {
    const raw = await this.readRaw(projectId);
    return typeof raw.name === "string" ? raw.name : undefined;
  }

  /**
   * Rewrites the display name, preserving every other field (models, credentials, default
   * model): read-modify-write of the same toml, like ensurePresetModels. The id itself is
   * immutable — only this label changes.
   */
  async setName(projectId: string, name: string): Promise<void> {
    const raw = await this.readRaw(projectId);
    await this.writeRaw(projectId, { ...raw, name });
  }

  /** Paired reference of the default Model; returns undefined if unconfigured (or in the old string format). */
  async getDefaultModelRef(projectId: string): Promise<ModelRef | undefined> {
    const raw = await this.readRaw(projectId);
    return optRef(raw.default_model);
  }

  setConnectToolBindings(bindings: ConnectToolBindings): void {
    this.connectBindings = bindings;
  }

  /** Only the explicit acceptance of a connection offer may also bind tools. */
  async setDefaultModelRef(
    projectId: string,
    ref: ModelRefDto,
    useConnectDefaults = false,
  ): Promise<ModelRefDto> {
    return this.withProviderCredentialLock(projectId, MODELSCOPE_PROVIDER_ID, async () => {
      const raw = await this.readRaw(projectId);
      if (!asArray(raw.models).some((m) => entryMatches(m, ref.provider, ref.modelId))) {
        throw badRequest(
          `defaultModel must be included in models: ${showRef(ref.provider, ref.modelId)}.`,
        );
      }
      const next = { ...raw, default_model: { provider: ref.provider, model_id: ref.modelId } };
      if (useConnectDefaults) {
        const group = providerInfo(ref.provider);
        if (
          !group?.connectTools ||
          group.connectDefault !== ref.modelId ||
          !providerTableOf(raw)[ref.provider]?.api_key
        ) {
          throw badRequest("The model must be the connected group's recommended default.");
        }
        await this.writeWithConnectTools(
          projectId,
          next,
          ref.provider,
          group.connectTools,
          "switch",
        );
      } else {
        await this.writeRaw(projectId, next);
      }
      return { provider: ref.provider, modelId: ref.modelId };
    });
  }

  /** Evaluate the connection as it will be stored, including any protocol changes in this save. */
  private async writeWithConnectTools(
    projectId: string,
    next: RawTable,
    provider: string,
    defaults: Readonly<Record<string, string>>,
    mode: "fill" | "switch",
  ): Promise<void> {
    const tools = { ...asTable(next.tools) };
    const group = providerShapeOf(next, provider);
    const rows = asArray(next.models);
    let changed = false;
    for (const binding of this.connectBindings?.declared() ?? []) {
      const modelId = defaults[binding.key];
      if (typeof modelId !== "string") continue;
      // Only a confirmed switch may replace a choice. Keep the old binding if the target is absent or unsupported.
      if (mode === "fill" && Object.hasOwn(tools, binding.key)) continue;
      if (entryMatches(asTable(tools[binding.key]), provider, modelId)) continue;
      const row = rows.find((m) => entryMatches(m, provider, modelId));
      if (!row) continue;
      const { clientType, baseUrl } = effectiveConnection(
        ownConnection(row, provider, modelId),
        group,
      );
      if (
        !acceptsConnectTool(binding, {
          provider,
          modelId,
          ...(clientType !== undefined ? { clientType } : {}),
          ...(baseUrl !== undefined ? { baseUrl } : {}),
          ...(typeof row.vision === "boolean" ? { vision: row.vision } : {}),
        })
      )
        continue;
      tools[binding.key] = { provider, model_id: modelId };
      changed = true;
    }
    await this.writeRaw(projectId, changed ? { ...next, tools } : next);
    if (changed) this.connectBindings?.changed(projectId);
  }

  /** Seed only on a first group key. Switching away from another group needs confirmation. */
  private async writeConnection(
    projectId: string,
    before: RawTable,
    next: RawTable,
    provider: string,
    wroteKey?: boolean,
  ): Promise<DefaultModelOffer | undefined> {
    const { offer, seedTools } = defaultsForConnection(before, next, provider, wroteKey);
    if (seedTools) {
      const table = offer
        ? { ...next, default_model: { provider, model_id: offer.model.modelId } }
        : next;
      await this.writeWithConnectTools(projectId, table, provider, seedTools, "fill");
    } else {
      await this.writeRaw(projectId, next);
    }
    return offer;
  }

  async getToolModels(projectId: string): Promise<Record<string, ModelRefDto>> {
    return configuredToolModels(await this.readRaw(projectId));
  }

  /**
   * Binds one `[tools]` key, or with null unbinds it: read-modify-write of the same toml, under
   * the lock the whole-table PUT and "Restore defaults" take, so a binding saved beside them sees
   * their final rows. The model must be a configured row (400 otherwise); the key's grammar and
   * which models it accepts are the declaring plugin's (ToolModelBindings checks them first).
   */
  async setToolModel(
    projectId: string,
    key: string,
    model: ModelRefDto | null,
  ): Promise<Record<string, ModelRefDto>> {
    return this.withProviderCredentialLock(projectId, MODELSCOPE_PROVIDER_ID, async () => {
      const raw = await this.readRaw(projectId);
      if (
        model !== null &&
        !asArray(raw.models).some((m) => entryMatches(m, model.provider, model.modelId))
      ) {
        throw badRequest(
          `The model must be included in models: ${showRef(model.provider, model.modelId)}.`,
        );
      }
      const tools: RawTable = { ...asTable(raw.tools) };
      if (model === null) delete tools[key];
      else tools[key] = { provider: model.provider, model_id: model.modelId };
      const next: RawTable = { ...raw };
      if (Object.keys(tools).length > 0) next.tools = tools;
      else delete next.tools;
      await this.writeRaw(projectId, next);
      return configuredToolModels(next);
    });
  }

  /** The key the host resolves for one request to this model (the Sessions' resolver), if any. */
  async modelRequestApiKey(projectId: string, model: ModelRefDto): Promise<string | undefined> {
    return this.modelApiKeyResolver?.({
      projectId,
      provider: model.provider,
      modelId: model.modelId,
    });
  }

  /**
   * New-chat defaults (`[default_chat]`): read leniently — same tolerance as core's
   * loadProjectConfig (an invalid value drops that key; a missing block reads as empty). An
   * approval mode that cannot be read is served as `always-ask`, with the setting as written in
   * `approvalModeUnread`, and said in the log; so are the keys this version does not know
   * (`unknownKeys`). Members may read; only the fields present in the file appear in the DTO.
   */
  async getChatDefaults(projectId: string): Promise<ChatDefaultsDto> {
    const raw = await this.readRaw(projectId);
    const t = asTable(raw.default_chat);
    const agentId = optStr(t.agent_id);
    const workspace = optStr(t.workspace);
    const approval = readChatApprovalMode(raw.default_chat);
    reportUnreadApprovalMode(this.filePath(projectId), raw.default_chat);
    const unknownKeys = unknownBlockKeys("default_chat", raw.default_chat);
    reportUnknownBlockKeys(this.filePath(projectId), "default_chat", unknownKeys);
    const thinking = optStr(t.thinking_level);
    return {
      ...(agentId !== undefined ? { agentId } : {}),
      ...(workspace !== undefined ? { workspace } : {}),
      ...(approval.mode !== undefined ? { approvalMode: approval.mode } : {}),
      ...(approval.unread !== undefined ? { approvalModeUnread: approval.unread } : {}),
      ...(thinking !== undefined &&
      (DEFAULT_CHAT_THINKING_LEVELS as readonly string[]).includes(thinking)
        ? { thinkingLevel: thinking as ChatDefaultsDto["thinkingLevel"] }
        : {}),
      ...(unknownKeys.length > 0 ? { unknownKeys } : {}),
    };
  }

  /**
   * Replaces the whole `[default_chat]` block (declarative PUT: an omitted key clears it;
   * an empty request removes the block entirely, restoring the pre-existing behavior).
   * Field validation (enums / agent existence) happens at the route; this is a
   * read-modify-write like setName — every other field (models, credentials, name, the
   * default model) is preserved. Returns the stored block as re-read from disk.
   */
  async setChatDefaults(projectId: string, req: ChatDefaultsDto): Promise<ChatDefaultsDto> {
    const raw = await this.readRaw(projectId);
    const block: RawTable = {
      ...(req.agentId !== undefined ? { agent_id: req.agentId } : {}),
      ...(req.workspace !== undefined ? { workspace: req.workspace } : {}),
      ...(req.approvalMode !== undefined ? { approval_mode: req.approvalMode } : {}),
      ...(req.thinkingLevel !== undefined ? { thinking_level: req.thinkingLevel } : {}),
    };
    const next: RawTable = { ...raw };
    if (Object.keys(block).length > 0) next.default_chat = block;
    else delete next.default_chat;
    await this.writeRaw(projectId, next);
    return this.getChatDefaults(projectId);
  }

  /**
   * Sandbox command policy (`[command_policy]`): read leniently, mirroring core's
   * loadProjectConfig tolerance — an absent switch is off and one that is no boolean is on, a
   * rule without a pattern is left out, and an absent (or non-array) `rules` value serves the
   * factory set: a project from before the block was seeded reads as the defaults until its
   * first saved edit materializes them. `unread` names what could not be read. The factory set
   * also rides along as `defaultRules` for the settings UI's "restore defaults".
   */
  async getCommandPolicy(projectId: string): Promise<CommandPolicyDto> {
    const raw = await this.readRaw(projectId);
    // Core's shared narrowing + the single "absent = factory set" fallback: this GET can
    // never disagree with what the Environment snapshot will enforce.
    const { policy, unread } = readCommandPolicy(raw.command_policy);
    const unknownKeys = unknownBlockKeys("command_policy", raw.command_policy);
    return {
      enabled: policy?.enabled === true,
      rules: toCommandPolicyRuleDtos(effectiveCommandPolicyRules(policy)),
      defaultRules: toCommandPolicyRuleDtos(DEFAULT_COMMAND_POLICY_RULES),
      revision: revisionOf(raw.command_policy),
      ...(Object.keys(unread).length > 0 ? { unread } : {}),
      ...(unknownKeys.length > 0 ? { unknownKeys } : {}),
    };
  }

  /**
   * Replaces the `[command_policy]` block (declarative PUT, validated at the route). A PUT
   * always materializes the full rule list into the file — model-presets style: once
   * written, later factory changes never rewrite it — and always writes the master switch,
   * `enabled = true` or `false` (an omitted one is off), so a policy switched on stays on
   * whatever the rules are. Per rule it stores only what departs from the defaults (a rule's
   * `enabled = false`, a non-empty description, a rule's `action = "ask"`). A stored rule
   * without a pattern is not in the list a client was served, so it stays in the file
   * (withRulesLackingPattern) until a rule of its name is brought in. Read-modify-write
   * like setChatDefaults, preserving every other key. Returns the block as re-read.
   *
   * With `revision`, a block changed since it was served is refused (409): the list is made from
   * what the client read, so a rule written into the file meanwhile would go without a word.
   */
  async setCommandPolicy(
    projectId: string,
    req: {
      enabled?: boolean;
      rules: {
        name: string;
        pattern: string;
        description?: string;
        enabled?: boolean;
        action?: "deny" | "ask";
      }[];
      revision?: string;
    },
  ): Promise<CommandPolicyDto> {
    const raw = await this.readRaw(projectId);
    if (req.revision !== undefined && req.revision !== revisionOf(raw.command_policy)) {
      throw new HttpError(
        409,
        "command_policy_changed",
        "The command policy has changed since it was read. Nothing was written: read it again.",
      );
    }
    const block: RawTable = { enabled: req.enabled === true };
    const rules = req.rules.map((r) => ({
      name: r.name,
      pattern: r.pattern,
      ...(r.description !== undefined && r.description !== ""
        ? { description: r.description }
        : {}),
      ...(r.enabled === false ? { enabled: false } : {}),
      ...(r.action === "ask" ? { action: "ask" } : {}),
    }));
    block.rules = withRulesLackingPattern(raw.command_policy, rules);
    await this.writeRaw(projectId, { ...raw, command_policy: block });
    return this.getCommandPolicy(projectId);
  }

  /**
   * The `[plugins]` key this Project writes: the shared table and each machine's own, in the
   * file's order; both empty when it asks for none.
   */
  async getPluginTables(projectId: string): Promise<PluginTables> {
    return parsePluginTables((await this.readRaw(projectId)).plugins) ?? { all: {}, machines: {} };
  }

  /**
   * Replaces this Project's plugin tables (a declarative PUT, validated at the route).
   * Read-modify-write like setCommandPolicy, so every other key survives. An empty table is
   * written as an empty table rather than removed: "this Project asks for none" is a
   * decision, and a reader cannot tell it from "never configured" if the key vanishes.
   */
  async setPluginTables(projectId: string, tables: PluginTables): Promise<PluginTables> {
    const raw = await this.readRaw(projectId);
    await this.writeRaw(projectId, { ...raw, plugins: pluginTablesToToml(tables) });
    return this.getPluginTables(projectId);
  }

  /**
   * Pricing lookup for usage-recorder: the current pricing for this paired reference (undefined
   * if none -> cost is NULL). The file holds the list price; the tiers follow the platform's
   * stored schedule for the row, else the catalog's (tieredRates); a stored promotion takes its
   * fraction off both tiers, so a scheduled row on a promotion bills the two factors multiplied.
   * A pair the file no longer stores is uncosted, except a model that is or was the default of
   * new Projects: its usage keeps the catalog's price (retainedCatalogPricing), so deleting the
   * row — by hand or by "Restore defaults" — does not unprice that history.
   */
  async getPricing(
    projectId: string,
    provider: string,
    modelId: string,
  ): Promise<TieredRates | undefined> {
    const raw = await this.readRaw(projectId);
    const entry = asArray(raw.models).find((m) => entryMatches(m, provider, modelId));
    const rates = pricingDtoOf(
      entry === undefined ? retainedCatalogPricing(provider, modelId) : entry.pricing,
    );
    if (rates === undefined) return undefined;
    // A schedule is stored for a row the file holds; a deleted row's went with it.
    const platform =
      entry === undefined ? undefined : this.offPeakSchedules?.get(projectId, provider, modelId);
    const tiered = tieredRates(provider, modelId, rates, platform);
    const discount = this.promotions?.get(projectId, provider, modelId);
    if (discount === undefined) return tiered;
    return {
      peak: promotedRates(tiered.peak, discount),
      offPeak: promotedRates(tiered.offPeak, discount),
      ...(tiered.schedule !== undefined ? { schedule: tiered.schedule } : {}),
    };
  }

  detectVision(
    projectId: string,
    req: ModelVisionDetectRequest,
  ): Promise<ModelVisionDetectResponse> {
    return this.detectInput(projectId, req, "vision");
  }

  detectAudio(projectId: string, req: ModelAudioDetectRequest): Promise<ModelAudioDetectResponse> {
    return this.detectInput(projectId, req, "audio");
  }

  /** One billed completion on the draft connection. Neither probe writes the model settings. */
  private async detectInput(
    projectId: string,
    req: ModelVisionDetectRequest,
    input: "vision" | "audio",
  ): Promise<ModelVisionDetectResponse> {
    const raw = await this.readRaw(projectId);
    try {
      // Inside the try for the same reason as testModel: both MMSP's refusal of a keyless base
      // URL and the SDK's own missing-credential throw at construction must read as "probe
      // failed", not a 500.
      const { clientType, ...credential } = draftCredential(raw, req);
      const llm = new GenerativeModel({
        modelId: req.modelId,
        ...credential,
        ...this.requestApiKeyResolver(
          projectId,
          req.provider,
          req.modelId,
          this.draftUsesManagedKey(raw, req),
        ),
        ...(clientType ? { clientType } : {}),
        tools: [],
        // The lowest real level, not "none": several reasoning endpoints reject a request
        // that disables thinking outright, and a probe must not fail on the knob it sends.
        thinkingLevel: "low",
        ...probeThinkingGate(raw, req, clientType, credential.baseUrl),
        audioInput: input === "audio",
        maxTokens: 8,
        requestTimeoutMs: 20_000,
      });
      const gen = llm.streamGenerate({
        newMessages:
          input === "audio"
            ? [userText(AUDIO_PROBE_PROMPT), inlineData("user", AUDIO_PROBE_WAV, "audio/wav")]
            : [userText(VISION_PROBE_PROMPT), imageUrlMessage(VISION_PROBE_IMAGE)],
      });
      let sawContent = false;
      let answer = "";
      for (;;) {
        const step = await gen.next();
        if (step.done) {
          const outcome =
            input === "audio"
              ? classifyAudioProbe(step.value, answer)
              : classifyVisionProbe(step.value, sawContent);
          if (outcome !== "failed") return { outcome };
          if (step.value.status === "completed") {
            return { outcome, message: "The model did not identify the probe sound." };
          }
          return { outcome, message: outcomeDetail(step.value) };
        }
        if (input === "vision") {
          if (isProbeContent(step.value)) sawContent = true;
        } else {
          // Partial text is backfilled into complete records. Count it only once.
          const p = step.value.payload;
          if ("type" in p && p.type === "text") answer += p.text;
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const outcome =
        input === "audio"
          ? classifyAudioProbe({ status: "fatal", errorMessage: message }, "")
          : classifyVisionProbeError(err);
      if (outcome !== "failed") return { outcome };
      return { outcome, message: message.slice(0, MAX_FAILURE_DETAIL) };
    }
  }

  /**
   * One short completion on the Project's **default** model, for utility asks that belong to
   * no Session — today the English identifier a display name is translated into. Everything
   * comes from the stored default entry (credential, base URL, pinned protocol), and the
   * answer is the model's plain text. Nothing throws: no default model, no entry for it, a
   * construction that throws on a missing credential, a refusal, a timeout, or an answer with
   * no text all come back as `{ ok: false }` carrying the reason, which the caller records so
   * the errors panel can say why the ask produced nothing. Callers must still have a result
   * that works without it. The request is not metered — it carries no Session to attribute
   * it to.
   *
   * Thinking is off and the budget is the shared meta budget, for the same reason core's own
   * out-of-band requests set them that way: a reasoning model spends thinking out of
   * `maxTokens`, so a budget the size of the answer ends the request at `finish_reason=length`
   * with no text at all.
   */
  async completeOnce(projectId: string, prompt: string): Promise<UtilityCompletion> {
    const raw = await this.readRaw(projectId);
    const ref = optRef(raw.default_model);
    if (ref === undefined) {
      return { ok: false, cause: "no_model", error: "the Project names no default model" };
    }
    const entry = asArray(raw.models).find((m) => entryMatches(m, ref.provider, ref.model_id));
    if (entry === undefined) {
      return {
        ok: false,
        cause: "no_model",
        error: `the default model ${ref.provider}/${ref.model_id} has no entry in the Project config`,
      };
    }
    try {
      // Inside the try for the same reason as the probes: the SDK throws during
      // construction when a credential is missing, and that must read as a failure with a
      // reason rather than an exception out of a dialog's helper.
      const llm = new GenerativeModel({
        ...utilityCompletionConfig(ref.model_id, entry, providerTableOf(raw)[ref.provider]),
        ...this.requestApiKeyResolver(projectId, ref.provider, ref.model_id),
      });
      return await collectUtilityCompletion(
        llm.streamGenerate({ newMessages: [userText(prompt)] }),
      );
    } catch (err) {
      return {
        ok: false,
        cause: "failed",
        error: (err instanceof Error ? err.message : String(err)).slice(0, MAX_FAILURE_DETAIL),
      };
    }
  }

  /**
   * Model connectivity test: the model reference `(provider, modelId)` is submitted
   * as a pair in the request body; sends one minimal request using that model's
   * config (optionally overridden with an unsaved apiKey / baseUrl) — no tools, no
   * system prompt, thinking at the lowest level, a tiny output cap, 20s timeout —
   * just to see whether the endpoint answers. The model id sent to MMSP is
   * `modelId` itself (the upstream id verbatim; without a client_type, MMSP routes it
   * by the vendor family the id begins with).
   *
   * A reasoning-heavy model can spend the whole tiny output cap on thinking
   * (finish_reason=length with no text — MMSP raises EmptyResponseError,
   * collapsed to a malformed outcome): the endpoint demonstrably streamed model
   * output, which is everything a connectivity test proves, so that case counts as
   * ok too (see probeVerdict).
   *
   * Never throws: the LLM layer collapses auth/parameter/network errors into an
   * `LLMOutcome`, which is translated here into ok / message. Consumes very few
   * Tokens (single-digit output; speed mode spends up to its 64-token cap to have a
   * window worth timing), and writes no Trace and records no usage.
   */
  async testModel(
    projectId: string,
    req: ModelTestRequest,
    testRequestFor?: ModelTestRequestSource,
  ): Promise<ModelTestResponse> {
    const raw = await this.readRaw(projectId);
    // Testable even if the model isn't in the config yet (validate before saving when adding a custom model): in that case all parameters come from the request body.
    const entry = asArray(raw.models).find((m) => entryMatches(m, req.provider, req.modelId)) ?? {};
    // A tool model refuses the chat probe (a speech recognizer takes no text): the binding that
    // accepts it names what to send instead (ToolModelBindings.testRequest).
    const toolTest = await this.toolModelTest(projectId, raw, entry, req, testRequestFor);
    if (toolTest !== undefined) return toolTest;
    // Fast mode follows the form draft like baseUrl (the frontend always sends the current
    // toggle), falling back to the stored annotation: the probe then exercises exactly the
    // serving tier sessions would use, so a model rejecting fast_mode fails the test with
    // the actionable message before the config is saved.
    const fastMode = req.fastMode ?? entry.fast_mode === true;

    const startedAt = Date.now();
    try {
      // Credential resolution and construction must both be inside the try block: MMSP refuses
      // a keyless entry sent to a base URL other than its client's default endpoint (a gateway
      // row never borrows OPENAI_API_KEY / ANTHROPIC_API_KEY from the server environment — the
      // group speed test runs through here too), and the provider SDK can throw during
      // **client construction** itself when a credential is missing. The whole point of a
      // connectivity test is to collapse that kind of failure into `{ ok:false }`; outside
      // the try, a missing-key test would bubble up as a 500.
      //
      // Always tests against the **current form draft** (draftCredential): checking "clear"
      // means the row's saved key is not fallen back to, and an explicit null base URL means
      // the row has none of its own — either way the row then follows its group's connection,
      // else the client's defaults, exactly as it would once saved.
      const { clientType, ...credential } = draftCredential(raw, req);
      const llm = new GenerativeModel({
        modelId: req.modelId,
        ...credential,
        ...this.requestApiKeyResolver(
          projectId,
          req.provider,
          req.modelId,
          this.draftUsesManagedKey(raw, req),
        ),
        ...(clientType ? { clientType } : {}),
        ...(fastMode ? { fastMode: true } : {}),
        tools: [],
        // The lowest real level, not "none": several reasoning endpoints reject a request
        // that disables thinking outright, and a probe must not fail on the knob it sends.
        thinkingLevel: "low",
        ...probeThinkingGate(raw, req, clientType, credential.baseUrl),
        // Speed mode pairs a raised cap with a prompt that keeps generating (see
        // SPEED_PROBE_PROMPT), so the stream lasts long enough for TTFT/TPS to describe
        // decoding rather than one round trip; the plain connectivity test keeps the
        // single-digit-token budget.
        maxTokens: req.speed ? 64 : 16,
        requestTimeoutMs: 20_000,
      });
      const gen = llm.streamGenerate({
        newMessages: [userText(req.speed ? SPEED_PROBE_PROMPT : PROBE_PROMPT)],
      });
      let sawContent = false;
      let firstContentAt: number | null = null;
      let outputTokens = 0;
      for (;;) {
        const step = await gen.next();
        if (step.done) {
          const verdict = probeVerdict(step.value, sawContent);
          if (!verdict.ok) return verdict;
          const res: ModelTestResponse = { ok: true, latencyMs: Date.now() - startedAt };
          if (firstContentAt !== null) {
            res.ttftMs = firstContentAt - startedAt;
            // Output rate over the streaming window (first content -> stream end), dropped
            // when the sample is too small to mean anything (see probeTps): usage is only
            // reported on completed streams, so thinking-only malformed endings carry TTFT
            // but no rate, and so does a model that answers in a couple of tokens.
            const tps = probeTps(outputTokens, Date.now() - firstContentAt);
            if (tps !== undefined) res.tps = tps;
          }
          return res;
        }
        if (isProbeContent(step.value)) {
          sawContent = true;
          if (firstContentAt === null) firstContentAt = Date.now();
        }
        const p = step.value.payload as { type?: string; request?: { output?: number } };
        if (p.type === "token_usage" && typeof p.request?.output === "number") {
          outputTokens = p.request.output;
        }
      }
    } catch (err) {
      // Defensive: an unexpected exception during construction/iteration (the LLM layer promises not to throw; this is a fallback).
      return {
        ok: false,
        message: (err instanceof Error ? err.message : String(err)).slice(0, 300),
      };
    }
  }

  /**
   * The connection test of a model a binding names its own test request for, over the same draft
   * connection the chat probe reads (draftCredential, and the managed key unless the draft names
   * or clears one); undefined when no binding names one, and the chat probe is the test.
   */
  private async toolModelTest(
    projectId: string,
    raw: RawTable,
    entry: RawTable,
    req: ModelTestRequest,
    testRequestFor: ModelTestRequestSource | undefined,
  ): Promise<ModelTestResponse | undefined> {
    if (testRequestFor === undefined) return undefined;
    const credential = draftCredential(raw, req);
    const body = testRequestFor({
      provider: req.provider,
      modelId: req.modelId,
      ...(credential.clientType !== undefined ? { clientType: credential.clientType } : {}),
      ...(credential.baseUrl !== undefined ? { baseUrl: credential.baseUrl } : {}),
      ...(entry.vision === false ? { vision: false } : {}),
    });
    if (body === undefined) return undefined;
    try {
      const managedApiKey = this.draftUsesManagedKey(raw, req)
        ? await this.modelApiKeyResolver?.({
            projectId,
            provider: req.provider,
            modelId: req.modelId,
          })
        : undefined;
      return await testToolModel({
        provider: req.provider,
        modelId: req.modelId,
        credential,
        ...(managedApiKey !== undefined ? { managedApiKey } : {}),
        body,
      });
    } catch (err) {
      return {
        ok: false,
        message: (err instanceof Error ? err.message : String(err)).slice(0, 300),
      };
    }
  }

  /**
   * Protocol detection for a custom base URL (see services/protocol-detect.ts for the
   * probe order and classification). Credential resolution has four layers, in order:
   *   1. the request body's key (what the user just typed in the dialog);
   *   2. otherwise, when the optional paired reference names a stored entry and "clear"
   *      isn't checked, that entry's own saved key (the frontend only ever sees the mask);
   *   3. otherwise the group's key (`[providers.<id>]`) — for a row whose own key is absent
   *      or cleared, since that row then follows its group, and for a request naming the
   *      group alone (the group settings dialog has no model), unless "clear" is checked
   *      there, which clears the group key itself;
   *   4. otherwise the environment, per probe, as MMSP's client for that probe's protocol reads
   *      it (PRN-021): its variable only when the probed URL is that client's own default
   *      endpoint (envApiKeyForProtocol); anywhere else the probe goes out anonymously.
   * Layers 2 and 3 are read server-side only and never travel back to the browser.
   * Detection still runs with no credential at all: a protocol-shaped 401/403 proves the
   * route. Never throws on probe failures — every outcome is reported per probe.
   */
  async detectProtocol(
    projectId: string,
    req: ModelProtocolDetectRequest,
  ): Promise<ModelProtocolDetectResponse> {
    let apiKey = req.apiKey;
    if (apiKey === undefined && req.provider) {
      const raw = await this.readRaw(projectId);
      const group = providerTableOf(raw)[req.provider];
      if (req.modelId) {
        const entry = asArray(raw.models).find((m) =>
          entryMatches(m, req.provider as string, req.modelId as string),
        );
        // The key the row is used with — its own unless the clear box is ticked, else its
        // group's where the group reaches it (core's effectiveConnection decides both).
        // The base URL is the one probed, not the stored row's: a group's key is not sent where
        // the row, once saved with this draft, would not send it.
        const { apiKey: ownKey, ...own } = ownConnection(entry ?? {}, req.provider, req.modelId);
        const draft = { ...own, baseUrl: req.baseUrl };
        const effective = effectiveConnection(
          req.clearApiKey ? draft : { ...draft, apiKey: ownKey },
          providerConnectionShape(group),
        );
        apiKey = effective.apiKey;
      } else if (!req.clearApiKey) {
        apiKey = group?.api_key;
      }
    }
    return detectModelProtocol({
      baseUrl: req.baseUrl,
      ...(apiKey ? { apiKey } : {}),
    });
  }

  /**
   * Endpoint model listing for the add-group import (see EndpointModelListRequest). All
   * parameters come from the request — a group being created has no stored entry to fall
   * back to; with an omitted key, MMSP's client reads its variable only for its own default
   * endpoint and refuses any other URL (PRN-021), except an open MMSP server. Never
   * throws: SDK construction and request failures collapse into `{ ok:false, message }`, an MMSP
   * UnsupportedOperationError additionally sets `unsupported` so the dialog can point at
   * the manual path, and a listing that outlives LIST_MODELS_TIMEOUT_MS is reported as
   * timed out. Nothing cancels the request behind it: the race only stops waiting, and a
   * later rejection is already handled by the race itself. The listing is returned
   * verbatim; dedup against the config is the caller's policy, exactly like the probe
   * routes never write anything either.
   */
  async listEndpointModels(
    req: EndpointModelListRequest,
    listImpl: typeof coreListEndpointModels = coreListEndpointModels,
    timeoutMs: number = LIST_MODELS_TIMEOUT_MS,
  ): Promise<EndpointModelListResponse> {
    const clientType = canonicalClientType(req.clientType) ?? req.clientType;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const listing = listImpl({
        clientType,
        baseUrl: req.baseUrl,
        ...(req.apiKey ? { apiKey: req.apiKey } : {}),
      });
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("model listing timed out")), timeoutMs);
        timer.unref?.();
      });
      const models = await Promise.race([listing, timeout]);
      return { ok: true, models };
    } catch (err) {
      const unsupported = err instanceof Error && err.name === "UnsupportedOperationError";
      return {
        ok: false,
        ...(unsupported ? { unsupported: true } : {}),
        message: (err instanceof Error ? err.message : String(err)).slice(0, 300),
      };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  /**
   * GET models view: masks credentials (the groups' and the rows' own), flags the default
   * Model; the group is the entry's `provider` field. The built-in catalog labels a row it
   * knows (`displayName`, when the file stores none) and nothing else. `vision` is the TOML
   * annotation only — absent = supported (a new Project writes `false` where the catalog says
   * so); the catalog is not consulted. `pricing` is the file's list price, and a row with a
   * stored promotion reports its fraction as `discount`.
   *
   * Two layers of connection are reported: `providers` (each group's stored
   * `[providers.<id>]` values) and, per row, its own values (`clientType`, `credential`)
   * beside `effective` — what the row is actually used with after core's effectiveConnection
   * (row -> group -> none, per field; the file's values only), with where each value came
   * from. The environment fallback (`envKey`, `envKeyMasked`, an `env` key source) is the
   * variable MMSP's routed client reads for a row with no key in the file (PRN-021: only with
   * no base URL or the client's own default endpoint), named by the catalog's
   * modelEnvPreviewKey, which asks MMSP's credentials module.
   */
  async getModels(projectId: string): Promise<ModelsResponse> {
    const raw = await this.readRaw(projectId);
    const defaultRef = optRef(raw.default_model);
    const visionRef = optRef(raw.vision_model);
    const providers = providerTableOf(raw);
    const discounts = new Map(
      (this.promotions?.list(projectId) ?? []).map((p) => [
        refKey(p.provider, p.modelId),
        p.discount,
      ]),
    );
    const schedules = new Map(
      (this.offPeakSchedules?.list(projectId) ?? []).map((p) => [
        refKey(p.provider, p.modelId),
        p.schedule,
      ]),
    );
    const models: ModelInfo[] = asArray(raw.models)
      // An entry is valid only if both provider and model_id are strings (an entry in the old concatenated format lacks provider and is ignored).
      .filter((m) => typeof m.provider === "string" && typeof m.model_id === "string")
      .map((m) => {
        const provider = m.provider as string;
        const modelId = m.model_id as string;
        const pricingDto = pricingDtoOf(m.pricing);
        const discount = discounts.get(refKey(provider, modelId));
        const offPeak = schedules.get(refKey(provider, modelId));
        // Normalized on read: entries stored before AgentHub 0.4.2's openai -> openai-chat
        // rename report the canonical spelling without a disk rewrite (the next models PUT
        // persists it).
        const own = ownConnection(m, provider, modelId);
        const clientType = own.clientType;
        const cat = catalogEntryFor(provider, modelId);
        const credBaseUrl = own.baseUrl;
        const group = providers[provider];
        const groupShape = providerConnectionShape(group);
        const eff = effectiveConnection(own, groupShape);
        // The variable the row authenticates with when it has no key in the file — its own, or
        // its group's that reaches it — as MMSP's routed client decides (PRN-021): only with no
        // base URL or the client's own default endpoint. A row sent to any other base URL (a
        // gateway's, a vendor's second host, a proxy) gets no envKey: MMSP refuses it.
        const envKey = modelEnvPreviewKey(own, groupShape);
        // The file's annotation only: absent = supported, whatever the catalog says.
        const vision = typeof m.vision === "boolean" ? m.vision : undefined;
        // Output cap: TOML annotation only (user-owned; the built-in catalog never presets it).
        const maxTokens = optNum(m.max_tokens);
        // Fast mode: TOML annotation only (user-owned); only `true` is reported — absent = off.
        const fastMode = m.fast_mode === true ? true : undefined;
        // Thinking levels: MMSP's for the client and endpoint the row is actually used with, and
        // the row's own override narrowing what the pickers list (absent = the derived levels).
        const thinkingLevels = readThinkingOverride(m.thinking_levels);
        const mmspLevels = modelThinkingLevels(
          modelId,
          eff.clientType,
          eff.baseUrl,
          m.thinking_levels as unknown[] | undefined,
        );
        const offered =
          mmspLevels === undefined || mmspLevels.withheld === true
            ? []
            : offeredThinkingLevels(mmspLevels.derived, thinkingLevels);
        const audio =
          typeof m.audio_input === "boolean"
            ? m.audio_input
            : supportsChatAudio(modelId, eff.clientType, eff.baseUrl);
        // What the registry says goes in and comes out, for the lists that show it.
        const { input, output } = modelModalities(modelId, eff.clientType, eff.baseUrl);
        const maxOutputTokens = optNum(m.max_output_tokens);
        // Display name: the explicit TOML field (user-edited) takes priority, then the built-in
        // catalog's label (a name, never sent anywhere). An empty string is not the same as an
        // absent field — absent means "inherit whatever the catalog calls this model", empty
        // means the user cleared the name on a model the catalog does name, and inheriting
        // there would hand the name straight back.
        // The distinction is reported rather than flattened, because the whole table comes back
        // on the next PUT: a cleared name that arrived as "no name" would be written back as
        // "inherit" and undo itself. Clients render the empty string as the model id.
        const displayName =
          m.display_name === "" ? "" : (optStr(m.display_name) ?? cat?.displayName);
        // The row's own credential (its overrides of the group's): a credential block is
        // emitted if either api_key or base_url is present on the row itself.
        const apiKey = own.apiKey;
        const createdAt = optStr(m.created_at);
        // Masked env-fallback preview of that same variable (the dialog's hint reads the same
        // function). Presence is implied by the field, the plaintext never leaves the server,
        // and an empty variable counts as absent — it would not authenticate either. Read from
        // this process's env, which on the desktop already includes the imported login-shell
        // variables.
        const envValue = envKey !== undefined ? (process.env[envKey] ?? "") : "";
        const envKeyMasked = envValue !== "" ? maskApiKey(envValue) : undefined;
        const effective: ModelEffectiveConnection = {
          ...(eff.baseUrl !== undefined ? { baseUrl: eff.baseUrl } : {}),
          baseUrlSource: eff.baseUrlSource,
          ...(eff.clientType !== undefined ? { clientType: eff.clientType } : {}),
          clientTypeSource: eff.clientTypeSource,
          apiKeySource:
            eff.apiKeySource !== "none"
              ? eff.apiKeySource
              : envKeyMasked !== undefined
                ? "env"
                : "none",
          ...(eff.apiKey !== undefined
            ? { apiKeyMasked: maskApiKey(eff.apiKey) }
            : envKeyMasked !== undefined
              ? { apiKeyMasked: envKeyMasked }
              : {}),
        };
        const info: ModelInfo = {
          provider,
          modelId,
          ...(displayName !== undefined ? { displayName } : {}),
          ...(cat?.tool === true ? { chatEligible: false } : {}),
          isDefault:
            defaultRef !== undefined &&
            defaultRef.provider === provider &&
            defaultRef.model_id === modelId,
          ...(optNum(m.context_window) !== undefined
            ? { contextWindow: optNum(m.context_window)! }
            : {}),
          ...(clientType ? { clientType } : {}),
          ...(vision !== undefined ? { vision } : {}),
          ...(audio ? { audio } : {}),
          ...(input !== undefined && output !== undefined ? { modalities: { input, output } } : {}),
          ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
          ...(maxTokens !== undefined ? { maxTokens } : {}),
          ...(fastMode !== undefined ? { fastMode } : {}),
          ...(thinkingLevels !== undefined ? { thinkingLevels } : {}),
          ...(mmspLevels !== undefined
            ? {
                thinking: {
                  derived: mmspLevels.derived,
                  levels: offered,
                  appliesAs: mmspLevels.appliesAs,
                  ...(mmspLevels.defaultLevel !== undefined &&
                  offered.includes(mmspLevels.defaultLevel)
                    ? { defaultLevel: mmspLevels.defaultLevel }
                    : {}),
                  ...(mmspLevels.optIn !== undefined ? { optIn: mmspLevels.optIn } : {}),
                  ...(mmspLevels.withheld ? { withheld: true as const } : {}),
                },
              }
            : {}),
          ...(envKey ? { envKey } : {}),
          ...(envKeyMasked !== undefined ? { envKeyMasked } : {}),
          ...(pricingDto ? { pricing: pricingDto } : {}),
          ...(discount !== undefined ? { discount } : {}),
          ...(offPeak !== undefined ? { offPeak } : {}),
          ...(apiKey !== undefined || credBaseUrl !== undefined
            ? {
                credential: {
                  ...(apiKey !== undefined ? { apiKeyMasked: maskApiKey(apiKey) } : {}),
                  ...(credBaseUrl !== undefined ? { baseUrl: credBaseUrl } : {}),
                  ...(createdAt !== undefined ? { createdAt } : {}),
                },
              }
            : {}),
          effective,
        };
        return info;
      });
    const toDto = (ref: ModelRef): ModelRefDto => ({
      provider: ref.provider,
      modelId: ref.model_id,
    });
    const toolModels = configuredToolModels(raw);
    const updatedAt = await this.configUpdatedAt(projectId);
    return {
      ...(defaultRef !== undefined ? { defaultModel: toDto(defaultRef) } : {}),
      ...(visionRef !== undefined ? { visionModel: toDto(visionRef) } : {}),
      ...(Object.keys(toolModels).length > 0 ? { toolModels } : {}),
      ...(updatedAt !== undefined ? { updatedAt } : {}),
      providers: Object.fromEntries(
        Object.entries(providers).map(([id, connection]) => [id, providerDto(connection)]),
      ),
      models,
    };
  }

  /**
   * PUT replaces the whole models table: key =
   * `(provider, modelId)`; model entries that no longer appear are deleted along
   * with their inline credential; omitting apiKey keeps the existing value,
   * providing one overwrites it and records created_at, clearApiKey clears it;
   * baseUrl null clears it / omitted keeps it. A key change (either the group or
   * the upstream id changes) is migrated as a pair via `renamedFrom`: credential and
   * unknown fields migrate along with the base entry, and default/vision pointers
   * follow. Other extension fields in the toml (name, etc.) are preserved.
   *
   * Promotions (web.db) follow the new table once the file is written: a declared
   * `discount` is stored (null clears it); an omitted one keeps the stored promotion unless
   * the entry renames the row or changes its pricing; a row left out of the table takes its
   * promotion with it. A `discount` outside (0, 1) rejects the request before any write.
   *
   * An entry the request adds to a first-party vendor group under a model id MMSP cannot
   * route — judged on the protocol it would actually run on, its own or its group's — is
   * rejected as well (`model_not_routable`), and so is one it adds to a built-in group that
   * takes no hand-added models when it is not one of that group's presets
   * (`model_not_addable`); one already stored under that key is written as it stands. Both
   * name the entry in `details` (`provider`, `modelId`). See the loops below for why the two
   * differ. A Penguin Go row or group given a protocol other than MMSP, or the group's cleared,
   * is `penguin_go_protocol_fixed` unless that value is the one it already stores.
   *
   * `providers` changes the groups' connections, merged per group and per field like
   * `PUT /models/providers/:provider`; a group absent there keeps its table. Once the rows are
   * settled, a user-defined group with no row left loses its table too — that is how
   * deleting the group cleans up after it.
   */
  async updateModels(projectId: string, req: ModelsUpdateRequest): Promise<ModelsResponse> {
    return this.withProviderCredentialLock(projectId, MODELSCOPE_PROVIDER_ID, () =>
      this.updateModelsUnlocked(projectId, req),
    );
  }

  private async updateModelsUnlocked(
    projectId: string,
    req: ModelsUpdateRequest,
  ): Promise<ModelsResponse> {
    req.models.forEach((entry, i) => {
      const { discount } = entry;
      if (discount === undefined || discount === null) return;
      if (!(Number.isFinite(discount) && discount > 0 && discount < 1)) {
        throw badRequest(`models[${i}].discount must be null or a number above 0 and below 1.`);
      }
    });
    const raw = await this.readRaw(projectId);
    const prevModels = asArray(raw.models);

    // A group whose protocol is fixed (Penguin Go) takes that protocol on the group and its rows,
    // nothing else. What is stored passes unchanged, so a row moved to the user's own proxy on
    // another protocol before the rule round-trips; a row is judged against its own stored value
    // (the one it was renamed from inside its group), never another group's.
    for (const [provider, patch] of Object.entries(req.providers ?? {})) {
      checkGroupProtocol(raw, provider, patch.clientType);
    }
    for (const entry of req.models) {
      const from = entry.renamedFrom ?? entry;
      const prev =
        from.provider === entry.provider
          ? prevModels.find((m) => entryMatches(m, from.provider, from.modelId))
          : undefined;
      if (
        !fixedClientTypeRefuses(entry.provider, "row", entry.clientType, optStr(prev?.client_type))
      ) {
        continue;
      }
      throw protocolFixed(
        entry.provider,
        `Model ${showRef(entry.provider, entry.modelId)} cannot use client type ${JSON.stringify(entry.clientType)}`,
        { provider: entry.provider, modelId: entry.modelId },
      );
    }

    // The groups' connections first: the routability rule below judges a new row on the
    // protocol it would run on, which a group's client_type in this same request decides.
    let providersTable: RawTable = { ...asTable(raw.providers) };
    let clearModelScopeProviderAuthToken = false;
    for (const [provider, patch] of Object.entries(req.providers ?? {})) {
      const patched = patchProviderTable(
        patch.apiKey?.trim()
          ? providersToKey({ ...raw, providers: providersTable }, provider)
          : providersTable,
        provider,
        patch,
      );
      providersTable = patched.table;
      // A ModelScope key typed by hand replaces the authorized one, whose refresh token
      // would otherwise overwrite it on the next refresh.
      if (patched.keyChanged && provider === MODELSCOPE_PROVIDER_ID) {
        clearModelScopeProviderAuthToken = true;
      }
    }
    const nextProviders = parseProviderTable(providersTable) ?? {};

    // A vendor group decides no protocol: its entries persist no client_type, so MMSP places
    // each one by the vendor family its model id begins with (`gpt-`, `claude-`, `gemini-`,
    // `glm-`, `kimi-`, `deepseek-`, `minimax-`), and an id of no known family fails at request
    // time with a sentence listing client types the user never chose. Refused here, while the
    // request can still be sent somewhere that works.
    //
    // Only an entry this request introduces is judged. The models page replaces the whole
    // table on every save, so an id written before this rule existed would otherwise block
    // every later edit of every other row; such a row is left exactly as it is, and the page
    // marks it. A key change is a different entry — moving a model into a vendor group, or
    // renaming one inside it, is the act of writing it there — so it is judged like a new one.
    // The protocol judged is the effective one: a group whose `[providers.<id>]` table names a
    // protocol routes every id by it, whatever the id begins with.
    for (const entry of req.models) {
      const effectiveClientType = effectiveConnection(
        {
          provider: entry.provider,
          modelId: entry.modelId,
          clientType: canonicalClientType(entry.clientType),
        },
        providerConnectionShape(nextProviders[entry.provider]),
      ).clientType;
      if (!unroutableVendorModel(entry.provider, entry.modelId, effectiveClientType)) continue;
      if (prevModels.some((m) => entryMatches(m, entry.provider, entry.modelId))) continue;
      // `details` names the entry, so a caller that sends whole tables (a machine's config
      // sync) can drop that one row and send the rest.
      throw new HttpError(
        400,
        "model_not_routable",
        `Model ${showRef(entry.provider, entry.modelId)} cannot be routed: a vendor group routes a model by the vendor prefix its id begins with (gpt-, claude-, gemini-, glm-, kimi-, deepseek-, minimax-). Add it under a custom group, where its protocol can be picked or detected.`,
        undefined,
        { provider: entry.provider, modelId: entry.modelId },
      );
    }

    // Only custom, vLLM, OpenRouter, TokenDance, SiliconFlow, Atlas Cloud, Runcrate and
    // user-defined groups take models added by hand (core's isAddableGroup); every other
    // built-in group, the other gateways included, carries its catalog presets and the rows it
    // already stores. The same grandfathering as above: a stored row is written as it stands,
    // hand-added ones from before this rule included, and so is a row renamed inside its own
    // group. A row moved in from another group is being added here, and a preset is always
    // welcome back (the preset sync writes a deleted one again).
    for (const entry of req.models) {
      if (!unaddableModel(entry.provider, entry.modelId)) continue;
      if (prevModels.some((m) => entryMatches(m, entry.provider, entry.modelId))) continue;
      const from = entry.renamedFrom;
      if (
        from !== undefined &&
        from.provider === entry.provider &&
        prevModels.some((m) => entryMatches(m, from.provider, from.modelId))
      ) {
        continue;
      }
      const group = providerInfo(entry.provider)?.label ?? entry.provider;
      throw new HttpError(
        400,
        "model_not_addable",
        `Model ${showRef(entry.provider, entry.modelId)} cannot be added: the ${group} group carries its built-in models only. Add it under a custom group.`,
        undefined,
        { provider: entry.provider, modelId: entry.modelId },
      );
    }

    const seen = new Set<string>();
    const nextModels: RawTable[] = [];
    // Rename mapping (old reference key -> new reference): default model / vision model pointers follow a key change instead of being lost on a full table replacement.
    const renamed = new Map<string, ModelRefDto>();
    // Each row's promotion, settled against the stored set once the file is written.
    const promotionPlan: Array<{
      provider: string;
      modelId: string;
      declared: number | null | undefined;
      keep: boolean;
      /** The same row at the same price: what a platform schedule needs to survive the save. */
      samePrice: boolean;
    }> = [];
    for (const entry of req.models) {
      const key = refKey(entry.provider, entry.modelId);
      if (seen.has(key)) {
        throw badRequest(
          `models contains a duplicate model reference: ${showRef(entry.provider, entry.modelId)}.`,
        );
      }
      seen.add(key);
      const renamedFrom =
        entry.renamedFrom !== undefined &&
        !(
          entry.renamedFrom.provider === entry.provider &&
          entry.renamedFrom.modelId === entry.modelId
        )
          ? entry.renamedFrom
          : undefined;
      if (renamedFrom !== undefined) {
        renamed.set(refKey(renamedFrom.provider, renamedFrom.modelId), {
          provider: entry.provider,
          modelId: entry.modelId,
        });
      }

      // Model entry: uses the old entry (the entry for the original reference when
      // the key changed) as the base, preserving unknown fields and inline
      // credential; known fields are replaced wholesale per the request (omitted
      // means removed).
      const prevRef = entry.renamedFrom ?? { provider: entry.provider, modelId: entry.modelId };
      const stored = prevModels.find((m) => entryMatches(m, prevRef.provider, prevRef.modelId));
      const prev = stored ?? {};
      // An omitted promotion survives only on the row it was taken off, at the price it was
      // taken off: a renamed row is another row, and a changed price is not that price.
      const samePrice =
        renamedFrom === undefined && samePricing(entry.pricing, pricingDtoOf(prev.pricing));
      promotionPlan.push({
        provider: entry.provider,
        modelId: entry.modelId,
        declared: entry.discount,
        keep: entry.discount === undefined && samePrice,
        samePrice,
      });
      const next: RawTable = { ...prev, provider: entry.provider, model_id: entry.modelId };
      delete next.context_window;
      delete next.client_type;
      delete next.vision;
      delete next.max_tokens;
      delete next.fast_mode;
      delete next.thinking_levels;
      delete next.pricing;
      delete next.display_name;
      // Leftover key from the old concatenated format (request_model_id): defensively stripped, never written to disk again.
      delete next.request_model_id;

      // Display name: **only written to disk when it differs from the built-in
      // catalog (looked up by the paired reference)** — preset models keep the
      // config clean, only user-edited ones (including those not found in the
      // catalog) get written into the TOML.
      //
      // An ABSENT name and an EMPTY one are different requests, and a client that confuses
      // them destroys a name it never meant to touch: absent means "inherit whatever the
      // catalog calls this model" (nothing is written, so the read path falls back to the
      // catalog), empty means "the user cleared it".
      const catNew = catalogEntryFor(entry.provider, entry.modelId);
      if (entry.displayName && entry.displayName !== catNew?.displayName) {
        next.display_name = entry.displayName;
      } else if (entry.displayName === "" && catNew?.displayName !== undefined) {
        // Cleared on a model the catalog names. Writing nothing would leave the field absent,
        // which reads as "inherit" — so the name the user just deleted would come back on the
        // next load. The empty string is what records the deletion. Only reached for a catalog
        // model: a custom one has no name to inherit, so absence already says it.
        next.display_name = "";
      }
      if (entry.contextWindow !== undefined) next.context_window = entry.contextWindow;
      // Stored canonically: a client sending the deprecated "openai" alias persists
      // "openai-chat" (see canonicalClientType).
      if (entry.clientType) next.client_type = canonicalClientType(entry.clientType);
      // Treated as supported by default: only written to disk when explicitly annotated (both true/false are kept; false drives a frontend blocking hint).
      if (entry.vision !== undefined) next.vision = entry.vision;
      // Inherit-the-Agent-value by default: only written to disk when explicitly annotated (omitted on a full-table PUT = the annotation is cleared).
      if (entry.maxTokens !== undefined) next.max_tokens = entry.maxTokens;
      // Off by default: only `true` is written to disk (absent = off); omitted or false clears the annotation.
      if (entry.fastMode === true) next.fast_mode = true;
      // The pickers' override: written only where it names two levels or more (omitted clears it).
      const thinkingOverride = storedThinkingOverride(entry.thinkingLevels);
      if (thinkingOverride !== undefined) next.thinking_levels = thinkingOverride;
      if (entry.pricing !== undefined) next.pricing = pricingTableOf(entry.pricing);
      // The row's own credential — an override of its group's — added/removed on top of the
      // old value per the request (migrates automatically with the base entry when the key
      // changes). It never touches the group's key, nor the ModelScope group's authorization,
      // which belongs to the group key.
      if (entry.clearApiKey) {
        delete next.api_key;
        delete next.created_at;
      }
      if (entry.apiKey !== undefined) {
        next.api_key = entry.apiKey;
        next.created_at = new Date().toISOString();
      }
      if (entry.baseUrl === null) delete next.base_url;
      else if (entry.baseUrl !== undefined) next.base_url = entry.baseUrl;
      // Only a new model can declare support. Never copy the derived API badge back to disk.
      // A declaration for one route cannot authorize sending recordings to another.
      if (!stored && !catNew && entry.audioInput !== undefined) {
        next.audio_input = entry.audioInput;
      } else if (typeof prev.audio_input === "boolean") {
        const { provider, modelId } = entry;
        const before = effectiveConnection(
          ownConnection(prev, provider, modelId),
          providerShapeOf(raw, provider),
        );
        const after = effectiveConnection(
          ownConnection(next, provider, modelId),
          providerConnectionShape(nextProviders[provider]),
        );
        if (
          renamedFrom ||
          before.clientType !== after.clientType ||
          before.baseUrl !== after.baseUrl
        ) {
          delete next.audio_input;
        }
      }
      nextModels.push(next);
    }

    // A user-defined group exists by its rows: once none is left, its connection goes too.
    // Built-in groups keep theirs — the group is still on the page, and its key with it.
    for (const provider of Object.keys(providersTable)) {
      if (providerInfo(provider) !== undefined) continue;
      if (nextModels.some((m) => m.provider === provider)) continue;
      delete providersTable[provider];
    }

    // default_model: when provided it must be present in models; when omitted the previous value is kept (the pointer follows a key rename; if it was deleted, it's removed).
    let defaultModel: ModelRefDto | undefined;
    if (req.defaultModel !== undefined) {
      if (!seen.has(refKey(req.defaultModel.provider, req.defaultModel.modelId))) {
        throw badRequest(
          `defaultModel must be included in models: ${showRef(req.defaultModel.provider, req.defaultModel.modelId)}.`,
        );
      }
      defaultModel = req.defaultModel;
    } else {
      const prevRef = optRef(raw.default_model);
      if (prevRef !== undefined) {
        const prevKey = refKey(prevRef.provider, prevRef.model_id);
        const followed = renamed.get(prevKey) ?? {
          provider: prevRef.provider,
          modelId: prevRef.model_id,
        };
        if (seen.has(refKey(followed.provider, followed.modelId))) defaultModel = followed;
      }
    }

    // vision_model: same semantics as default_model; additionally must not be annotated vision=false (can't proxy-read images if unsupported).
    const targetOf = (ref: ModelRefDto) =>
      req.models.find((m) => m.provider === ref.provider && m.modelId === ref.modelId);
    let visionModel: ModelRefDto | undefined;
    if (req.visionModel === null) {
      // Cleared: no model reads images for another.
    } else if (req.visionModel !== undefined) {
      if (!seen.has(refKey(req.visionModel.provider, req.visionModel.modelId))) {
        throw badRequest(
          `visionModel must be included in models: ${showRef(req.visionModel.provider, req.visionModel.modelId)}.`,
        );
      }
      if (targetOf(req.visionModel)?.vision === false) {
        throw badRequest(
          `visionModel must not point to a model annotated as not supporting images: ${showRef(req.visionModel.provider, req.visionModel.modelId)}.`,
        );
      }
      visionModel = req.visionModel;
    } else {
      const prevRef = optRef(raw.vision_model);
      if (prevRef !== undefined) {
        const prevKey = refKey(prevRef.provider, prevRef.model_id);
        const followed = renamed.get(prevKey) ?? {
          provider: prevRef.provider,
          modelId: prevRef.model_id,
        };
        if (seen.has(refKey(followed.provider, followed.modelId))) {
          // The former vision model is now annotated as not supporting images: the annotation takes priority, and the pointer is dropped as invalid.
          if (targetOf(followed)?.vision !== false) visionModel = followed;
        }
      }
    }

    // [tools]: given, the table becomes exactly what was sent, every model in the table being
    // written; omitted, each stored binding follows a renamed model and goes with a removed one.
    const toolModels: Record<string, ModelRefDto> = {};
    if (req.toolModels !== undefined) {
      for (const [key, ref] of Object.entries(req.toolModels)) {
        if (!seen.has(refKey(ref.provider, ref.modelId))) {
          throw badRequest(
            `toolModels.${key} must be included in models: ${showRef(ref.provider, ref.modelId)}.`,
          );
        }
        toolModels[key] = ref;
      }
    } else {
      for (const [key, ref] of Object.entries(parseToolModelTable(raw.tools) ?? {})) {
        const followed = renamed.get(refKey(ref.provider, ref.model_id)) ?? {
          provider: ref.provider,
          modelId: ref.model_id,
        };
        if (seen.has(refKey(followed.provider, followed.modelId))) toolModels[key] = followed;
      }
    }

    const toRaw = (ref: ModelRefDto): RawTable => ({
      provider: ref.provider,
      model_id: ref.modelId,
    });
    const next: RawTable = { ...raw, providers: providersTable, models: nextModels };
    if (defaultModel !== undefined) next.default_model = toRaw(defaultModel);
    else delete next.default_model;
    if (visionModel !== undefined) next.vision_model = toRaw(visionModel);
    else delete next.vision_model;
    if (Object.keys(toolModels).length > 0) {
      next.tools = Object.fromEntries(
        Object.entries(toolModels).map(([key, ref]) => [key, toRaw(ref)]),
      );
    } else delete next.tools;
    const commit = async (): Promise<ModelsResponse> => {
      await this.writeRaw(projectId, next);
      if (this.promotions !== undefined) {
        const stored = new Map(
          this.promotions.list(projectId).map((p) => [refKey(p.provider, p.modelId), p.discount]),
        );
        const rows: ModelPromotion[] = [];
        for (const { provider, modelId, declared, keep } of promotionPlan) {
          const discount = keep ? stored.get(refKey(provider, modelId)) : declared;
          if (discount !== undefined && discount !== null)
            rows.push({ provider, modelId, discount });
        }
        // Built from the new table alone, so a dropped row's promotion is gone with it.
        this.promotions.replaceAll(projectId, rows);
      }
      if (this.offPeakSchedules !== undefined) {
        // A platform schedule is never declared by a save: it stays exactly where an omitted
        // promotion would (the same row, at the same price), since it describes the peak price
        // the platform synced, and a changed price is not that price.
        const stored = new Map(
          this.offPeakSchedules
            .list(projectId)
            .map((p) => [refKey(p.provider, p.modelId), p.schedule]),
        );
        const rows: ModelOffPeak[] = [];
        for (const { provider, modelId, samePrice } of promotionPlan) {
          const schedule = samePrice ? stored.get(refKey(provider, modelId)) : undefined;
          if (schedule !== undefined) rows.push({ provider, modelId, schedule });
        }
        this.offPeakSchedules.replaceAll(projectId, rows);
      }
      if (clearModelScopeProviderAuthToken) {
        this.providerAuthTokens?.delete(projectId, MODELSCOPE_PROVIDER_ID);
      }
      return this.getModels(projectId);
    };
    return commit();
  }

  /**
   * Changes one group's connection (`PUT /models/providers/:provider`): `[providers.<id>]`,
   * merged per field (see patchProviderTable). No row is touched: a model with its own base
   * URL, protocol or key keeps it. A ModelScope key set or cleared here is the user's own, so
   * the group's authorization (its refresh token) goes with the old one — "Disconnect" is
   * `{ clearApiKey: true }` here, and for ModelScope it ends the authorization too. A protocol
   * Penguin Go's fixed one does not allow is refused before anything is written
   * (checkGroupProtocol). Returns the models view as it now stands, with the default a group's
   * first key sets or offers.
   */
  async setProviderConnection(
    projectId: string,
    provider: string,
    patch: ProviderConnectionUpdate,
  ): Promise<ProviderConnectionResponse> {
    return this.withProviderCredentialLock(projectId, MODELSCOPE_PROVIDER_ID, async () => {
      const raw = await this.readRaw(projectId);
      checkGroupProtocol(raw, provider, patch.clientType);
      const { table, keyChanged } = patchProviderTable(
        patch.apiKey?.trim() ? providersToKey(raw, provider) : asTable(raw.providers),
        provider,
        patch,
      );
      const next = { ...raw, providers: table };
      const defaultOffer = await this.writeConnection(
        projectId,
        raw,
        next,
        provider,
        Boolean(patch.apiKey?.trim()),
      );
      if (keyChanged && provider === MODELSCOPE_PROVIDER_ID) {
        this.providerAuthTokens?.delete(projectId, MODELSCOPE_PROVIDER_ID);
      }
      const res = await this.getModels(projectId);
      return defaultOffer === undefined ? res : { ...res, defaultOffer };
    });
  }

  /**
   * Writes one API key as a group's key (`[providers.<id>].api_key` + `created_at`) — what
   * Enter key, the Connect flows and the ModelScope refresh all land on. No row is read or
   * replaced: a model with its own key keeps it (and keeps billing the account it was given),
   * and a caller that never saw the rest of the table cannot flatten it. A group with no rows
   * still takes the key.
   *
   * Returns how many of the group's rows now use it — the ones without a key of their own —
   * and the default a group's first key sets or offers.
   */
  async setGroupApiKey(
    projectId: string,
    provider: string,
    apiKey: string,
  ): Promise<GroupKeyApplied> {
    if (provider === MODELSCOPE_PROVIDER_ID) {
      return this.withProviderCredentialLock(projectId, provider, async () => {
        const written = await this.setGroupApiKeyUnlocked(projectId, provider, apiKey);
        // Written by hand: the authorization's refresh token belongs to the key it replaced.
        this.providerAuthTokens?.delete(projectId, MODELSCOPE_PROVIDER_ID);
        return written;
      });
    }
    return this.withProviderCredentialLock(projectId, MODELSCOPE_PROVIDER_ID, () =>
      this.setGroupApiKeyUnlocked(projectId, provider, apiKey),
    );
  }

  /**
   * setGroupApiKey plus the authorization's refresh material (web.db), in one critical
   * section with the other ModelScope writers. With `expectedRefreshToken` (a refresh), nothing
   * is written and 0 returned when the stored refresh token changed meanwhile — a newer
   * authorization won.
   */
  async setGroupApiKeyWithProviderAuthToken(
    projectId: string,
    provider: string,
    apiKey: string,
    token: Omit<ModelProviderAuthToken, "provider" | "updatedAt">,
    options: { expectedRefreshToken?: string } = {},
  ): Promise<number> {
    return this.withProviderCredentialLock(projectId, provider, async () => {
      if (options.expectedRefreshToken !== undefined) {
        const current = this.providerAuthTokens?.get(projectId, provider);
        if (current?.refreshToken !== options.expectedRefreshToken) return 0;
      }
      const { applied } = await this.setGroupApiKeyUnlocked(projectId, provider, apiKey);
      this.providerAuthTokens?.upsert(projectId, {
        provider,
        refreshToken: token.refreshToken,
        accessTokenExpiresAt: token.accessTokenExpiresAt,
      });
      return applied;
    });
  }

  private async setGroupApiKeyUnlocked(
    projectId: string,
    provider: string,
    apiKey: string,
  ): Promise<GroupKeyApplied> {
    const raw = await this.readRaw(projectId);
    const { table } = patchProviderTable(providersToKey(raw, provider), provider, { apiKey });
    const next = { ...raw, providers: table };
    const defaultOffer = await this.writeConnection(projectId, raw, next, provider);
    const applied = rowsFollowingGroupKey(raw, provider);
    return defaultOffer === undefined ? { applied } : { applied, defaultOffer };
  }

  /** A group's key (`[providers.<id>].api_key`), never a row's own; never sent over HTTP. */
  async getGroupApiKey(projectId: string, provider: string): Promise<string | undefined> {
    return providerTableOf(await this.readRaw(projectId))[provider]?.api_key;
  }

  /** One row's own key — its override of the group's — or undefined; never sent over HTTP. */
  async getModelApiKey(
    projectId: string,
    provider: string,
    modelId: string,
  ): Promise<string | undefined> {
    const raw = await this.readRaw(projectId);
    const entry = asArray(raw.models).find((m) => entryMatches(m, provider, modelId));
    const apiKey = entry === undefined ? undefined : optStr(entry.api_key);
    return apiKey?.trim() ? apiKey : undefined;
  }

  /**
   * Whether one row is called with its group's key: it has none of its own, and the group's
   * reaches it (core's groupKeyReaches). A row the file does not hold follows its group.
   */
  async usesGroupApiKey(projectId: string, provider: string, modelId: string): Promise<boolean> {
    const raw = await this.readRaw(projectId);
    const entry = asArray(raw.models).find((m) => entryMatches(m, provider, modelId));
    if (entry === undefined) return true;
    const { apiKey, baseUrl } = ownConnection(entry, provider, modelId);
    return !apiKey?.trim() && groupKeyReaches(baseUrl, providerShapeOf(raw, provider)?.baseUrl);
  }

  /**
   * The key a group's account balance is read with, and the address the group's requests take
   * that key to (providerRequestUrl): the balance reader asks the vendor only when that address
   * is the vendor's. The key is the group's, and never a row's own — a model keyed to another
   * account says nothing about this group's balance. Without a group key, it is the environment
   * variable the group's client reads for its base URL (the catalog's providerEnvFallbackKey):
   * no base URL, or that client's default endpoint. Only a first-party vendor group borrows one
   * (vendorClientType), so a gateway's variable (TokenDance's OPENAI_API_KEY, if a user clears
   * its base URL) never reaches its balance endpoint, and Penguin Go takes its key from the
   * config alone. Never returned to the browser.
   */
  async getGroupBalanceConnection(
    projectId: string,
    provider: string,
  ): Promise<GroupBalanceConnection> {
    const group = providerConnectionShape(providerTableOf(await this.readRaw(projectId))[provider]);
    const envKey =
      vendorClientType(provider) === undefined
        ? undefined
        : providerEnvFallbackKey(provider, group);
    const apiKey =
      group?.apiKey ??
      (envKey !== undefined ? process.env[envKey]?.trim() || undefined : undefined);
    const baseUrl = providerRequestUrl(provider, group, process.env);
    return {
      ...(apiKey !== undefined ? { apiKey } : {}),
      ...(baseUrl !== undefined ? { baseUrl } : {}),
    };
  }

  async getGroupBalanceKey(projectId: string, provider: string): Promise<string | undefined> {
    return (await this.getGroupBalanceConnection(projectId, provider)).apiKey;
  }

  /**
   * Penguin Go's catalog, merged into its group. A model the group lacks is added with the
   * platform's list price, context window, vision flag, display name and routing. New presets
   * on the built-in route take the lower of the catalog and
   * platform output limits when both are known.
   * Promotions live in web.db.
   * The protocol and endpoint are stored per field against the group's
   * `[providers.penguin-go]` table in the file (the built-in catalog is not consulted): a field
   * the table holds is followed, the row storing only where it differs from the platform's
   * group value (the relay URL every model shares); a field the table lacks is written on the
   * row in full. Existing advertised rows receive the platform's list price — its whole table,
   * modality tables and per-call price included, replacing the row's — promotion and off-peak
   * schedule (an ended promotion and a schedule no longer sent are cleared; both live in web.db);
   * all other metadata and rows absent from the response are kept. Go-managed routes switch to
   * MMSP, including model overrides; user-redirected endpoints retain their configuration.
   *
   * Authorization (`applyKeyToExisting`) also writes the delivered key once, as the group's
   * key (`[providers.penguin-go]`); new rows carry no key of their own and follow it.
   *
   * Returns how many rows were added, `updated` (price, promotion, schedule or route changed),
   * and `applied`: on authorization, how many of the group's rows now use the group key;
   * otherwise the rows added. An authorization that writes the group's first key reports the
   * default it sets or offers as `defaultOffer`. `unlisted` names
   * the group's built-in presets the table still lacks because the platform did not list them
   * (unlistedPresets), so the page can point at "Add new models" instead of saying nothing.
   */
  async mergePlatformModels(
    projectId: string,
    provider: string,
    catalog: PlatformModelCatalog,
    apiKey: string,
    applyKeyToExisting: boolean,
  ): Promise<PlatformModelApplyResult> {
    return this.withProviderCredentialLock(projectId, MODELSCOPE_PROVIDER_ID, () =>
      this.mergePlatformModelsUnlocked(projectId, provider, catalog, apiKey, applyKeyToExisting),
    );
  }

  private async mergePlatformModelsUnlocked(
    projectId: string,
    provider: string,
    catalog: PlatformModelCatalog,
    apiKey: string,
    applyKeyToExisting: boolean,
  ): Promise<PlatformModelApplyResult> {
    const before = await this.readRaw(projectId);
    const raw = structuredClone(before);
    const routesUpdated =
      provider === PENGUIN_GO_PROVIDER_ID && catalog.models.length > 0
        ? migratePenguinGoRoutes(raw, catalog.models[0]!.baseUrl)
        : 0;
    const previous = new Map(
      asArray(before.models)
        .filter((model) => model.provider === provider)
        .map((model) => [model.model_id, model]),
    );
    const advertised = new Map(catalog.models.map((model) => [model.modelId, model]));
    const storedPromotions = new Map(
      (this.promotions?.list(projectId) ?? [])
        .filter((promotion) => promotion.provider === provider)
        .map((promotion) => [promotion.modelId, promotion.discount]),
    );
    const storedSchedules = new Map(
      (this.offPeakSchedules?.list(projectId) ?? [])
        .filter((row) => row.provider === provider)
        .map((row) => [row.modelId, row.schedule]),
    );
    const changedIds = new Set<string>();
    let pricesChanged = false;
    const current = asArray(raw.models).map((model) => {
      if (model.provider !== provider || typeof model.model_id !== "string") return model;
      if (!sameValue(previous.get(model.model_id), model)) changedIds.add(model.model_id);
      const remote = advertised.get(model.model_id);
      if (remote === undefined) return model;
      const priceChanged = !platformPricingMatches(model.pricing, remote.pricing);
      const promotionChanged =
        this.promotions !== undefined && storedPromotions.get(model.model_id) !== remote.discount;
      const scheduleChanged =
        this.offPeakSchedules !== undefined &&
        !sameOffPeakSchedule(storedSchedules.get(model.model_id), remote.offPeak);
      if (priceChanged || promotionChanged || scheduleChanged) changedIds.add(model.model_id);
      if (!priceChanged) return model;
      pricesChanged = true;
      return { ...model, pricing: platformPricingTable(remote.pricing, model.pricing) };
    });
    const known = new Set(
      current.flatMap((model) =>
        model.provider === provider && typeof model.model_id === "string" ? [model.model_id] : [],
      ),
    );
    // Per field, as "Add new models" stores a catalog row against the file (presetAdditions):
    // where the group's table in the file HAS the field, a new row stores only its difference
    // from the platform's group value (the one endpoint or protocol every advertised model
    // shares — the relay URL), so a group the user pointed at a proxy takes the row along;
    // where the table LACKS it, the row stores the platform's full value, never falling to the
    // client's default with the group's key.
    const platformBaseUrl = sharedPlatformValue(
      catalog.models.map((m) => m.baseUrl),
      sameEndpoint,
    );
    const platformClientType = sharedPlatformValue(
      catalog.models.map((m) => m.clientType),
      sameClientType,
    );
    if (applyKeyToExisting) {
      // The delivered key is the platform's: a group new to the file starts on its endpoint.
      const providers = providersToKey(raw, provider);
      if (providers[provider] !== asTable(raw.providers)[provider]) {
        raw.providers = {
          ...providers,
          [provider]: {
            ...asTable(providers[provider]),
            ...(platformBaseUrl !== undefined ? { base_url: platformBaseUrl } : {}),
          },
        };
      }
    }
    const group = providerTableOf(raw)[provider];
    const added: RawTable[] = [];
    for (const model of catalog.models) {
      if (known.has(model.modelId)) continue;
      known.add(model.modelId);
      const preset = catalogEntryFor(provider, model.modelId);
      const onPresetEndpoint =
        preset?.baseUrl !== undefined &&
        sameEndpoint(model.baseUrl, preset.baseUrl) &&
        (group?.base_url === undefined || sameEndpoint(group.base_url, preset.baseUrl));
      const catalogLimit = onPresetEndpoint ? preset.maxOutputTokens : undefined;
      const maxOutputTokens =
        catalogLimit === undefined || model.maxOutputTokens === undefined
          ? (catalogLimit ?? model.maxOutputTokens)
          : Math.min(catalogLimit, model.maxOutputTokens);
      added.push({
        provider,
        model_id: model.modelId,
        display_name: model.displayName,
        context_window: model.contextWindow,
        ...(maxOutputTokens !== undefined ? { max_output_tokens: maxOutputTokens } : {}),
        vision: model.supportsVision,
        pricing: platformPricingTable(model.pricing),
        ...(group?.client_type === undefined ||
        platformClientType === undefined ||
        !sameClientType(model.clientType, platformClientType)
          ? { client_type: model.clientType }
          : {}),
        ...(group?.base_url === undefined ||
        platformBaseUrl === undefined ||
        !sameEndpoint(model.baseUrl, platformBaseUrl)
          ? { base_url: model.baseUrl }
          : {}),
      });
    }

    const nextModels = [...current, ...added];
    let defaultOffer: DefaultModelOffer | undefined;
    if (added.length > 0 || routesUpdated > 0 || pricesChanged || applyKeyToExisting) {
      const providers = applyKeyToExisting
        ? patchProviderTable(asTable(raw.providers), provider, { apiKey }).table
        : raw.providers;
      const next = {
        ...raw,
        ...(providers !== undefined ? { providers } : {}),
        models: nextModels,
      };
      defaultOffer = await this.writeConnection(projectId, before, next, provider);
    }
    // After the file write, so each promotion applies to the list price that was persisted.
    // A missing promotion clears the advertised row's old one; unadvertised rows are kept.
    const promoted = catalog.models.flatMap((model) =>
      model.discount !== undefined
        ? [{ provider, modelId: model.modelId, discount: model.discount }]
        : [],
    );
    if (
      this.promotions !== undefined &&
      catalog.models.some((model) => storedPromotions.get(model.modelId) !== model.discount)
    ) {
      const kept = this.promotions
        .list(projectId)
        .filter((p) => p.provider === provider && !advertised.has(p.modelId));
      this.promotions.replaceProvider(projectId, provider, [...kept, ...promoted]);
    }
    // Like the promotions: each advertised row takes the platform's schedule, or none when the
    // platform sends none; unadvertised rows keep theirs.
    if (
      this.offPeakSchedules !== undefined &&
      catalog.models.some(
        (model) => !sameOffPeakSchedule(storedSchedules.get(model.modelId), model.offPeak),
      )
    ) {
      const kept = this.offPeakSchedules
        .list(projectId)
        .filter((row) => row.provider === provider && !advertised.has(row.modelId));
      const scheduled = catalog.models.flatMap((model) =>
        model.offPeak !== undefined
          ? [{ provider, modelId: model.modelId, schedule: model.offPeak }]
          : [],
      );
      this.offPeakSchedules.replaceProvider(projectId, provider, [...kept, ...scheduled]);
    }
    const applied = applyKeyToExisting
      ? rowsFollowingGroupKey({ providers: raw.providers, models: nextModels }, provider)
      : added.length;
    const unlisted = unlistedPresets(provider, nextModels, advertised);
    return {
      added: added.length,
      updated: Math.max(routesUpdated, changedIds.size),
      applied,
      ...(unlisted.length > 0 ? { unlisted } : {}),
      ...(defaultOffer !== undefined ? { defaultOffer } : {}),
    };
  }

  /**
   * "Sync presets", in its two modes (`POST /models/sync-presets`):
   *
   * - `add`: the catalog's presets the table lacks — retired rows never — are appended, in
   *   catalog order, each stored against its group's table in the file field by field
   *   (presetAdditions), and their promotions are stored. A group the file has neither rows
   *   nor a table for gets the catalog's table. Nothing else moves: no existing row, group
   *   table, promotion, key or reference.
   * - `restore`: the model configuration becomes a new Project's (presetProjectConfig) and
   *   keeps only the API keys. The rows are the non-retired presets in catalog order, the
   *   built-in groups' tables the catalog's, and there is no default model and no vision model
   *   (a new Project's state: the first-run guide asks for a default again). Everything else goes: every row that is not a preset (the user's own,
   *   and those an older catalog added, retired rows included), every user-defined group,
   *   every override on a preset row, and every group setting the catalog does not write
   *   (custom's base URL included; vLLM's returns to the catalog's local address). Promotions
   *   become the catalog's.
   *
   *   Penguin Go gets no exception. Its rows beyond the presets, its promotions and its off-peak
   *   schedules came from the platform, which prices against its own list: keeping a promotion
   *   on a row whose price went back to the catalog's would bill a discount the platform never
   *   set on that price. So the group is reset like the others, and the platform's next sync
   *   (connect, or "Sync models") brings its models, promotions and schedules back under the
   *   key that is kept.
   *
   *   Keys stay where they were: a group's on its group, if the group is built-in; a row's on
   *   the same row, if that row is a preset. Then relocateSharedKeys runs over every row the
   *   file held, the deleted ones included, so a key a deleted row of a built-in group shares
   *   with the group's other keyed rows (or holds alone) moves to the group rather than going
   *   with the row. Keys on a user-defined group, on the user's models in custom or in a
   *   user-defined group, and differing keys on deleted rows go with them.
   *
   * Returns the models view with `added` (presets the file lacked) and `restored` (preset
   * rows the file held that changed; 0 for `add`). Nothing is written when nothing changes.
   */
  async syncPresets(projectId: string, mode: PresetSyncMode): Promise<PresetSyncResponse> {
    return this.withProviderCredentialLock(projectId, MODELSCOPE_PROVIDER_ID, () =>
      mode === "add" ? this.addPresets(projectId) : this.restorePresets(projectId),
    );
  }

  private async addPresets(projectId: string): Promise<PresetSyncResponse> {
    const raw = await this.readRaw(projectId);
    const { providers, added } = presetAdditions(raw);
    if (added.length > 0) {
      await this.writeRaw(projectId, {
        ...raw,
        providers,
        models: [...asArray(raw.models), ...added],
      });
      if (this.promotions !== undefined) {
        const addedRefs = new Set(added.map((m) => refKey(m.provider, m.model_id)));
        const isAdded = (p: { provider: string; modelId: string }) =>
          addedRefs.has(refKey(p.provider, p.modelId));
        this.promotions.replaceAll(projectId, [
          ...this.promotions.list(projectId).filter((p) => !isAdded(p)),
          ...presetPromotions().filter(isAdded),
        ]);
      }
    }
    return { ...(await this.getModels(projectId)), added: added.length, restored: 0 };
  }

  private async restorePresets(projectId: string): Promise<PresetSyncResponse> {
    const raw = await this.readRaw(projectId);
    const current = asArray(raw.models);
    const fresh = presetProjectConfig();
    const keyOf = (row: RawTable) => refKey(String(row.provider), String(row.model_id));
    const presetRefs = new Set(fresh.models.map((m) => refKey(m.provider, m.model_id)));

    // A built-in group is on the page whatever it holds, so its key stays on it; a
    // user-defined group exists by its rows, and goes with them.
    const tables: RawTable = { ...fresh.providers };
    for (const [id, value] of Object.entries(asTable(raw.providers))) {
      if (providerInfo(id) === undefined) continue;
      const key = storedKey(asTable(value));
      if (key !== undefined) tables[id] = { ...asTable(tables[id]), ...key };
    }
    const ownKeys = new Map(current.map((row) => [keyOf(row), storedKey(row)] as const));
    const kept = fresh.models.map((m): RawTable => ({
      ...m,
      ...ownKeys.get(refKey(m.provider, m.model_id)),
    }));
    const deleted = current.filter((row) => !presetRefs.has(keyOf(row)));
    const relocated = relocateSharedKeys(tables, [...kept, ...deleted]);
    const providers = relocated.providers;
    const nextModels = relocated.models.slice(0, kept.length);

    const stored = new Map(current.map((row) => [keyOf(row), row] as const));
    let added = 0;
    let restored = 0;
    for (const row of nextModels) {
      const before = stored.get(keyOf(row));
      if (before === undefined) added += 1;
      else if (!sameValue(before, row)) restored += 1;
    }

    const defaultModel = fresh.default_model;
    const next: RawTable = { ...raw, providers, models: nextModels };
    if (defaultModel !== undefined) next.default_model = defaultModel;
    else delete next.default_model;
    delete next.vision_model;
    delete next.tools;
    const changed =
      !sameValue(current, nextModels) ||
      !sameValue(asTable(raw.providers), providers) ||
      !sameValue(optRef(raw.default_model), defaultModel) ||
      raw.vision_model !== undefined ||
      raw.tools !== undefined;
    if (changed) await this.writeRaw(projectId, next);

    this.promotions?.replaceAll(projectId, presetPromotions());
    // Only a platform writes schedules, and the restored rows carry the catalog's prices: the
    // platform's next sync brings its schedules back with its prices.
    this.offPeakSchedules?.replaceAll(projectId, []);
    return { ...(await this.getModels(projectId)), added, restored };
  }
}

/**
 * Whether a streamed message carries genuine model content (thinking or text, partial delta
 * or complete backfill) — the probe's "the endpoint really answered" signal. Tool calls and
 * event messages don't count (the probe declares no tools).
 */
export function isProbeContent(msg: AmspRecord): boolean {
  const p = msg.payload as { type?: string; thinking?: string; text?: string };
  if (p.type === "partial_thinking" || p.type === "thinking") return Boolean(p.thinking);
  if (p.type === "partial_text" || p.type === "text") return Boolean(p.text);
  return false;
}

/**
 * Probe verdict from the terminal LLM outcome. `completed` always passes, and so does a
 * response cut off at its output cap (`output_truncated`: a whole response the probe's tiny
 * max_tokens cut off). A `malformed`
 * ending after genuine streamed content also passes: the typical case is a reasoning-heavy
 * model that spends the probe's tiny max_tokens entirely on thinking (finish_reason=length ->
 * MMSP's EmptyResponseError, a `retryable` outcome that still streamed content) — the
 * endpoint, credential, and model id all demonstrably work, which is what a connectivity
 * test measures. Everything else (fatal rejections, and retryable failures with nothing
 * received) fails with the outcome's message.
 */
export function probeVerdict(
  outcome: LLMOutcome,
  sawContent: boolean,
): { ok: true } | { ok: false; message: string } {
  // A response cut at the probe's tiny cap is a whole answer: the endpoint answered.
  if (outcome.status === "completed" || outcome.errorCode === "output_truncated") {
    return { ok: true };
  }
  if (outcome.status === "retryable" && sawContent) return { ok: true };
  return { ok: false, message: outcomeDetail(outcome) };
}

/**
 * Sample floors below which the streaming window says nothing about decoding rate. The
 * speed probe's 64-token cap clears both by a wide margin, so hitting a floor means the
 * model didn't really stream (a one-word answer, or usage that never arrived).
 */
const PROBE_TPS_MIN_TOKENS = 16;
const PROBE_TPS_MIN_WINDOW_MS = 100;

/**
 * Output rate (tokens/s) over the probe's streaming window (first content -> stream end),
 * rounded to 1dp; undefined when the sample is too small to be meaningful. A stream's
 * closing usage chunk costs a round trip on its own, so a two-token answer measures network
 * jitter and nothing else — 2 tokens in 30ms reads as 66.7 tok/s and the same model 30ms
 * later reads as 33.3, which the card badges would paint green vs yellow. Callers report
 * TTFT alone rather than a fabricated rate; a malformed ending carries no usage at all and
 * lands here as 0 tokens.
 */
export function probeTps(outputTokens: number, windowMs: number): number | undefined {
  if (outputTokens < PROBE_TPS_MIN_TOKENS || windowMs <= PROBE_TPS_MIN_WINDOW_MS) return undefined;
  return Math.round((outputTokens / (windowMs / 1000)) * 10) / 10;
}

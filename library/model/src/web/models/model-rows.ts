/** One model's row: read from the server's table, edited as text, written back. */

import type {
  CredentialInfo,
  ModelRefDto,
  ModelsResponse,
  ModelUpdateEntry,
  ModelThinkingDto,
  ProviderConnectionDto,
} from "@prismshadow/penguin-server/api";
import { Empty } from "@prismshadow/penguin-kit";
import { S, pickModalityPrices, sameModelRef } from "@prismshadow/penguin-web/internal";
import {
  catalogEntryFor,
  catalogGroupConnection,
  fastModeProtocol,
  unroutableVendorModel,
  type FastModeProtocol,
  type OffPeakDiscount,
} from "../../model-catalog/index";
import {
  DEFAULT_CUSTOM_CLIENT_TYPE,
  keylessFor,
  isCustomLikeGroup,
  isGenericProtocolClientType,
  protocolForPersist,
  type InheritedProtocol,
} from "./protocol-types";
import { groupKeyMissesRow, groupShape, inheritedConnection, rowKey } from "./connection";
import { type ModalityPriceInputs, type ModalityPrices } from "./model-modality-prices";

export type DialogAction =
  "save" | "setDefault" | "setVisionModel" | "use" | "stopUsing" | "remove";

/** A model's key in the page's own maps. */
export const refMapKey = (provider: string, modelId: string) => `${provider}\u0000${modelId}`;

/**
 * The protocol an entry keeps when it moves into `provider`: none where the group decides one
 * (`inherited`). A custom-like group keeps a generic one, and Custom with nothing to follow takes
 * Chat Completions over a vendor's own client.
 */
export function clientTypeAfterProviderChange(
  provider: string,
  current: string,
  inherited: InheritedProtocol = {},
): string {
  const generic = current.trim() !== "" && isGenericProtocolClientType(current);
  if (inherited.clientType?.trim()) return isCustomLikeGroup(provider) && generic ? current : "";
  if (provider !== "custom") return current;
  return generic ? current : "openai-chat";
}

/** Local edit state for one model row (string-typed for form use; parsed uniformly on save). */
export interface RowState {
  /** False for a tool model (GET /models): an image, speech or web model, never a chat candidate. */
  chatEligible?: boolean;
  /** The group; one the catalog doesn't know is a person's own and is kept as written. */
  provider: string;
  /** Upstream model id (i.e. the stored model_id, sent to MMSP verbatim). */
  modelId: string;
  /** As loaded; a different one now is a rename (`renamedFrom`). Null for a new model. */
  original: ModelRefDto | null;
  /** Absent inherits the catalog's name; empty is a name the person cleared (rowToEntry). */
  displayName?: string;
  /** Vision defaults to supported on saved rows. Only the add dialog edits input capabilities. */
  vision: boolean;
  /** Saved rows show the DTO's audio flag. On a new row, absent means off and untouched. */
  audioInput?: boolean;
  /** Environment variable name used as fallback when api_key is empty (given by the server based on catalog/protocol). */
  envKey?: string;
  /** Masked preview of the env-fallback value (only for a keyless row with no base URL anywhere; the plaintext never leaves the server). */
  envKeyMasked?: string;
  contextWindow: string;
  /** What goes in and comes out by MMSP's registry (read-only; ModelInfo.modalities). */
  modalities?: ModelsResponse["models"][number]["modalities"];
  /** The model's own output limit (read-only; ModelInfo.maxOutputTokens). */
  maxOutputTokens?: number;
  /** Per-model max output tokens ("" = inherit the Agent setting): caps output per request; user-only, never preset by the catalog. */
  maxTokens: string;
  /** The provider's faster, dearer tier; only a person turns it on. */
  fastMode: boolean;
  /** The levels the pickers list, at least two of `thinking.derived`; null lists them all. */
  thinkingLevels: ModelThinkingDto["derived"] | null;
  /** What the server derived for the row as saved (read-only); absent from an older server. */
  thinking?: ModelThinkingDto;
  /** Its own protocol; empty follows its group (connection.ts), or is routed by the id. */
  clientType: string;
  /** Price buckets in USD per million tokens: the list price, any promotion kept in `discount`. */
  cacheRead: string;
  cacheWrite: string;
  output: string;
  /** Prices beside the text ones (USD), carried through each save so that none is dropped. */
  modalityPrices?: ModalityPrices;
  /** The dialog's fields for them, in the display currency (set only while the dialog edits a row). */
  modalityInputs?: ModalityPriceInputs;
  /** The promotion running now, a fraction off the list price (0.5 is half price). */
  discount?: number;
  /** The platform's off-peak schedule (Penguin Go). */
  offPeak?: OffPeakDiscount;
  /** Its own; empty follows the group, else the client's default. */
  baseUrl: string;
  originalBaseUrl: string;
  /** Newly entered API key of the row's own; empty means keep the existing value. */
  apiKeyInput: string;
  clearApiKey: boolean;
  /** The row's OWN stored key (masked) and base URL; a group key is in the page's providers map. */
  credential?: CredentialInfo;
}

/** The row's current paired reference (the config's unique key). */
export function rowRef(row: Pick<RowState, "provider" | "modelId">): ModelRefDto {
  return { provider: row.provider, modelId: row.modelId };
}

/**
 * What the default and vision pointers name after a save. A renamed model takes its pointers along:
 * the server refuses one that names no row.
 */
export function nextPointers(args: {
  /** The paired reference being edited; null for a new model. */
  editing: ModelRefDto | null;
  /** The paired reference after saving (differing from editing in either field means a rename). */
  ref: ModelRefDto;
  action: DialogAction;
  defaultModel: ModelRefDto | undefined;
  visionModel: ModelRefDto | undefined;
}): { defaultModel: ModelRefDto | undefined; visionModel: ModelRefDto | undefined } {
  const { editing, ref, action, defaultModel, visionModel } = args;
  const isNew = editing === null;
  const renamedFrom = !isNew && !sameModelRef(editing, ref) ? editing : null;
  const follow = (p: ModelRefDto | undefined) => (sameModelRef(p, renamedFrom) ? ref : p);
  return {
    defaultModel:
      action === "setDefault"
        ? ref
        : // The first model added (when there was no previous default) is auto-set as default.
          isNew && !defaultModel
          ? ref
          : follow(defaultModel),
    visionModel: action === "setVisionModel" ? ref : follow(visionModel),
  };
}

/** Fields in the config dialog that can be highlighted red on error (keys match RowState field names, so they can be cleared per edit action). */
export type FieldErrors = Partial<
  Record<
    "modelId" | "baseUrl" | "contextWindow" | "maxTokens" | "cacheRead" | "cacheWrite" | "output",
    string
  >
>;

/** Match the catalog by the loaded identity. A custom model can belong to a vendor group. */
export function isPreset(row: RowState): boolean {
  return (
    row.original !== null &&
    catalogEntryFor(row.original.provider, row.original.modelId) !== undefined
  );
}

/**
 * The clients that speak OpenAI's protocol to whatever endpoint they are given. `openai-official`
 * is not one: it has OpenAI's own.
 */
export const OPENAI_COMPATIBLE_CLIENT_TYPES: ReadonlySet<string> = new Set([
  "openai",
  "openai-chat",
  "openai-responses",
  "openai-chat-vllm-adapter",
  "openai-embedding",
]);

/**
 * "custom" for an id its group cannot route (no vendor family MMSP knows, in a group that routes by
 * id), which belongs where a protocol can be picked; null when nothing is wrong. `clientType` is
 * the protocol the model is used with.
 */
export function unroutableFix(
  provider: string,
  modelId: string,
  clientType: string,
): "custom" | null {
  return unroutableVendorModel(provider, modelId, clientType) ? "custom" : null;
}

/**
 * Whether it has a key, or will have after this edit: its own, a typed one, its group's, or the
 * environment's.
 */
export function hasKey(row: RowState, group?: ProviderConnectionDto): boolean {
  return rowKey(row, group).source !== "none";
}

/**
 * Whether it can be used: it has a key, or its server is called without one at an address somebody
 * gave. A new Project's own address, this computer, says nothing until the provider has `answered`.
 */
export function canUse(row: RowState, group?: ProviderConnectionDto, answered = false): boolean {
  if (hasKey(row, group)) return true;
  const address = row.baseUrl.trim() || group?.baseUrl?.trim();
  return (
    !!address &&
    (answered || address !== catalogGroupConnection(row.provider)?.base_url) &&
    keylessFor(row.provider, row.modelId, row.clientType, row.baseUrl, groupShape(group))
  );
}

/** The mask of the key it is used with, wherever that comes from (keyStatusNote says where). */
export function keyStatusText(row: RowState, group?: ProviderConnectionDto): string {
  const key = rowKey(row, group);
  if (key.source === "none") return S.models.noKey;
  return key.masked ?? S.models.keyConfigured;
}

/** Where an inherited key comes from; nothing for the model's own. */
export function keyStatusNote(row: RowState, group?: ProviderConnectionDto): string | undefined {
  const { source } = rowKey(row, group);
  if (source === "provider") return S.models.keyFromGroup;
  if (source === "env") return S.models.readFromEnv;
  return undefined;
}

/** Its name, or its id: a cleared name is an empty string, which must not be quoted. */
export function modelLabelOf(displayName: string | undefined, modelId: string): string {
  return displayName?.trim() || modelId;
}

/** DTO -> row edit state (exported for unit tests): provider and modelId are both entry fields, never decomposed. */
export function toRow(m: ModelsResponse["models"][number]): RowState {
  const row: RowState = {
    provider: m.provider,
    modelId: m.modelId,
    original: { provider: m.provider, modelId: m.modelId },
    ...(m.chatEligible === false ? { chatEligible: false } : {}),
    vision: m.vision !== false,
    audioInput: m.audio === true,
    contextWindow: m.contextWindow !== undefined ? String(m.contextWindow) : "",
    maxTokens: m.maxTokens !== undefined ? String(m.maxTokens) : "",
    fastMode: m.fastMode === true,
    thinkingLevels: m.thinkingLevels ?? null,
    clientType: m.clientType ?? "",
    cacheRead: m.pricing ? String(m.pricing.cacheRead) : "",
    cacheWrite: m.pricing ? String(m.pricing.cacheWrite) : "",
    output: m.pricing ? String(m.pricing.output) : "",
    baseUrl: m.credential?.baseUrl ?? "",
    originalBaseUrl: m.credential?.baseUrl ?? "",
    apiKeyInput: "",
    clearApiKey: false,
  };
  if (m.displayName !== undefined) row.displayName = m.displayName;
  if (m.envKey !== undefined) row.envKey = m.envKey;
  if (m.envKeyMasked !== undefined) row.envKeyMasked = m.envKeyMasked;
  if (m.credential) row.credential = m.credential;
  if (m.discount !== undefined) row.discount = m.discount;
  if (m.thinking !== undefined) row.thinking = m.thinking;
  if (m.modalities !== undefined) row.modalities = m.modalities;
  if (m.maxOutputTokens !== undefined) row.maxOutputTokens = m.maxOutputTokens;
  if (m.pricing !== undefined) {
    const modalityPrices = pickModalityPrices(m.pricing);
    if (Object.keys(modalityPrices).length > 0) row.modalityPrices = modalityPrices;
  }
  if (m.offPeak !== undefined) row.offPeak = m.offPeak;
  return row;
}

/**
 * The variables the server saw a value for. Only these may be promised for a blank key: the page
 * can't tell any other from one that isn't set.
 */
export function detectedEnvKeys(rows: readonly RowState[]): Set<string> {
  const keys = new Set<string>();
  for (const row of rows) {
    if (row.envKeyMasked !== undefined && row.envKey !== undefined) keys.add(row.envKey);
  }
  return keys;
}

/**
 * Whether the dialog offers fast mode, and the protocol it would travel on: undefined where the
 * client refuses it. A row that has it stored keeps its switch, so that it can be turned off. A
 * custom-like draft without a protocol is read as the compatible client it will be saved on, not by
 * its id.
 */
export function fastModeState(
  row: Pick<RowState, "provider" | "modelId" | "clientType" | "baseUrl" | "fastMode">,
  inherited: {
    clientType?: string | undefined;
    baseUrl?: string | undefined;
  } = {},
): { protocol: FastModeProtocol | undefined; show: boolean } {
  const clientType =
    row.clientType.trim() ||
    inherited.clientType?.trim() ||
    (isCustomLikeGroup(row.provider) ? DEFAULT_CUSTOM_CLIENT_TYPE : "");
  const protocol = fastModeProtocol(
    row.modelId.trim(),
    clientType || undefined,
    row.baseUrl.trim() || inherited.baseUrl?.trim() || undefined,
  );
  return { protocol, show: protocol !== undefined || row.fastMode };
}

/**
 * What the blank key and URL fields say: that the group's setting covers them, that the environment
 * answers, that the group's key does not reach this address, that no key is needed, or that one is.
 */
export function connectionPlaceholders(
  draft: Pick<RowState, "provider" | "modelId" | "baseUrl" | "credential">,
  group: ProviderConnectionDto | undefined,
  {
    envKey,
    keyless = false,
    baseUrlRequired,
  }: { envKey?: string | undefined; keyless?: boolean; baseUrlRequired: boolean },
): { apiKey: string; baseUrl: string } {
  const inherited = inheritedConnection(draft.provider, draft.modelId, group, draft.baseUrl);
  const apiKey = draft.credential?.apiKeyMasked
    ? S.models.apiKeyKeepHint
    : inherited.apiKeySource === "provider"
      ? S.models.inheritFromGroup
      : envKey !== undefined
        ? S.models.apiKeyEnvHint(envKey)
        : groupKeyMissesRow(draft.baseUrl, group)
          ? S.models.keyNotReachedNote
          : keyless
            ? S.models.apiKeyKeylessHint
            : S.models.apiKeyEnterHint;
  const baseUrl =
    inherited.baseUrl !== undefined
      ? S.models.inheritFromGroup
      : baseUrlRequired
        ? S.models.baseUrlExample
        : S.models.baseUrlDefault;
  return { apiKey, baseUrl };
}

/** What the PUT sends of a row: only what it sets of its own. */
export function rowToEntry(row: RowState, group?: ProviderConnectionDto): ModelUpdateEntry {
  // provider and modelId are always submitted as separate fields ((provider, modelId) is the entry's unique key, no concatenation).
  const entry: ModelUpdateEntry = { provider: row.provider, modelId: row.modelId };
  // Rename (either provider or model_id changing is a key change): include the original paired reference so the server
  // migrates the credential and unknown fields (otherwise a full-table replace would drop them).
  if (row.original && !sameModelRef(row.original, rowRef(row))) {
    entry.renamedFrom = row.original;
  }
  // Empty means cleared and is sent; absent inherits the catalog's name and is not.
  if (row.displayName !== undefined) entry.displayName = row.displayName.trim();
  const cw = Number(row.contextWindow.trim());
  if (row.contextWindow.trim() && Number.isFinite(cw)) entry.contextWindow = cw;
  // Only the row's own protocol: a blank one follows the group. The exception is a custom-like
  // entry that would resolve to none, which could not start (see protocolForPersist); preset /
  // vendor rows keep "" so MMSP routes by the id's vendor family.
  const clientType = protocolForPersist(
    row.provider,
    row.clientType,
    inheritedConnection(row.provider, row.modelId, group),
  );
  if (clientType) entry.clientType = clientType;
  // Supported by default: submit false only when explicitly marked "unsupported" (preset vision models and checked custom models aren't persisted).
  if (!row.vision) entry.vision = false;
  // A full-table PUT must never turn a saved connection's reported capability into an override.
  if (row.original === null && row.audioInput !== undefined) entry.audioInput = row.audioInput;
  // Output cap ("" = inherit the Agent setting): submitted only when filled; omitting clears the stored annotation.
  const mt = Number(row.maxTokens.trim());
  if (row.maxTokens.trim() && Number.isFinite(mt) && mt > 0) entry.maxTokens = mt;
  // Off by default: submitted only when enabled (omitting clears the stored annotation; the server never persists false).
  if (row.fastMode) entry.fastMode = true;
  // No override travels as nothing (omitting clears the stored one).
  if (row.thinkingLevels !== null) entry.thinkingLevels = row.thinkingLevels;
  const cr = Number(row.cacheRead.trim());
  const cwr = Number(row.cacheWrite.trim());
  const out = Number(row.output.trim());
  if (
    row.cacheRead.trim() &&
    row.cacheWrite.trim() &&
    row.output.trim() &&
    Number.isFinite(cr) &&
    Number.isFinite(cwr) &&
    Number.isFinite(out)
  ) {
    entry.pricing = { cacheRead: cr, cacheWrite: cwr, output: out, ...row.modalityPrices };
  }
  // The promotion is never sent: the server keeps the stored one unless this entry renames
  // the row or changes its price.
  if (row.apiKeyInput.trim()) entry.apiKey = row.apiKeyInput.trim();
  if (row.clearApiKey) entry.clearApiKey = true;
  const baseUrl = row.baseUrl.trim();
  if (baseUrl !== row.originalBaseUrl) {
    // Submit only on change: non-empty overrides, empty explicitly sets null to clear.
    entry.baseUrl = baseUrl ? baseUrl : null;
  }
  return entry;
}

/** A draft as a save sends it, for telling a real edit from typing the stored value back. */
export const trimmedRow = (row: RowState): RowState =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      typeof value === "string" ? value.trim() : value,
    ]),
  ) as unknown as RowState;

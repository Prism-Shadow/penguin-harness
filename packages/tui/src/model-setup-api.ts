/**
 * Live server HTTP contract helpers, validation, host-isolation scope rules, reload-and-merge
 * `PUT /models` builders, and secret redaction for the TUI model setup wizard.
 *
 * All writes use existing `/api/projects/:projectId/models*` routes and prefer the narrow
 * `/models/providers/:provider` and `/models/default` endpoints whenever no row addition or
 * model-scoped credential change is required. When a whole-table `PUT /models` is needed, the
 * caller reloads fresh state right before saving and preserves every unrelated row, field,
 * masked credential, provider table, default/vision/tool binding, and promotion.
 */
import { CLIENT_CREDENTIALS } from "@prismshadow/mmsp/credentials";
import {
  canonicalClientType,
  effectiveConnection,
  groupKeyReaches,
  sameClientType,
  sameEndpoint,
} from "@prismshadow/penguin-core";
import type {
  ModelInfo,
  ModelPricingDto,
  ModelRefDto,
  ModelsResponse,
  ModelsUpdateRequest,
  ModelUpdateEntry,
  ProviderConnectionDto,
  ProviderConnectionResponse,
  ProviderConnectionUpdate,
} from "@prismshadow/penguin-server/api";
import { ApiError, isLoopbackUrl, type ServerClient } from "@prismshadow/penguin-server/cli";
import {
  catalogEntryFor,
  catalogGroupConnection,
  fixedClientType,
  isAddableGroup,
  MODEL_CATALOG,
  MODEL_PROVIDERS,
  modelCalledKeyless,
  modelEnvironment,
  providerInfo,
  unaddableModel,
  unroutableVendorModel,
  vendorClientType,
} from "@prismshadow/penguin-server/model-catalog";
import { modelReadiness } from "@prismshadow/penguin-cli-runtime/model-readiness";
import type { ModelSetupCopy, SetupAuthBadge } from "./model-setup-copy.js";

const enc = encodeURIComponent;

/** Same user-defined group name grammar enforced by `library/model/src/models-routes.ts`. */
export const USER_GROUP_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/** Maximum upstream model ID length enforced by `models-routes.ts`. */
export const MAX_MODEL_ID_LENGTH = 200;

/** C0 control characters and DEL forbidden in model IDs. */
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

/** C0, DEL, and C1 control characters forbidden in endpoint URLs and stripped before display. */
const URL_CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f]/;
const URL_CONTROL_CHARS_GLOBAL_RE = /[\u0000-\u001f\u007f-\u009f]/g;

/** Authority userinfo marker (`scheme://...@`) even when username/password parse empty. */
const AUTHORITY_USERINFO_RE = /^https?:\/\/[^/?#]*@/i;

/** URL token matcher for scrubbing credential-bearing URLs from untrusted error text. */
const INLINE_HTTP_URL_RE = /https?:\/\/[^\s"'<>]+/gi;

/** Context window written for newly added custom / user-group models (mirrors web custom-context.ts). */
export const CUSTOM_CONTEXT_DEFAULT = 1_000_000;

/** Conventional local Ollama endpoint and group name. */
export const LOCAL_OLLAMA_BASE_URL = "http://127.0.0.1:11434/v1";
export const LOCAL_OLLAMA_GROUP = "ollama";
/**
 * Conventional non-secret placeholder accepted by Ollama's OpenAI-compatible API and required by
 * MMSP's `openai-chat` client for custom base URLs (PRN-021, mirrors plugins/model-development ollama skill).
 */
export const LOCAL_OLLAMA_PLACEHOLDER_KEY = "ollama";

/** Generic protocol choices offered when adding a custom OpenAI-compatible endpoint. */
export const CUSTOM_PROTOCOL_CHOICES = [
  "openai-chat",
  "openai-responses",
  "ant-messages",
  "google-genai",
  "openai-chat-vllm-adapter",
  "mmsp",
] as const;

export type CustomProtocolChoice = (typeof CUSTOM_PROTOCOL_CHOICES)[number];

/** Scope of a credential change: provider group vs one specific model row. */
export type CredentialScopeKind = "provider" | "model";

export interface ResolvedCredentialScope {
  readonly kind: CredentialScopeKind;
  readonly provider: string;
  readonly modelId: string;
  readonly endpoint: string;
  readonly ownEndpoint: boolean;
}

/** Normalized `ModelsResponse` guaranteed to carry a non-null `providers` map. */
export function normalizeModelsResponse(res: ModelsResponse): ModelsResponse {
  return {
    ...res,
    providers: res.providers ?? {},
    models: Array.isArray(res.models) ? res.models : [],
  };
}

/** `GET /api/projects/:projectId/models` — reads the live Project model table (never external). */
export async function fetchProjectModels(
  client: ServerClient,
  projectId: string,
): Promise<ModelsResponse> {
  const res = await client.request<ModelsResponse>("GET", `/api/projects/${enc(projectId)}/models`);
  return normalizeModelsResponse(res);
}

/** Narrow write: `PUT /api/projects/:projectId/models/providers/:provider`. */
export async function saveProviderConnection(
  client: ServerClient,
  projectId: string,
  provider: string,
  patch: ProviderConnectionUpdate,
): Promise<ProviderConnectionResponse> {
  const res = await client.request<ProviderConnectionResponse>(
    "PUT",
    `/api/projects/${enc(projectId)}/models/providers/${enc(provider)}`,
    patch,
  );
  return {
    ...normalizeModelsResponse(res),
    ...(res.defaultOffer !== undefined ? { defaultOffer: res.defaultOffer } : {}),
  };
}

/** Narrow write: `PUT /api/projects/:projectId/models/default`. */
export async function saveDefaultModel(
  client: ServerClient,
  projectId: string,
  ref: ModelRefDto,
): Promise<ModelRefDto> {
  const res = await client.request<{ defaultModel: ModelRefDto }>(
    "PUT",
    `/api/projects/${enc(projectId)}/models/default`,
    { provider: ref.provider, modelId: ref.modelId },
  );
  return res.defaultModel;
}

/** Whole-table write: `PUT /api/projects/:projectId/models` (always called after a fresh reload). */
export async function saveProjectModels(
  client: ServerClient,
  projectId: string,
  body: ModelsUpdateRequest,
): Promise<ModelsResponse> {
  const res = await client.request<ModelsResponse>(
    "PUT",
    `/api/projects/${enc(projectId)}/models`,
    body,
  );
  return normalizeModelsResponse(res);
}

export type EndpointUrlIssue = "invalid" | "unsafe_url";

/**
 * Validates a user-supplied custom endpoint URL before displaying or persisting it.
 * Rejects control characters (including CR/LF/TAB/ESC/DEL/C1), embedded whitespace, non-http(s)
 * schemes, embedded URL userinfo (`username`/`password`/`@` in authority), query strings (`?`),
 * and hash fragments (`#`).
 */
export function validateEndpointUrl(
  value: string,
):
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly reason: EndpointUrlIssue } {
  if (URL_CONTROL_CHARS_RE.test(value)) {
    return { ok: false, reason: "unsafe_url" };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 2000 || /\s/.test(trimmed)) {
    return { ok: false, reason: "invalid" };
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    return { ok: false, reason: "invalid" };
  }
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.host.length === 0) {
      return { ok: false, reason: "invalid" };
    }
    if (
      parsed.username !== "" ||
      parsed.password !== "" ||
      AUTHORITY_USERINFO_RE.test(trimmed) ||
      parsed.search !== "" ||
      parsed.hash !== "" ||
      trimmed.includes("?") ||
      trimmed.includes("#")
    ) {
      return { ok: false, reason: "unsafe_url" };
    }
    return { ok: true, url: trimmed };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}

/** Whether `value` is a valid, credential-free absolute `http://` or `https://` endpoint URL. */
export function isValidHttpUrl(value: string): boolean {
  return validateEndpointUrl(value).ok;
}

/** Whether `value` is a valid, credential-free absolute http(s) URL pointing to a loopback host. */
export function isLoopbackHttpUrl(value: string): boolean {
  const checked = validateEndpointUrl(value);
  if (!checked.ok) return false;
  try {
    return isLoopbackUrl(new URL(checked.url));
  } catch {
    return false;
  }
}

/**
 * Strips embedded userinfo (`user:pass@`), query strings (`?...`), hash fragments (`#...`),
 * and control characters from a URL before displaying it in pickers, subtitles, or notices.
 */
export function redactUrlForDisplay(value: string): string {
  const cleaned = value.replace(URL_CONTROL_CHARS_GLOBAL_RE, "").trim();
  if (cleaned.length === 0) return "";
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      const hasAuthOrQuery =
        parsed.username !== "" ||
        parsed.password !== "" ||
        AUTHORITY_USERINFO_RE.test(cleaned) ||
        parsed.search !== "" ||
        parsed.hash !== "" ||
        cleaned.includes("?") ||
        cleaned.includes("#");
      if (!hasAuthOrQuery) {
        return cleaned;
      }
      const path = parsed.pathname === "/" ? "" : parsed.pathname;
      return `${parsed.protocol}//${parsed.host}${path}`;
    }
  } catch {
    // Fall through to string-level stripping for malformed stored URLs.
  }
  const withoutQueryOrHash = cleaned.replace(/[?#].*$/, "");
  return withoutQueryOrHash.replace(/^([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)?[^/]*@/, "$1");
}

/** Extracts non-trivial credential-like parts from a rejected URL for defense-in-depth redaction. */
export function extractUrlCredentialParts(raw: string): string[] {
  const out = new Set<string>();
  const trimmed = raw.trim();
  if (trimmed.length >= 4) out.add(trimmed);
  try {
    const parsed = new URL(trimmed.replace(URL_CONTROL_CHARS_GLOBAL_RE, ""));
    for (const part of [parsed.username, parsed.password]) {
      if (part.length >= 4) out.add(part);
      try {
        const decoded = decodeURIComponent(part);
        if (decoded.length >= 4) out.add(decoded);
      } catch {
        // Ignore malformed percent-encoding.
      }
    }
    for (const [, val] of parsed.searchParams.entries()) {
      if (val.length >= 4) out.add(val);
    }
    const hashBody = parsed.hash.replace(/^#/, "");
    if (hashBody.length >= 4) out.add(hashBody);
  } catch {
    // Best-effort only; full trimmed input is already captured.
  }
  return [...out];
}

function redactUrlsInText(text: string): string {
  if (!text) return text;
  return text.replace(INLINE_HTTP_URL_RE, (match) => redactUrlForDisplay(match));
}

/** Returns `scheme://host[:port]` for a valid HTTP(S) URL, or undefined. */
export function urlOrigin(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
    return `${u.protocol}//${u.host}`;
  } catch {
    return undefined;
  }
}

/** Whether two HTTP(S) URLs share the same origin (scheme + host + port). */
export function sameUrlOrigin(a: string | undefined, b: string | undefined): boolean {
  const oa = urlOrigin(a);
  const ob = urlOrigin(b);
  return oa !== undefined && oa === ob;
}

/**
 * Exact endpoint equality for concurrent drift detection: clean HTTP(S) URLs compare via
 * `sameEndpoint` (case-insensitive origin + path without trailing slash), while any URL carrying
 * preexisting query/auth/malformed text requires an exact trimmed string match.
 */
export function sameResolvedEndpoint(a: string | undefined, b: string | undefined): boolean {
  const ta = a?.trim() || undefined;
  const tb = b?.trim() || undefined;
  if (ta === undefined && tb === undefined) return true;
  if (ta === undefined || tb === undefined) return false;
  if (ta === tb) return true;
  if (!isValidHttpUrl(ta) || !isValidHttpUrl(tb)) return false;
  return sameEndpoint(ta, tb);
}

/** Format server origin with local/remote indicator shown before secrets and saves. */
export function formatServerOrigin(client: ServerClient, copy: ModelSetupCopy): string {
  const tag = client.conn.loopback ? copy.originLocal : copy.originRemote;
  return `${redactUrlForDisplay(client.conn.baseUrl)} (${tag})`;
}

/** Human-readable provider display name, falling back to raw provider id. */
export function providerDisplayName(providerId: string): string {
  return providerInfo(providerId)?.label ?? providerId;
}

/** Format paired model label (`provider/modelId`). */
export function formatSetupModelLabel(ref: ModelRefDto): string {
  return `${ref.provider}/${ref.modelId}`;
}

/** Format exact scope string (`Project <id> / <provider> group` or `model <ref> only`). */
export function formatScopeLabel(
  projectId: string,
  scope: Pick<ResolvedCredentialScope, "kind" | "provider" | "modelId">,
  copy: ModelSetupCopy,
): string {
  return scope.kind === "provider"
    ? copy.scopeProvider(projectId, providerDisplayName(scope.provider))
    : copy.scopeModel(projectId, formatSetupModelLabel(scope));
}

/** Validate an upstream model ID before sending to the server. */
export function validateModelId(raw: string):
  | { readonly ok: true; readonly modelId: string }
  | {
      readonly ok: false;
      readonly reason: "empty" | "too_long" | "control_chars";
    } {
  const modelId = raw.trim();
  if (modelId.length === 0) return { ok: false, reason: "empty" };
  if (modelId.length > MAX_MODEL_ID_LENGTH) return { ok: false, reason: "too_long" };
  if (CONTROL_CHARS_RE.test(modelId)) return { ok: false, reason: "control_chars" };
  return { ok: true, modelId };
}

export type GroupNameValidation =
  | { readonly ok: true; readonly groupName: string; readonly scope: CredentialScopeKind }
  | { readonly ok: false; readonly reason: "invalid" }
  | { readonly ok: false; readonly reason: "builtin"; readonly groupName: string }
  | {
      readonly ok: false;
      readonly reason: "origin_conflict";
      readonly groupName: string;
      readonly existingUrl: string;
    };

/**
 * Validates a provider group name for a custom endpoint and enforces host isolation:
 * - Built-in providers other than `"custom"` cannot be hijacked by the custom-endpoint flow.
 * - `"custom"` ALWAYS uses `"model"` scope so unrelated rows in `custom` (e.g. `Atria-Dawn` or
 *   another endpoint) never share or receive credentials for a different host.
 * - An existing user-defined group whose stored `baseUrl` points at another origin is refused so
 *   we never overwrite an existing group's endpoint or send secrets to the wrong host.
 */
export function validateCustomGroupName(
  rawName: string,
  models: ModelsResponse,
  endpointUrl: string,
): GroupNameValidation {
  const groupName = rawName.trim().toLowerCase();
  if (!USER_GROUP_NAME_RE.test(groupName)) {
    return { ok: false, reason: "invalid" };
  }
  if (groupName === "custom") {
    return { ok: true, groupName: "custom", scope: "model" };
  }
  if (providerInfo(groupName) !== undefined) {
    return { ok: false, reason: "builtin", groupName };
  }
  const existingGroup = models.providers[groupName];
  if (existingGroup?.baseUrl && !sameEndpoint(existingGroup.baseUrl, endpointUrl)) {
    return {
      ok: false,
      reason: "origin_conflict",
      groupName,
      existingUrl: redactUrlForDisplay(existingGroup.baseUrl),
    };
  }
  // A user group that already stores a key without a baseUrl cannot safely be bound to a new
  // host (doing so would silently reuse or overwrite credentials issued for another endpoint).
  if (existingGroup?.baseUrl === undefined && existingGroup?.apiKeyMasked) {
    return {
      ok: false,
      reason: "origin_conflict",
      groupName,
      existingUrl: groupName,
    };
  }
  // If rows already exist in this user group without a group baseUrl, writing a group baseUrl/key
  // would either redirect rows that had no own baseUrl or clash with rows on another endpoint.
  const existingRows = models.models.filter((m) => m.provider === groupName);
  if (existingGroup?.baseUrl === undefined && existingRows.length > 0) {
    const conflictingRow = existingRows.find(
      (r) => !r.credential?.baseUrl || !sameEndpoint(r.credential.baseUrl, endpointUrl),
    );
    if (conflictingRow !== undefined) {
      const rawExistingUrl =
        conflictingRow.credential?.baseUrl ?? conflictingRow.effective?.baseUrl;
      return {
        ok: false,
        reason: "origin_conflict",
        groupName,
        existingUrl: rawExistingUrl ? redactUrlForDisplay(rawExistingUrl) : groupName,
      };
    }
  }
  return { ok: true, groupName, scope: "provider" };
}

/** Suggest a clean user-defined group name from an endpoint URL, falling back to `"custom"`. */
export function suggestGroupNameFromUrl(endpointUrl: string, models: ModelsResponse): string {
  try {
    const host = new URL(endpointUrl.trim()).hostname.toLowerCase();
    const parts = host.split(".").filter(Boolean);
    let candidate = "";
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
      candidate = "local-openai";
    } else {
      const stripped =
        parts[0] === "api" || parts[0] === "llm" || parts[0] === "gateway"
          ? (parts[1] ?? parts[0] ?? "")
          : (parts[0] ?? "");
      candidate = stripped
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 32);
    }
    if (
      candidate.length > 0 &&
      USER_GROUP_NAME_RE.test(candidate) &&
      providerInfo(candidate) === undefined
    ) {
      const check = validateCustomGroupName(candidate, models, endpointUrl);
      if (check.ok) return check.groupName;
    }
  } catch {
    // Fall back to "custom" below.
  }
  return "custom";
}

/** Resolve the unredacted effective endpoint URL for a provider group (for drift checks only). */
function resolveRawProviderEndpoint(
  providerId: string,
  group: ProviderConnectionDto | undefined,
): string | undefined {
  const stored = group?.baseUrl?.trim();
  if (stored) return stored;
  const info = providerInfo(providerId);
  if (info?.gatewayBaseUrl) return info.gatewayBaseUrl;
  const catalogConn = catalogGroupConnection(providerId);
  if (catalogConn?.base_url) return catalogConn.base_url;
  const pinnedClient = group?.clientType?.trim() || info?.clientType;
  const clientType = pinnedClient ?? vendorClientType(providerId);
  return clientType
    ? CLIENT_CREDENTIALS[clientType as keyof typeof CLIENT_CREDENTIALS]?.defaultBaseUrl
    : undefined;
}

/** Resolve the best displayable (redacted) endpoint URL for a provider group as a whole. */
export function resolveProviderEndpoint(
  providerId: string,
  group: ProviderConnectionDto | undefined,
  copy: ModelSetupCopy,
): string {
  const raw = resolveRawProviderEndpoint(providerId, group);
  return raw ? redactUrlForDisplay(raw) : copy.endpointDefaultLabel;
}

/** Resolve the unredacted effective endpoint URL for a model row (for drift checks only). */
function resolveRawModelEndpoint(
  entry: {
    readonly provider: string;
    readonly modelId: string;
    readonly clientType?: string;
    readonly baseUrl?: string;
  },
  group: ProviderConnectionDto | undefined,
): string | undefined {
  const eff = effectiveConnection(
    {
      provider: entry.provider,
      modelId: entry.modelId,
      clientType: entry.clientType,
      baseUrl: entry.baseUrl,
    },
    group === undefined
      ? undefined
      : { baseUrl: group.baseUrl, clientType: group.clientType, apiKey: group.apiKeyMasked },
  );
  if (eff.baseUrl) return eff.baseUrl;
  const env = modelEnvironment(
    {
      provider: entry.provider,
      modelId: entry.modelId,
      clientType: entry.clientType,
      baseUrl: entry.baseUrl,
    },
    group === undefined
      ? undefined
      : { baseUrl: group.baseUrl, clientType: group.clientType, apiKey: group.apiKeyMasked },
  );
  if (env.defaultBaseUrl) return env.defaultBaseUrl;
  const cat = catalogEntryFor(entry.provider, entry.modelId);
  if (cat?.baseUrl) return cat.baseUrl;
  return resolveRawProviderEndpoint(entry.provider, group);
}

/** Resolve the exact displayable (redacted) effective endpoint URL where requests for a model go. */
export function resolveModelEndpoint(
  entry: {
    readonly provider: string;
    readonly modelId: string;
    readonly clientType?: string;
    readonly baseUrl?: string;
  },
  group: ProviderConnectionDto | undefined,
  copy: ModelSetupCopy,
): string {
  const raw = resolveRawModelEndpoint(entry, group);
  return raw ? redactUrlForDisplay(raw) : copy.endpointDefaultLabel;
}

/**
 * Re-resolves a target row's scope and effective endpoint against a freshly reloaded server table.
 * Returns `true` only if the row still exists and its scope kind, own-endpoint isolation, raw
 * endpoint, and (for provider-scoped writes) group endpoint are all unchanged.
 */
export function targetScopeMatchesFresh(
  initial: ModelsResponse,
  fresh: ModelsResponse,
  target: ModelRefDto,
  expectedScope: ResolvedCredentialScope,
  copy: ModelSetupCopy,
): boolean {
  const initialRow = initial.models.find(
    (m) => m.provider === target.provider && m.modelId === target.modelId,
  );
  const freshRow = fresh.models.find(
    (m) => m.provider === target.provider && m.modelId === target.modelId,
  );
  if (initialRow === undefined || freshRow === undefined) return false;

  const freshScope = resolveCredentialScopeForRow(fresh, freshRow, copy);
  if (
    freshScope.kind !== expectedScope.kind ||
    freshScope.ownEndpoint !== expectedScope.ownEndpoint
  ) {
    return false;
  }

  const initialGroup = initial.providers[target.provider];
  const freshGroup = fresh.providers[target.provider];
  const initialEndpoint = resolveRawModelEndpoint(
    {
      provider: initialRow.provider,
      modelId: initialRow.modelId,
      clientType: initialRow.clientType,
      baseUrl: initialRow.credential?.baseUrl,
    },
    initialGroup,
  );
  const freshEndpoint = resolveRawModelEndpoint(
    {
      provider: freshRow.provider,
      modelId: freshRow.modelId,
      clientType: freshRow.clientType,
      baseUrl: freshRow.credential?.baseUrl,
    },
    freshGroup,
  );
  if (!sameResolvedEndpoint(initialEndpoint, freshEndpoint)) {
    return false;
  }
  if (!sameResolvedEndpoint(initialRow.credential?.baseUrl, freshRow.credential?.baseUrl)) {
    return false;
  }

  if (expectedScope.kind === "provider") {
    if (!sameResolvedEndpoint(initialGroup?.baseUrl, freshGroup?.baseUrl)) {
      return false;
    }
    const initialProviderEndpoint = resolveRawProviderEndpoint(target.provider, initialGroup);
    const freshProviderEndpoint = resolveRawProviderEndpoint(target.provider, freshGroup);
    if (!sameResolvedEndpoint(initialProviderEndpoint, freshProviderEndpoint)) {
      return false;
    }
  }

  return true;
}

/**
 * Decides whether a credential for `ref` belongs on the provider group or ONLY on the model row:
 * - If the row has its own `baseUrl` that the group's key does NOT reach (`!groupKeyReaches`),
 *   scope MUST be `"model"` so no secret is written to the provider group or sent to another host.
 * - If the row already stores its own model key (`credential.apiKeyMasked`), scope is `"model"`
 *   because a row's own key overrides the group key.
 * - Otherwise scope is `"provider"`, enabling narrow `PUT /models/providers/:provider`.
 */
export function resolveCredentialScopeForRow(
  models: ModelsResponse,
  row: ModelInfo,
  copy: ModelSetupCopy,
): ResolvedCredentialScope {
  const group = models.providers[row.provider];
  const ownBaseUrl = row.credential?.baseUrl?.trim();
  const groupReaches = groupKeyReaches(ownBaseUrl, group?.baseUrl);
  const ownEndpoint = Boolean(ownBaseUrl) && !groupReaches;
  const hasOwnKey = Boolean(row.credential?.apiKeyMasked);
  const validGroupId =
    providerInfo(row.provider) !== undefined || USER_GROUP_NAME_RE.test(row.provider);
  const kind: CredentialScopeKind =
    ownEndpoint || hasOwnKey || !validGroupId ? "model" : "provider";
  const endpoint = resolveModelEndpoint(
    {
      provider: row.provider,
      modelId: row.modelId,
      clientType: row.clientType,
      baseUrl: ownBaseUrl,
    },
    group,
    copy,
  );
  return {
    kind,
    provider: row.provider,
    modelId: row.modelId,
    endpoint,
    ownEndpoint,
  };
}

/** Whether a model row is chat-eligible and ready to start a Session right now. */
export function isModelChatUsable(models: ModelsResponse, row: ModelInfo): boolean {
  if (row.chatEligible === false) return false;
  return modelReadiness(models, { provider: row.provider, modelId: row.modelId }).kind === "ready";
}

/** Short credential badge for a model row in pickers. */
export function modelAuthBadge(models: ModelsResponse, row: ModelInfo): SetupAuthBadge {
  const readiness = modelReadiness(models, { provider: row.provider, modelId: row.modelId });
  if (readiness.kind !== "ready") return "no_key";
  if (row.credential?.apiKeyMasked) return "model";
  const group = models.providers[row.provider];
  if (
    modelCalledKeyless(
      {
        provider: row.provider,
        modelId: row.modelId,
        clientType: row.clientType,
        baseUrl: row.credential?.baseUrl,
      },
      group === undefined
        ? undefined
        : { baseUrl: group.baseUrl, clientType: group.clientType, apiKey: group.apiKeyMasked },
    )
  ) {
    return "keyless";
  }
  if (row.effective?.apiKeySource === "env" || (!row.effective?.apiKeySource && row.envKeyMasked)) {
    return "env";
  }
  if (row.effective?.apiKeySource === "provider") return "provider";
  return "ready";
}

/** Human-readable status text for a model's current credential (masked only, never raw). */
export function describeModelKeyStatus(
  models: ModelsResponse,
  row: ModelInfo,
  copy: ModelSetupCopy,
): string {
  const badge = modelAuthBadge(models, row);
  const label = copy.authBadge(badge);
  if (badge === "env" && row.envKey) {
    return row.envKeyMasked
      ? `${label} (${row.envKey} ${row.envKeyMasked})`
      : `${label} (${row.envKey})`;
  }
  const masked = row.credential?.apiKeyMasked ?? row.effective?.apiKeyMasked;
  return masked ? `${label} (${masked})` : label;
}

/** Whether a model row or draft is called keyless by MMSP (open server, e.g. vLLM / open MMSP). */
export function isDraftKeyless(
  entry: {
    readonly provider: string;
    readonly modelId: string;
    readonly clientType?: string;
    readonly baseUrl?: string;
  },
  group: ProviderConnectionDto | undefined,
): boolean {
  return modelCalledKeyless(
    {
      provider: entry.provider,
      modelId: entry.modelId,
      clientType: entry.clientType,
      baseUrl: entry.baseUrl,
    },
    group === undefined
      ? undefined
      : { baseUrl: group.baseUrl, clientType: group.clientType, apiKey: group.apiKeyMasked },
  );
}

/**
 * Converts a live `ModelInfo` row from `GET /models` into a `ModelUpdateEntry` that preserves
 * EVERY stored attribute without overwriting credentials, base URLs, masks, or promotions.
 *
 * Critically:
 * - NEVER copies `credential.apiKeyMasked` or `effective.apiKeyMasked` into `apiKey`.
 * - NEVER copies `effective.clientType` into `clientType` (only the row's own `row.clientType`).
 * - OMITS `apiKey`, `clearApiKey`, `baseUrl`, and `discount` so the server preserves them verbatim.
 * - Preserves `displayName: ""` (cleared catalog name) distinctly from `undefined`.
 */
export function modelInfoToPreservedEntry(row: ModelInfo): ModelUpdateEntry {
  const entry: ModelUpdateEntry = {
    provider: row.provider,
    modelId: row.modelId,
  };
  if (row.displayName !== undefined) entry.displayName = row.displayName;
  if (row.contextWindow !== undefined) entry.contextWindow = row.contextWindow;
  if (row.clientType) entry.clientType = row.clientType;
  if (row.vision !== undefined) entry.vision = row.vision;
  if (row.maxTokens !== undefined) entry.maxTokens = row.maxTokens;
  if (row.fastMode === true) entry.fastMode = true;
  if (row.pricing !== undefined) {
    entry.pricing = {
      cacheRead: row.pricing.cacheRead,
      cacheWrite: row.pricing.cacheWrite,
      output: row.pricing.output,
    };
  }
  return entry;
}

export interface UpsertModelMutation {
  readonly kind: "upsert-model";
  readonly provider: string;
  readonly modelId: string;
  /**
   * Controls whether an existing row may be modified or a missing row may be created:
   * - `"create"` refuses if `(provider, modelId)` already exists in `fresh.models`.
   * - `"update"` refuses if `(provider, modelId)` no longer exists in `fresh.models`.
   * - `"upsert"` (default) allows either while still refusing cross-host overwrites.
   */
  readonly mode?: "create" | "update" | "upsert";
  readonly rowPatch?: {
    readonly apiKey?: string;
    readonly baseUrl?: string;
    readonly clientType?: string;
    readonly contextWindow?: number;
    readonly vision?: boolean;
  };
  readonly providerPatch?: ProviderConnectionUpdate;
}

export interface ClearModelKeyMutation {
  readonly kind: "clear-model-key";
  readonly provider: string;
  readonly modelId: string;
}

export type TableMutation = UpsertModelMutation | ClearModelKeyMutation;

function catalogPricingToDto(pricing: {
  readonly cache_read: number;
  readonly cache_write: number;
  readonly output: number;
}): ModelPricingDto {
  return {
    cacheRead: pricing.cache_read,
    cacheWrite: pricing.cache_write,
    output: pricing.output,
  };
}

/** Build a new `ModelUpdateEntry` for a row not yet present in `fresh.models`. */
function buildNewModelEntry(
  provider: string,
  modelId: string,
  rowPatch: UpsertModelMutation["rowPatch"],
  groupAfter: ProviderConnectionDto | undefined,
): ModelUpdateEntry {
  const cat = catalogEntryFor(provider, modelId);
  const entry: ModelUpdateEntry = { provider, modelId };
  if (cat !== undefined) {
    if (cat.contextWindow !== undefined) entry.contextWindow = cat.contextWindow;
    if (!cat.supportsVision) entry.vision = false;
    if (cat.pricing !== undefined) entry.pricing = catalogPricingToDto(cat.pricing);
    const catalogConn = catalogGroupConnection(provider);
    const desiredClientType = canonicalClientType(cat.clientType ?? catalogConn?.client_type);
    const groupClient = groupAfter?.clientType?.trim() || undefined;
    if (
      desiredClientType !== undefined &&
      (groupClient === undefined || !sameClientType(desiredClientType, groupClient))
    ) {
      entry.clientType = desiredClientType;
    }
    const desiredBaseUrl = cat.baseUrl ?? catalogConn?.base_url;
    const groupBase = groupAfter?.baseUrl?.trim() || undefined;
    if (
      desiredBaseUrl !== undefined &&
      (groupBase === undefined || !sameEndpoint(desiredBaseUrl, groupBase))
    ) {
      entry.baseUrl = desiredBaseUrl;
    }
  } else {
    entry.contextWindow = rowPatch?.contextWindow ?? CUSTOM_CONTEXT_DEFAULT;
    // Custom / user-defined models start with vision=false (safe default matching web models-page);
    // vLLM models leave vision unset (supported) unless specified.
    if (rowPatch?.vision !== undefined) {
      entry.vision = rowPatch.vision;
    } else if (provider !== "vllm") {
      entry.vision = false;
    }
  }
  if (rowPatch?.clientType) entry.clientType = rowPatch.clientType;
  if (rowPatch?.baseUrl) entry.baseUrl = rowPatch.baseUrl;
  if (rowPatch?.apiKey) entry.apiKey = rowPatch.apiKey;
  if (
    cat === undefined &&
    !entry.clientType &&
    !groupAfter?.clientType?.trim() &&
    (provider === "custom" || providerInfo(provider) === undefined)
  ) {
    entry.clientType = "openai-chat";
  }
  return entry;
}

/**
 * Merges a single narrow mutation onto a freshly loaded `ModelsResponse` to construct a safe
 * `PUT /models` body that preserves all unrelated rows, credentials, provider tables, default
 * model, vision model, tool bindings, and promotions.
 *
 * Returns `null` for `clear-model-key` when the target row no longer exists in `fresh.models`
 * (prevents writing a no-op or stale table).
 */
export function buildMergedModelsUpdate(
  fresh: ModelsResponse,
  mutation: TableMutation,
): ModelsUpdateRequest | null {
  if (mutation.kind === "clear-model-key") {
    let found = false;
    const models = fresh.models.map((row) => {
      const entry = modelInfoToPreservedEntry(row);
      if (row.provider === mutation.provider && row.modelId === mutation.modelId) {
        found = true;
        entry.clearApiKey = true;
      }
      return entry;
    });
    if (!found) return null;
    return { models };
  }

  // Refuse to persist credential-bearing or malformed endpoint URLs.
  if (mutation.rowPatch?.baseUrl !== undefined && !isValidHttpUrl(mutation.rowPatch.baseUrl)) {
    return null;
  }
  if (
    typeof mutation.providerPatch?.baseUrl === "string" &&
    !isValidHttpUrl(mutation.providerPatch.baseUrl)
  ) {
    return null;
  }

  const currentGroup = fresh.providers[mutation.provider];
  const existingRow = fresh.models.find(
    (row) => row.provider === mutation.provider && row.modelId === mutation.modelId,
  );
  if (mutation.mode === "create" && existingRow !== undefined) {
    return null;
  }
  if (mutation.mode === "update" && existingRow === undefined) {
    return null;
  }

  // Guard against silently redirecting an existing row (or reusing its stored key) onto another host.
  if (existingRow !== undefined && mutation.rowPatch?.baseUrl !== undefined) {
    const existingBase =
      existingRow.credential?.baseUrl?.trim() || currentGroup?.baseUrl?.trim() || undefined;
    if (existingBase !== undefined) {
      if (!sameResolvedEndpoint(existingBase, mutation.rowPatch.baseUrl)) return null;
    } else if (existingRow.credential?.apiKeyMasked || currentGroup?.apiKeyMasked) {
      return null;
    }
  }

  // Guard against provider patches that would redirect another host's credentials, overwrite an
  // existing group's endpoint/protocol, or hijack existing rows without matching endpoints.
  if (mutation.providerPatch !== undefined) {
    const patch = mutation.providerPatch;
    if (typeof patch.baseUrl === "string") {
      const nextBaseUrl = patch.baseUrl;
      if (currentGroup?.baseUrl !== undefined) {
        if (!sameResolvedEndpoint(currentGroup.baseUrl, nextBaseUrl)) {
          return null;
        }
      } else {
        if (currentGroup?.apiKeyMasked) {
          return null;
        }
        const conflictingRow = fresh.models.find(
          (r) =>
            r.provider === mutation.provider &&
            r.modelId !== mutation.modelId &&
            (!r.credential?.baseUrl || !sameResolvedEndpoint(r.credential.baseUrl, nextBaseUrl)),
        );
        if (conflictingRow !== undefined) {
          return null;
        }
      }
    } else if (patch.baseUrl === null) {
      if (currentGroup?.apiKeyMasked && patch.clearApiKey !== true) {
        return null;
      }
    }
    if (
      typeof patch.clientType === "string" &&
      currentGroup?.clientType &&
      !sameClientType(currentGroup.clientType, patch.clientType)
    ) {
      return null;
    }
  }

  let matched = false;
  const groupAfter: ProviderConnectionDto | undefined =
    mutation.providerPatch === undefined
      ? currentGroup
      : {
          ...(currentGroup ?? {}),
          ...(mutation.providerPatch.baseUrl === null
            ? { baseUrl: undefined }
            : mutation.providerPatch.baseUrl !== undefined
              ? { baseUrl: mutation.providerPatch.baseUrl }
              : {}),
          ...(mutation.providerPatch.clientType === null
            ? { clientType: undefined }
            : mutation.providerPatch.clientType !== undefined
              ? { clientType: mutation.providerPatch.clientType }
              : {}),
        };

  const models: ModelUpdateEntry[] = fresh.models.map((row) => {
    const entry = modelInfoToPreservedEntry(row);
    if (row.provider === mutation.provider && row.modelId === mutation.modelId) {
      matched = true;
      if (mutation.rowPatch?.apiKey) entry.apiKey = mutation.rowPatch.apiKey;
      if (mutation.rowPatch?.baseUrl) entry.baseUrl = mutation.rowPatch.baseUrl;
      if (mutation.rowPatch?.clientType) entry.clientType = mutation.rowPatch.clientType;
      if (mutation.rowPatch?.contextWindow !== undefined) {
        entry.contextWindow = mutation.rowPatch.contextWindow;
      }
      if (mutation.rowPatch?.vision !== undefined) {
        entry.vision = mutation.rowPatch.vision;
      }
    }
    return entry;
  });

  if (!matched) {
    models.push(
      buildNewModelEntry(mutation.provider, mutation.modelId, mutation.rowPatch, groupAfter),
    );
  }

  const body: ModelsUpdateRequest = { models };
  if (mutation.providerPatch !== undefined && Object.keys(mutation.providerPatch).length > 0) {
    body.providers = { [mutation.provider]: mutation.providerPatch };
  }
  return body;
}

/** Provider list entry built from live server models plus built-in catalog metadata. */
export interface ProviderCandidate {
  readonly id: string;
  readonly label: string;
  readonly chatModels: readonly ModelInfo[];
  readonly missingPresets: readonly { readonly modelId: string; readonly displayName: string }[];
  readonly group: ProviderConnectionDto | undefined;
  readonly hasReadyModel: boolean;
  readonly badge: SetupAuthBadge;
  readonly addable: boolean;
}

/**
 * Builds the provider list for `/login` from the live server `ModelsResponse`, ordered with
 * ready live providers first, followed by built-in providers in catalog order, then user-defined
 * groups alphabetically. Tool-only built-ins with no chat models (e.g. `jina`) are omitted unless
 * the server already stores chat-eligible models under them.
 */
export function collectProviderCandidates(models: ModelsResponse): ProviderCandidate[] {
  const chatByProvider = new Map<string, ModelInfo[]>();
  for (const row of models.models) {
    if (row.chatEligible === false) continue;
    const list = chatByProvider.get(row.provider) ?? [];
    list.push(row);
    chatByProvider.set(row.provider, list);
  }

  const orderedIds: string[] = [];
  const seen = new Set<string>();
  const addId = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    orderedIds.push(id);
  };

  for (const p of MODEL_PROVIDERS) {
    const hasLiveChat = (chatByProvider.get(p.id)?.length ?? 0) > 0;
    const hasCatalogChat = MODEL_CATALOG.some(
      (m) => m.provider === p.id && m.retired !== true && m.tool !== true,
    );
    if (hasLiveChat || hasCatalogChat || p.id === "custom" || p.id === "vllm") {
      addId(p.id);
    }
  }

  const userGroupIds = new Set<string>([
    ...chatByProvider.keys(),
    ...Object.keys(models.providers),
  ]);
  for (const id of [...userGroupIds].sort((a, b) => a.localeCompare(b))) {
    if (!seen.has(id) && (chatByProvider.get(id)?.length ?? 0) > 0) {
      addId(id);
    }
  }

  const candidates: ProviderCandidate[] = orderedIds.map((id) => {
    const chatModels = chatByProvider.get(id) ?? [];
    const presentIds = new Set(chatModels.map((m) => m.modelId));
    const missingPresets = MODEL_CATALOG.filter(
      (m) =>
        m.provider === id && m.retired !== true && m.tool !== true && !presentIds.has(m.modelId),
    ).map((m) => ({ modelId: m.modelId, displayName: m.displayName }));
    const group = models.providers[id];
    const hasReadyModel = chatModels.some((m) => isModelChatUsable(models, m));
    let badge: SetupAuthBadge = "no_key";
    if (group?.apiKeyMasked) {
      badge = "provider";
    } else if (hasReadyModel) {
      const firstReady = chatModels.find((m) => isModelChatUsable(models, m))!;
      badge = modelAuthBadge(models, firstReady);
    } else if (
      id === "vllm" ||
      (fixedClientType(id) === undefined && group?.clientType === "mmsp")
    ) {
      badge = "keyless";
    }
    return {
      id,
      label: providerDisplayName(id),
      chatModels,
      missingPresets,
      group,
      hasReadyModel,
      badge,
      addable: isAddableGroup(id),
    };
  });

  return candidates;
}

/** Whether a provider group + model ID combination can be added on the server. */
export function checkNewModelAllowed(
  provider: string,
  modelId: string,
  effectiveClientType: string | undefined,
): "ok" | "unaddable" | "unroutable" {
  if (unaddableModel(provider, modelId)) return "unaddable";
  if (unroutableVendorModel(provider, modelId, effectiveClientType)) return "unroutable";
  return "ok";
}

/**
 * Redacts every raw secret value (verbatim, trimmed, and URI-encoded) from text before it can
 * ever reach terminal output, transcript notices, or error messages.
 */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  if (!text || secrets.length === 0) return text;
  let safe = text;
  const variants = new Set<string>();
  for (const raw of secrets) {
    if (!raw) continue;
    variants.add(raw);
    const trimmed = raw.trim();
    if (trimmed) {
      variants.add(trimmed);
      try {
        const encoded = encodeURIComponent(trimmed);
        if (encoded && encoded !== trimmed) variants.add(encoded);
      } catch {
        // Ignore malformed surrogate sequences.
      }
      const jsonEscaped = JSON.stringify(trimmed).slice(1, -1);
      if (jsonEscaped && jsonEscaped !== trimmed) variants.add(jsonEscaped);
    }
  }
  // Replace longest variants first so a shorter trimmed variant never leaves partial residue.
  const ordered = [...variants].sort((a, b) => b.length - a.length);
  for (const secret of ordered) {
    if (secret.length > 0 && safe.includes(secret)) {
      safe = safe.split(secret).join("[REDACTED]");
    }
  }
  return safe;
}

function formatSecretSubmitFailure(status: number | undefined, copy: ModelSetupCopy): string {
  if (status !== undefined) {
    return copy.locale === "zh"
      ? `服务端拒绝或未能保存凭证（HTTP ${status}），请检查服务端状态后重试。`
      : `server could not save credentials (HTTP ${status}). Check server logs and try again.`;
  }
  return copy.locale === "zh"
    ? "保存凭证时发生错误，请检查服务端状态后重试。"
    : "could not save credentials. Check server status and try again.";
}

/**
 * Formats any thrown error into a concise, localized, secret-safe notice string.
 * When a secret has been submitted (or `secrets` is non-empty), prefers a generic localizable
 * failure over echoing raw server error text that might contain a full or partial submitted key.
 */
export function formatSafeSetupError(
  err: unknown,
  secrets: readonly string[],
  origin: string,
  copy: ModelSetupCopy,
  opts?: { readonly secretSubmit?: boolean },
): string {
  const hideRawDetail = opts?.secretSubmit === true || secrets.length > 0;
  if (err instanceof ApiError) {
    if (err.status === 401) return copy.notices.errorUnauthorized;
    if (err.status === 403) return copy.notices.errorForbiddenOwner;
    if (hideRawDetail) {
      return copy.notices.errorGeneric(formatSecretSubmitFailure(err.status, copy));
    }
    const rawDetail = err.detail || err.message || `${err.status} ${err.code}`;
    return copy.notices.errorGeneric(redactSecrets(redactUrlsInText(rawDetail), secrets));
  }
  if (
    err instanceof TypeError ||
    (err instanceof Error && /fetch|ECONNREFUSED|ENOTFOUND|network/i.test(err.message))
  ) {
    return copy.notices.errorNetwork(origin);
  }
  if (hideRawDetail) {
    return copy.notices.errorGeneric(formatSecretSubmitFailure(undefined, copy));
  }
  const raw = err instanceof Error ? err.message : String(err);
  return copy.notices.errorGeneric(redactSecrets(redactUrlsInText(raw), secrets));
}

/** Whether `a` and `b` refer to the same `(provider, modelId)` pair. */
export function sameModelRef(a: ModelRefDto | undefined, b: ModelRefDto | undefined): boolean {
  return a !== undefined && b !== undefined && a.provider === b.provider && a.modelId === b.modelId;
}

/**
 * Build the catalog provider patch when seeding a built-in provider that has neither a
 * `[providers.<id>]` table with credentials nor preexisting rows that would be redirected.
 */
export function catalogMissingGroupPatch(
  providerId: string,
  existingGroup: ProviderConnectionDto | undefined,
  hasExistingRows = false,
): ProviderConnectionUpdate {
  if (hasExistingRows || existingGroup?.apiKeyMasked) {
    return {};
  }
  const catalogConn = catalogGroupConnection(providerId);
  const patch: ProviderConnectionUpdate = {};
  if (!existingGroup?.baseUrl && catalogConn?.base_url) {
    patch.baseUrl = catalogConn.base_url;
  }
  if (!existingGroup?.clientType && catalogConn?.client_type) {
    patch.clientType = catalogConn.client_type;
  }
  return patch;
}

export { catalogGroupConnection, isAddableGroup, providerInfo, fixedClientType };

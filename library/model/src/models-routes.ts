/**
 * Model & credential config routes:
 * GET|PUT /api/projects/:p/models, PUT /api/projects/:p/models/default,
 * PUT /api/projects/:p/models/providers/:provider, POST /api/projects/:p/models/sync-presets,
 * POST /api/projects/:p/models/test, POST /api/projects/:p/models/detect,
 * POST /api/projects/:p/models/list, POST /api/projects/:p/models/detect-vision,
 * POST /api/projects/:p/models/detect-audio (the model
 * reference `(provider, modelId)` is sent as a pair in the request body, avoiding
 * URL-encoding issues), GET /api/projects/:p/models/balance. Any member can read (api_key is
 * masked) and read a group's balance; only the owner can modify, test, or detect.
 */
import type { ModelRefDto } from "@prismshadow/penguin-library-agent-api";
import type { BucketRates } from "@prismshadow/penguin-core/usage-cost";
import type {
  ModelUpdateEntry,
  EndpointModelListRequest,
  ModelPricingDto,
  ModelProtocolDetectRequest,
  ModelTestRequest,
  ModelVisionDetectRequest,
  ModelFieldPatch,
  ModelsPatchRequest,
  ModelsUpdateRequest,
  PresetSyncMode,
  ProviderConnectionUpdate,
  ModelBalanceResponse,
} from "./model.js";
import { Hono, type Context } from "hono";
import { THINKING_LEVEL_NAMES } from "@prismshadow/penguin-core";
import type { ThinkingLevelName } from "@prismshadow/penguin-core";
import { providerInfo } from "./model-catalog/catalog.js";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import {
  badRequest,
  pathParam,
  readJson,
  requireString,
  requireValidId,
} from "@prismshadow/penguin-library-http/validate";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type {
  ModelRouteAccess,
  ModelRouteChannels,
  ModelRouteConfigStore,
  ModelRouteMachines,
  ModelRouteRuntimes,
  ModelRouteSessions,
} from "./ports.js";
import { ModelBalances } from "./model-balance.js";
import { toolBindingKeyFault } from "./tool-binding-key.js";
import type { ToolModelBindings } from "./tool-model-bindings.js";

/** What this route group reaches — bound by its module (src/modules), through the ports in ports.ts. */
/** The shared follow-up surface after a Project's model credentials change. */
export interface ModelConfigChangeDeps {
  /** The machines this Project uses receive a credential change too (machines/service.ts). */
  machines: ModelRouteMachines;
  channels: ModelRouteChannels;
  manager: ModelRouteRuntimes;
  access: ModelRouteAccess;
  sessionsRepo: ModelRouteSessions;
}

export interface ModelsRouteDeps extends ModelConfigChangeDeps {
  /** Trusted server configuration, never a caller's model endpoint. */
  penguinGoOrigin?: string;
  projectConfigService: ModelRouteConfigStore;
  /** The plugins' bindings: the request the connection test sends a tool model (absent: the chat probe for every model). */
  toolModelBindings?: Pick<ToolModelBindings, "testRequest">;
}

/**
 * Live unlock for auth-dead composers: after a models/credential update, publish
 * `credentials_updated` to every EXISTING channel of this Project's Sessions (`peek` —
 * never creates channels: a tab that isn't subscribed learns the same fact from the models
 * response's `updatedAt` when it next loads). Shared with the key-minting routes, which
 * change the same credentials by a different path.
 */
export function publishCredentialsUpdated(
  deps: Pick<ModelConfigChangeDeps, "channels" | "sessionsRepo">,
  projectId: string,
): void {
  // The project vocabulary's `credentials_updated` ServerEvent; the channels port carries
  // it as-is, so this package does not have to name the union it belongs to.
  const event = { type: "credentials_updated" } as const;
  for (const row of deps.sessionsRepo.listByProject(projectId)) {
    deps.channels.peek(row.sessionId)?.publish(event, "server_event");
  }
}

/**
 * EVERYTHING that follows a change to a Project's model config, in one place, so that no
 * path that writes it can forget one of the three: the whole-table PUT, the default switch,
 * and the key-minting flows all end here.
 *
 * - Effective-value semantics (mirrors the vault route): no hot swap into a Task already in
 *   flight, but every cached runtime in this Project is invalidated — the next Task on any
 *   of its Sessions re-resumes and reads the new api_key / base_url. Without this, a key
 *   edit would not reach a loaded Session until the 30-minute idle sweep or a restart.
 * - Live unlock: open tabs clear their auth-dead composer immediately (no reload needed).
 * - The machines run their own Agents against their own config, so a change here has to
 *   reach them or their Sessions keep failing on the old one — or start on the wrong default.
 *   Not awaited: the person editing is not the one who should wait for a set of ssh tunnels.
 */
export function modelConfigChanged(
  deps: Omit<ModelConfigChangeDeps, "access">,
  projectId: string,
): void {
  deps.manager.invalidateProjectRuntimes(projectId);
  publishCredentialsUpdated(deps, projectId);
  void deps.machines.syncConfigEverywhere(projectId);
}

/** Validate a paired reference object ({ provider, modelId }); shape mismatch throws 400. */
function parseRef(value: unknown, label: string): ModelRefDto {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw badRequest(`${label} must be a { provider, modelId } object.`);
  }
  const r = value as Record<string, unknown>;
  return {
    provider: requireString(r, "provider", { minLen: 1, maxLen: 64, label: `${label}.provider` }),
    modelId: requireString(r, "modelId", { minLen: 1, maxLen: 200, label: `${label}.modelId` }),
  };
}

/**
 * A user-defined group's name, as the models page's "Add a model group" dialog accepts it:
 * lowercase letters, digits, `-` and `_`, starting with a letter or digit, at most 32.
 */
const USER_GROUP_NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/** Whether a string is an absolute http(s) URL (the only base URLs worth probing). */
function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * A group id a connection may be stored under: a built-in group, or a name a user-defined group
 * could carry. Anything else is `400 invalid_provider` — the id becomes a TOML table name, and a
 * group no row can ever join would be a table nothing reads.
 */
function requireProviderId(id: string, label: string): string {
  if (providerInfo(id) !== undefined || USER_GROUP_NAME.test(id)) return id;
  throw new HttpError(
    400,
    "invalid_provider",
    `${label} must name a built-in model group or a group name of lowercase letters, digits, "-" and "_" (at most 32): ${JSON.stringify(id.slice(0, 64))}.`,
  );
}

/**
 * Validate one group connection change (`PUT /models/providers/:provider`, or a member of the
 * whole-table PUT's `providers`). Per field: omitted keeps it; `baseUrl` / `clientType` take a
 * string or `null` (null and a blank string clear); `apiKey` a non-empty string;
 * `clearApiKey` a boolean. A base URL that is set must be an absolute http(s) URL, as /detect
 * and /list require: every model of the group without one of its own is sent there. A row's
 * own protocol always wins over its group's; Penguin Go's is fixed to MMSP, which the service
 * checks against what the group stores (`400 penguin_go_protocol_fixed`).
 */
function parseProviderUpdate(value: unknown, label: string): ProviderConnectionUpdate {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw badRequest(`${label} must be an object.`);
  }
  const p = value as Record<string, unknown>;
  const update: ProviderConnectionUpdate = {};
  if (p.baseUrl !== undefined) {
    if (p.baseUrl !== null && (typeof p.baseUrl !== "string" || p.baseUrl.length > 2000)) {
      throw badRequest(`${label}.baseUrl must be null or a string of at most 2000 characters.`);
    }
    const baseUrl = p.baseUrl?.trim();
    if (baseUrl && !isHttpUrl(baseUrl)) {
      throw badRequest(`${label}.baseUrl must be an absolute http(s) URL.`);
    }
    update.baseUrl = baseUrl ? baseUrl : null;
  }
  if (p.clientType !== undefined) {
    if (p.clientType !== null && (typeof p.clientType !== "string" || p.clientType.length > 64)) {
      throw badRequest(`${label}.clientType must be null or a string of at most 64 characters.`);
    }
    update.clientType = p.clientType ? p.clientType : null;
  }
  if (p.apiKey !== undefined) {
    if (typeof p.apiKey !== "string" || p.apiKey.trim().length === 0) {
      throw badRequest(`${label}.apiKey must be a non-empty string.`);
    }
    update.apiKey = p.apiKey;
  }
  if (p.clearApiKey !== undefined) {
    if (typeof p.clearApiKey !== "boolean") {
      throw badRequest(`${label}.clearApiKey must be a boolean.`);
    }
    update.clearApiKey = p.clearApiKey;
  }
  return update;
}

function parsePricingDto(raw: unknown, label: string): ModelPricingDto {
  const p = raw as Record<string, unknown>;
  if (p === null || typeof p !== "object" || Array.isArray(p)) {
    throw badRequest(`${label} must be an object.`);
  }
  for (const key of ["cacheRead", "cacheWrite", "output"] as const) {
    const v = p[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
      throw badRequest(`${label}.${key} must be a non-negative number.`);
    }
  }
  const pricing: ModelPricingDto = {
    cacheRead: p.cacheRead as number,
    cacheWrite: p.cacheWrite as number,
    output: p.output as number,
  };
  const price = (v: unknown, at: string): number => {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
      throw badRequest(`${label}.${at} must be a non-negative number.`);
    }
    return v;
  };
  const table = (v: unknown, at: string): Record<string, unknown> => {
    if (v === null || typeof v !== "object" || Array.isArray(v)) {
      throw badRequest(`${label}.${at} must be an object.`);
    }
    return v as Record<string, unknown>;
  };
  for (const m of ["image", "video", "audio"] as const) {
    if (p[m] === undefined) continue;
    const t = table(p[m], m);
    const rates: BucketRates = {};
    for (const key of ["cacheRead", "cacheWrite", "output"] as const) {
      if (t[key] !== undefined) rates[key] = price(t[key], `${m}.${key}`);
    }
    pricing[m] = rates;
  }
  if (p.tool !== undefined) {
    const t = table(p.tool, "tool");
    pricing.tool = t.output === undefined ? {} : { output: price(t.output, "tool.output") };
  }
  return pricing;
}

function parseProvidersMap(value: unknown): Record<string, ProviderConnectionUpdate> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw badRequest("providers must be an object keyed by model group.");
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([id, update]) => [
      requireProviderId(id, "providers"),
      parseProviderUpdate(update, `providers.${id}`),
    ]),
  );
}

/** Validate shared optional row fields for both full entries (`nullable = false`) and field patches (`nullable = true`). */
function parseModelFields(
  m: Record<string, unknown>,
  label: string,
  nullable: true,
): ModelFieldPatch;
function parseModelFields(
  m: Record<string, unknown>,
  label: string,
  nullable: false,
): Omit<ModelUpdateEntry, "provider" | "modelId" | "renamedFrom" | "audioInput">;
function parseModelFields(
  m: Record<string, unknown>,
  label: string,
  nullable: boolean,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const orNull = nullable ? "null or " : "";
  if (m.displayName !== undefined) {
    if (m.displayName === null && nullable) {
      out.displayName = null;
    } else if (typeof m.displayName !== "string" || m.displayName.length > 100) {
      throw badRequest(`${label}.displayName must be ${orNull}a string of at most 100 characters.`);
    } else {
      out.displayName = m.displayName;
    }
  }
  if (m.contextWindow !== undefined) {
    if (m.contextWindow === null && nullable) {
      out.contextWindow = null;
    } else if (
      typeof m.contextWindow !== "number" ||
      !Number.isFinite(m.contextWindow) ||
      !(m.contextWindow > 0)
    ) {
      throw badRequest(`${label}.contextWindow must be ${orNull}a positive number.`);
    } else {
      out.contextWindow = m.contextWindow;
    }
  }
  if (m.clientType !== undefined) {
    if (m.clientType === null && nullable) {
      out.clientType = null;
    } else if (typeof m.clientType !== "string" || m.clientType.length > 64) {
      throw badRequest(`${label}.clientType must be ${orNull}a string of at most 64 characters.`);
    } else if (m.clientType) {
      out.clientType = m.clientType;
    } else if (nullable) {
      out.clientType = null;
    }
  }
  if (m.vision !== undefined) {
    if (m.vision === null && nullable) out.vision = null;
    else if (typeof m.vision !== "boolean") {
      throw badRequest(`${label}.vision must be ${orNull}a boolean.`);
    } else out.vision = m.vision;
  }
  if (m.maxTokens !== undefined) {
    if (m.maxTokens === null && nullable) {
      out.maxTokens = null;
    } else if (
      typeof m.maxTokens !== "number" ||
      !Number.isInteger(m.maxTokens) ||
      m.maxTokens <= 0
    ) {
      throw badRequest(`${label}.maxTokens must be ${orNull}a positive integer.`);
    } else {
      out.maxTokens = m.maxTokens;
    }
  }
  if (m.fastMode !== undefined) {
    if (typeof m.fastMode !== "boolean") throw badRequest(`${label}.fastMode must be a boolean.`);
    out.fastMode = m.fastMode;
  }
  if (m.thinkingLevels !== undefined) {
    if (m.thinkingLevels === null && nullable) {
      out.thinkingLevels = null;
    } else if (
      !Array.isArray(m.thinkingLevels) ||
      !m.thinkingLevels.every((l) => (THINKING_LEVEL_NAMES as readonly unknown[]).includes(l))
    ) {
      throw badRequest(
        `${label}.thinkingLevels must be ${orNull}a list of thinking levels (${THINKING_LEVEL_NAMES.join(", ")}).`,
      );
    } else {
      out.thinkingLevels = m.thinkingLevels as ThinkingLevelName[];
    }
  }
  if (m.pricing !== undefined) {
    out.pricing =
      m.pricing === null && nullable ? null : parsePricingDto(m.pricing, `${label}.pricing`);
  }
  if (m.discount !== undefined) {
    if (m.discount !== null && typeof m.discount !== "number") {
      throw badRequest(`${label}.discount must be null or a number above 0 and below 1.`);
    }
    out.discount = m.discount;
  }
  if (m.apiKey !== undefined) {
    if (typeof m.apiKey !== "string" || m.apiKey.length === 0) {
      throw badRequest(`${label}.apiKey must be a non-empty string.`);
    }
    out.apiKey = m.apiKey;
  }
  if (m.clearApiKey !== undefined) {
    if (typeof m.clearApiKey !== "boolean") {
      throw badRequest(`${label}.clearApiKey must be a boolean.`);
    }
    out.clearApiKey = m.clearApiKey;
  }
  if (m.baseUrl !== undefined) {
    if (m.baseUrl !== null && typeof m.baseUrl !== "string") {
      throw badRequest(`${label}.baseUrl must be a string or null.`);
    }
    out.baseUrl = m.baseUrl as string | null;
  }
  return out;
}

function parseModelUpdateEntry(
  item: unknown,
  label: string,
  allowRenamedFrom = true,
): ModelUpdateEntry {
  if (item === null || typeof item !== "object" || Array.isArray(item)) {
    throw badRequest(`${label} must be an object.`);
  }
  const m = item as Record<string, unknown>;
  const entry: ModelUpdateEntry = {
    provider: requireString(m, "provider", { minLen: 1, maxLen: 64, label: `${label}.provider` }),
    modelId: requireString(m, "modelId", { minLen: 1, maxLen: 200, label: `${label}.modelId` }),
    ...parseModelFields(m, label, false),
  };
  if (m.renamedFrom !== undefined) {
    if (!allowRenamedFrom) {
      throw badRequest(`${label}.renamedFrom is not allowed on PATCH add.`);
    }
    entry.renamedFrom = parseRef(m.renamedFrom, `${label}.renamedFrom`);
  }
  if (m.audioInput !== undefined) {
    if (typeof m.audioInput !== "boolean") {
      throw badRequest(`${label}.audioInput must be a boolean.`);
    }
    entry.audioInput = m.audioInput;
  }
  return entry;
}

function parseModelFieldPatch(raw: unknown, label: string): ModelFieldPatch {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw badRequest(`${label} must be an object.`);
  }
  const m = raw as Record<string, unknown>;
  const patch: ModelFieldPatch = parseModelFields(m, label, true);
  if (m.provider !== undefined) {
    patch.provider = requireString(m, "provider", {
      minLen: 1,
      maxLen: 64,
      label: `${label}.provider`,
    });
  }
  if (m.modelId !== undefined) {
    patch.modelId = requireString(m, "modelId", {
      minLen: 1,
      maxLen: 200,
      label: `${label}.modelId`,
    });
  }
  return patch;
}

function parseOptionalBool(value: unknown, label: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw badRequest(`${label} must be a boolean.`);
  return value;
}

function parseModelsPatch(body: Record<string, unknown>): ModelsPatchRequest {
  switch (body.op) {
    case "setVisionModel": {
      if (body.visionModel === undefined) {
        throw badRequest("visionModel must be null or a { provider, modelId } object.");
      }
      return {
        op: "setVisionModel",
        visionModel: body.visionModel === null ? null : parseRef(body.visionModel, "visionModel"),
      };
    }
    case "update": {
      const setDefault = parseOptionalBool(body.setDefault, "setDefault");
      const setVisionModel = parseOptionalBool(body.setVisionModel, "setVisionModel");
      return {
        op: "update",
        ref: parseRef(body.ref, "ref"),
        patch: parseModelFieldPatch(body.patch, "patch"),
        ...(setDefault !== undefined ? { setDefault } : {}),
        ...(setVisionModel !== undefined ? { setVisionModel } : {}),
      };
    }
    case "add": {
      const createGroup = parseOptionalBool(body.createGroup, "createGroup");
      const setVisionModel = parseOptionalBool(body.setVisionModel, "setVisionModel");
      let defaultMode: "set" | "ifUnset" | undefined;
      if (body.defaultMode !== undefined) {
        if (body.defaultMode !== "set" && body.defaultMode !== "ifUnset") {
          throw badRequest('defaultMode must be "set" or "ifUnset".');
        }
        defaultMode = body.defaultMode;
      }
      const model = parseModelUpdateEntry(body.model, "model", false);
      if (createGroup === true) requireProviderId(model.provider, "model.provider");
      return {
        op: "add",
        model,
        ...(createGroup !== undefined ? { createGroup } : {}),
        ...(defaultMode !== undefined ? { defaultMode } : {}),
        ...(setVisionModel !== undefined ? { setVisionModel } : {}),
      };
    }
    case "remove":
      return { op: "remove", ref: parseRef(body.ref, "ref") };
    case "removeGroup":
      return {
        op: "removeGroup",
        provider: requireString(body, "provider", { minLen: 1, maxLen: 64, label: "provider" }),
      };
    case "createGroup": {
      const provider = requireProviderId(
        requireString(body, "provider", { minLen: 1, maxLen: 64, label: "provider" }),
        "provider",
      );
      if (!Array.isArray(body.models)) throw badRequest("models must be an array.");
      const models = body.models.map((item, i) =>
        parseModelUpdateEntry(item, `models[${i}]`, false),
      );
      for (let i = 0; i < models.length; i++) {
        if (models[i]!.provider !== provider) {
          throw badRequest(
            `models[${i}].provider must match provider ${JSON.stringify(provider)}.`,
          );
        }
      }
      const connection = parseProviderUpdate(body.connection, "connection");
      if (
        models.length === 0 &&
        !connection.baseUrl?.trim() &&
        !connection.clientType?.trim() &&
        !connection.apiKey?.trim()
      ) {
        throw badRequest("createGroup requires at least one model or connection field.");
      }
      return {
        op: "createGroup",
        provider,
        connection,
        models,
      };
    }
    default:
      throw badRequest(
        'op must be one of "setVisionModel", "update", "add", "remove", "removeGroup", or "createGroup".',
      );
  }
}

/** Validate the PUT request body and shape it into a ModelsUpdateRequest (rejects any shape errors). */
function parseModelsUpdate(body: Record<string, unknown>): ModelsUpdateRequest {
  if (!Array.isArray(body.models)) throw badRequest("models must be an array.");
  const models: ModelUpdateEntry[] = body.models.map((item, i) =>
    parseModelUpdateEntry(item, `models[${i}]`),
  );
  const req: ModelsUpdateRequest = { models };
  if (body.defaultModel !== undefined) {
    req.defaultModel = parseRef(body.defaultModel, "defaultModel");
  }
  if (body.visionModel !== undefined) {
    // null clears it (a model stops being the Project's image understanding).
    req.visionModel = body.visionModel === null ? null : parseRef(body.visionModel, "visionModel");
  }
  if (body.toolModels !== undefined) {
    const table = body.toolModels;
    if (table === null || typeof table !== "object" || Array.isArray(table)) {
      throw badRequest("toolModels must be an object keyed by binding.");
    }
    req.toolModels = Object.fromEntries(
      Object.entries(table as Record<string, unknown>).map(([key, ref]) => {
        const fault = toolBindingKeyFault(key);
        if (fault !== null) throw badRequest(`toolModels: ${fault}.`);
        return [key, parseRef(ref, `toolModels.${key}`)];
      }),
    );
  }
  if (body.providers !== undefined) req.providers = parseProvidersMap(body.providers);
  return req;
}

/** Response mirrors what GET models reports as `defaultModel`. */
export interface DefaultModelResponse {
  defaultModel: ModelRefDto;
}

/**
 * PUT /api/projects/:p/models/default (owner): narrow default-model switch — flips the same
 * top-level `default_model` the models page's whole-table PUT writes, without resending the
 * table (and thus without touching credentials). The pair must name a configured model
 * entry, exactly like the whole-table route's defaultModel validation.
 */
export interface DefaultModelUpdateRequest {
  /** Accept a connected group's offer and switch its supported tools in the same write. */
  useConnectDefaults?: boolean;
  provider: string;
  modelId: string;
}

/**
 * `POST /models/sync-presets` (owner): `add` adds the catalog's presets the Project lacks
 * (retired rows never), as a new Project stores them, writes the catalog's
 * `[providers.<id>]` table for a group that has neither rows nor a table yet, and seeds the
 * added rows' promotions, touching nothing else; `restore` makes the model configuration a new
 * Project's and keeps only the API keys: the presets in catalog order, the catalog's group
 * tables, default model and promotions, no vision model, and every other row and every
 * user-defined group deleted. Penguin Go included: its platform's next sync brings back the
 * platform's own models and promotions.
 */
export interface PresetSyncRequest {
  mode: PresetSyncMode;
}

export function modelsRoutes(deps: ModelsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  /** The balance reader and its 60 s cache, one per route group. */
  const balances = new ModelBalances({
    penguinGoOrigin: deps.penguinGoOrigin,
    groupKey: (projectId, provider) =>
      deps.projectConfigService.getGroupBalanceKey(projectId, provider),
  });

  app.get("/", async (c) => {
    // Defensive id validation.
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    return c.json(await deps.projectConfigService.getModels(projectId));
  });

  // COMPAT(0.3.0): Legacy whole-table replace (kept in 0.2.x for cross-version safety and
  // `models-sync.ts`); in v0.3.0 move `/models` to scoped updates and deprecate `PATCH /models`.
  app.put("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const req = parseModelsUpdate(await readJson(c));
    const res = await deps.projectConfigService.updateModels(projectId, req);
    modelConfigChanged(deps, projectId);
    return c.json(res);
  });

  // COMPAT(0.4.0): Introduced in 0.2.x so older servers reject with 404 instead of silently
  // wiping tables on partial payloads; consolidated onto `/models` in v0.3.0 and removed in v0.4.0.
  app.patch("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const req = parseModelsPatch(await readJson(c));
    const res = await deps.projectConfigService.patchModels(projectId, req);
    modelConfigChanged(deps, projectId);
    return c.json(res);
  });

  // One group's connection (owner): `[providers.<id>]`'s base URL, protocol and key, merged
  // per field — the group settings dialog and Disconnect (`{ clearApiKey: true }`) both land
  // here. Rows are untouched, so a model with its own value keeps it, its own protocol
  // included. Penguin Go's protocol is fixed: another one, or clearing it, is
  // `400 penguin_go_protocol_fixed`. An id that is neither a built-in group nor a
  // user-group name is `400 invalid_provider`; a base URL that is not an absolute http(s) URL
  // is a 400 too (parseProviderUpdate), the same check the whole-table PUT's `providers` gets.
  // A first key can seed a group's defaults. The whole-table PUT carries its own choices.
  app.put("/providers/:provider", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const provider = requireProviderId(pathParam(c, "provider"), "provider");
    const patch = parseProviderUpdate(await readJson(c), "body");
    const res = await deps.projectConfigService.setProviderConnection(projectId, provider, patch);
    modelConfigChanged(deps, projectId);
    return c.json(res);
  });

  // "Add new models" (`add`) and "Restore defaults" (`restore`) against the built-in catalog
  // (owner): server-side, because restore resets rows, group tables, promotions and the two
  // references at once, and add seeds the promotions of the rows it adds.
  app.post("/sync-presets", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const body = await readJson(c);
    if (body.mode !== "add" && body.mode !== "restore") {
      throw badRequest('mode must be "add" or "restore".');
    }
    const res = await deps.projectConfigService.syncPresets(projectId, body.mode as PresetSyncMode);
    modelConfigChanged(deps, projectId);
    return c.json(res);
  });

  // A group's account balance (any member, like the table itself): the server asks the
  // vendor with the group's key (never a row's own), so the key never reaches the browser. A
  // balance that cannot be read is an answer (`ok: false` with a code), as a failed
  // connectivity test is.
  // `force=1` is the page's refresh click and skips the 60 s cache.
  app.get("/balance", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const provider = c.req.query("provider") ?? "";
    if (provider === "" || provider.length > 64) {
      throw badRequest("provider must name a model group.");
    }
    const answer: ModelBalanceResponse = await balances.read(
      projectId,
      provider,
      c.req.query("force") === "1",
    );
    return c.json(answer);
  });

  // Narrow default-model switch (owner): flips the same top-level `default_model` the
  // whole-table PUT above maintains, without resending the table — project settings can
  // change the default without carrying credentials. The pair must name a configured
  // entry (400 otherwise, same rule as the whole-table route's defaultModel). No runtime
  // invalidation and no credentials_updated here: existing Sessions pin their model at
  // creation, and no credential changes. The machines DO hear of it — a Session started
  // over there without an explicit model runs on that machine's default, and the default
  // is part of what the sync carries.
  app.put("/default", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const body = await readJson(c);
    const ref: ModelRefDto = {
      provider: requireString(body, "provider", { minLen: 1, maxLen: 64 }),
      modelId: requireString(body, "modelId", { minLen: 1, maxLen: 200 }),
    };
    if (body.useConnectDefaults !== undefined && typeof body.useConnectDefaults !== "boolean") {
      throw badRequest("useConnectDefaults must be a boolean.");
    }
    const defaultModel = await deps.projectConfigService.setDefaultModelRef(
      projectId,
      ref,
      body.useConnectDefaults,
    );
    void deps.machines.syncConfigEverywhere(projectId);
    return c.json({ defaultModel } satisfies DefaultModelResponse);
  });

  // Connectivity test (owner): the model reference `(provider, modelId)` is sent as a pair
  // in the request body; sends one minimal request using that model's config. May include
  // not-yet-saved apiKey / baseUrl / clientType — when the model isn't in the config yet
  // (adding a custom model), everything is taken from the request body.
  app.post("/test", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const body = await readJson(c);
    const req: ModelTestRequest = {
      provider: requireString(body, "provider", { minLen: 1, maxLen: 64 }),
      modelId: requireString(body, "modelId", { minLen: 1, maxLen: 200 }),
    };
    if (body.apiKey !== undefined) {
      if (typeof body.apiKey !== "string") throw badRequest("apiKey must be a string.");
      if (body.apiKey) req.apiKey = body.apiKey;
    }
    if (body.clearApiKey !== undefined) {
      if (typeof body.clearApiKey !== "boolean") throw badRequest("clearApiKey must be a boolean.");
      req.clearApiKey = body.clearApiKey;
    }
    if (body.speed !== undefined) {
      if (typeof body.speed !== "boolean") throw badRequest("speed must be a boolean.");
      req.speed = body.speed;
    }
    // null = explicit clear (test against the draft, don't fall back to the stored value); empty string is treated as null.
    if (body.baseUrl !== undefined) {
      if (body.baseUrl !== null && typeof body.baseUrl !== "string") {
        throw badRequest("baseUrl must be a string or null.");
      }
      req.baseUrl = body.baseUrl ? body.baseUrl : null;
    }
    if (body.clientType !== undefined) {
      if (typeof body.clientType !== "string") throw badRequest("clientType must be a string.");
      if (body.clientType) req.clientType = body.clientType;
    }
    if (body.fastMode !== undefined) {
      if (typeof body.fastMode !== "boolean") throw badRequest("fastMode must be a boolean.");
      req.fastMode = body.fastMode;
    }
    const bindings = deps.toolModelBindings;
    return c.json(
      await deps.projectConfigService.testModel(
        projectId,
        req,
        bindings !== undefined ? (model) => bindings.testRequest(model) : undefined,
      ),
    );
  });

  // Protocol auto-detection (owner): probes which generic protocol client the base URL
  // serves — openai-responses, then ant-messages, then openai-chat — and returns the
  // first hit plus per-probe outcomes (see services/protocol-detect.ts). Cheap: each
  // probe is a minimal invalid request (no tokens billed). Like the connectivity test,
  // an optional paired reference lets a stored key back the probes without the frontend
  // ever seeing the plaintext.
  //
  // On the server fetching a caller-supplied URL: deliberate, and not a new capability.
  // /test already hands an arbitrary baseUrl to the provider SDK behind the same
  // owner-only guard, and in a self-hosted product pointing the server at an internal or
  // loopback inference endpoint is the feature (vLLM / Ollama / a LAN gateway), not the
  // attack — so no host allowlist. This route is the tighter of the two: it rejects
  // anything that is not an absolute http(s) URL, and reduces every answer to an outcome
  // enum plus an HTTP status, where /test surfaces the upstream message verbatim.
  app.post("/detect", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const body = await readJson(c);
    const req: ModelProtocolDetectRequest = {
      baseUrl: requireString(body, "baseUrl", { minLen: 1, maxLen: 2000 }),
    };
    if (!isHttpUrl(req.baseUrl)) throw badRequest("baseUrl must be an absolute http(s) URL.");
    if (body.apiKey !== undefined) {
      if (typeof body.apiKey !== "string") throw badRequest("apiKey must be a string.");
      if (body.apiKey) req.apiKey = body.apiKey;
    }
    if (body.clearApiKey !== undefined) {
      if (typeof body.clearApiKey !== "boolean") throw badRequest("clearApiKey must be a boolean.");
      req.clearApiKey = body.clearApiKey;
    }
    // The paired reference is optional (adding a not-yet-saved model has none). A model id
    // needs its group, so the stored-key lookup is unambiguous; a group alone (the group
    // settings dialog has no model) means the group's key.
    if (body.provider !== undefined || body.modelId !== undefined) {
      req.provider = requireString(body, "provider", { minLen: 1, maxLen: 64 });
      if (body.modelId !== undefined) {
        req.modelId = requireString(body, "modelId", { minLen: 1, maxLen: 200 });
      }
    }
    return c.json(await deps.projectConfigService.detectProtocol(projectId, req));
  });

  // Endpoint model listing (owner): given a base URL plus the protocol /detect reported,
  // returns every model id the endpoint serves (MMSP's listModels() on the routed
  // client) so the add-group dialog can import a provider's whole listing in one go.
  // Owner-only and server-fetches-a-caller-URL for exactly the reasons /detect documents
  // above; like /detect, the reply is reduced to a DTO (ids / outcome flags / truncated
  // reason) and the key travels only in request headers upstream.
  app.post("/list", async (c) => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const body = await readJson(c);
    const req: EndpointModelListRequest = {
      baseUrl: requireString(body, "baseUrl", { minLen: 1, maxLen: 2000 }),
      clientType: requireString(body, "clientType", { minLen: 1, maxLen: 64 }),
    };
    if (!isHttpUrl(req.baseUrl)) throw badRequest("baseUrl must be an absolute http(s) URL.");
    if (body.apiKey !== undefined) {
      if (typeof body.apiKey !== "string") throw badRequest("apiKey must be a string.");
      if (body.apiKey) req.apiKey = body.apiKey;
    }
    return c.json(await deps.projectConfigService.listEndpointModels(req));
  });

  // Each manual probe spends the Project's key on one completion. Only the owner may run it.
  const detectInput = async (c: Context<AppEnv>, method: "detectVision" | "detectAudio") => {
    const projectId = requireValidId(c, "projectId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    const body = await readJson(c);
    const req: ModelVisionDetectRequest = {
      provider: requireString(body, "provider", { minLen: 1, maxLen: 64 }),
      modelId: requireString(body, "modelId", { minLen: 1, maxLen: 200 }),
    };
    if (body.apiKey !== undefined) {
      if (typeof body.apiKey !== "string") throw badRequest("apiKey must be a string.");
      if (body.apiKey) req.apiKey = body.apiKey;
    }
    if (body.clearApiKey !== undefined) {
      if (typeof body.clearApiKey !== "boolean") throw badRequest("clearApiKey must be a boolean.");
      req.clearApiKey = body.clearApiKey;
    }
    // null is meaningful (explicitly no base URL), so it is kept distinct from absent.
    if (body.baseUrl !== undefined) {
      if (body.baseUrl !== null && typeof body.baseUrl !== "string") {
        throw badRequest("baseUrl must be a string or null.");
      }
      req.baseUrl = body.baseUrl as string | null;
    }
    if (body.clientType !== undefined) {
      if (typeof body.clientType !== "string") throw badRequest("clientType must be a string.");
      if (body.clientType) req.clientType = body.clientType;
    }
    return c.json(await deps.projectConfigService[method](projectId, req));
  };
  app.post("/detect-vision", (c) => detectInput(c, "detectVision"));
  app.post("/detect-audio", (c) => detectInput(c, "detectAudio"));

  return app;
}

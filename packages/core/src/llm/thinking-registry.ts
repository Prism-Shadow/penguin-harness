/**
 * Which thinking levels a configured model row may be sent, read from MMSP's registry — and the
 * one rule request assembly needs from it: a row on an opt-in client never carries a thinking
 * level until it is opted in.
 *
 * The opt-in clients are the generic protocol clients whose thinking parameter many endpoints
 * reject (`reasoning_effort` on Chat Completions). Their rows start in "not sent": a catalog row
 * is opted in where MMSP's registry lists levels for it (MMSP verified the endpoint takes them),
 * a custom row where its `thinking_levels` override names some. Every other row sends its level
 * as it always has.
 */
import * as mmsp from "@prismshadow/mmsp";
import { CLIENT_CREDENTIALS, routedClientType } from "@prismshadow/mmsp/credentials";
import { THINKING_LEVEL_NAMES } from "../interfaces/environment.js";
import type { ThinkingLevelName } from "../interfaces/shared.js";
import { sameEndpoint } from "../state/model-connection.js";

/** Clients whose rows send a thinking level only once opted in. */
export const OPT_IN_THINKING_CLIENTS: ReadonlySet<string> = new Set(["openai-chat"]);

/** MMSP's thinking facts for one model on one client: what `thinkingInfo` and a registry row's `thinking` carry. */
export interface MmspThinkingInfo {
  /** Distinct levels, low to high; `none` only where it turns thinking off. */
  levels: string[];
  /** The model's own default level, one of `levels`. */
  default?: string;
  /** For each generic level, the listed level a request at it applies as. */
  applies_as?: Partial<Record<string, string>>;
}

/** The registry fields read here; `thinking` is absent on a row with no levels and on an MMSP that predates it. */
export interface RegistryThinkingRow {
  model: string;
  client: string;
  base_url: string;
  thinking?: MmspThinkingInfo;
}

const registry: RegistryThinkingRow[] =
  (
    mmsp as unknown as { listSupportedModels?: () => RegistryThinkingRow[] }
  ).listSupportedModels?.() ?? [];

/** MMSP's one thinking function; absent on an MMSP that predates per-model levels. */
const thinkingInfo = (
  mmsp as unknown as {
    thinkingInfo?: (model: string, clientType?: string) => MmspThinkingInfo | undefined;
  }
).thinkingInfo;

/** The client a request to this model goes through, or undefined where nothing routes it. */
export function thinkingClientFor(modelId: string, clientType?: string): string | undefined {
  try {
    return routedClientType(modelId, clientType) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * MMSP's registry row for a model on its routed client and endpoint (the row's own base URL,
 * else the client's environment or default endpoint): a gateway may answer differently from its
 * client under the same model id, so only a matching endpoint counts.
 */
export function registryThinkingRow(
  modelId: string,
  client: string,
  baseUrl?: string,
): RegistryThinkingRow | undefined {
  const credentials = CLIENT_CREDENTIALS[client];
  const endpoint =
    baseUrl || (credentials && process.env[credentials.baseUrlEnv]) || credentials?.defaultBaseUrl;
  if (endpoint === undefined) return undefined;
  return registry.find(
    (r) => r.model === modelId && r.client === client && sameEndpoint(r.base_url, endpoint),
  );
}

/**
 * Whether a row on an opt-in client is opted in: a registry row for its endpoint answers alone
 * (levels listed = MMSP verified the endpoint takes them); a row MMSP does not list (a custom
 * row) is opted in by a `thinking_levels` override naming at least two known levels.
 */
export function thinkingOptedIn(
  modelId: string,
  client: string,
  override: readonly unknown[] | undefined,
  baseUrl?: string,
): boolean {
  const row = registryThinkingRow(modelId, client, baseUrl);
  if (row !== undefined) return (row.thinking?.levels.length ?? 0) > 0;
  return namesAChoice(override);
}

/** An override counts where it names at least two known levels — the editors' own rule. */
function namesAChoice(override: readonly unknown[] | undefined): boolean {
  if (!Array.isArray(override)) return false;
  const known = new Set(
    override.filter((l) => (THINKING_LEVEL_NAMES as readonly unknown[]).includes(l)),
  );
  return known.size >= 2;
}

/**
 * Whether requests to this row go out without a thinking level whatever is stored: true for a
 * row on an opt-in client that is not opted in (thinkingOptedIn). Levels stored before the
 * client could send them (they were ignored on the wire) therefore stay off it.
 */
export function withholdsThinking(
  modelId: string,
  override: readonly unknown[] | undefined,
  clientType?: string,
  baseUrl?: string,
): boolean {
  const client = thinkingClientFor(modelId, clientType);
  if (client === undefined || !OPT_IN_THINKING_CLIENTS.has(client)) return false;
  return !thinkingOptedIn(modelId, client, override, baseUrl);
}

const isLevel = (value: unknown): value is ThinkingLevelName =>
  typeof value === "string" && (THINKING_LEVEL_NAMES as readonly string[]).includes(value);

/** A model's thinking levels on its routed client and endpoint, checked against the six names. */
export interface ModelThinkingInfo {
  /** The client a request to the model goes through. */
  client: string;
  /** Whether MMSP's registry has a row for this model, client and endpoint (it answered alone). */
  registryRow: boolean;
  /** Distinct levels, low to high. Empty = no thinking parameter is sent. */
  levels: ThinkingLevelName[];
  /** The model's own default, one of `levels`; absent where MMSP names none. */
  default?: ThinkingLevelName;
  /** For each of the six generic levels, the listed level a request at it applies as (empty when `levels` is). */
  appliesAs: Partial<Record<ThinkingLevelName, ThinkingLevelName>>;
}

/**
 * MMSP's thinking levels for a model: the registry row's `thinking` where the row's client and
 * endpoint match one (a gateway may answer differently under the same client; a matched row
 * without `thinking` has no levels), else `thinkingInfo`, which answers for any model id, a custom
 * one included. Undefined where nothing routes the model or the installed MMSP predates per-model
 * levels: callers then fall back as they did before.
 */
export function modelThinkingInfo(
  modelId: string,
  clientType?: string,
  baseUrl?: string,
): ModelThinkingInfo | undefined {
  const client = thinkingClientFor(modelId, clientType);
  if (client === undefined || thinkingInfo === undefined) return undefined;
  const row = registryThinkingRow(modelId, client, baseUrl);
  let info: MmspThinkingInfo | undefined;
  try {
    info = row ? row.thinking : thinkingInfo(modelId, client);
  } catch {
    // MMSP declining a model it cannot route: no answer rather than a guess.
    return undefined;
  }
  const levels = THINKING_LEVEL_NAMES.filter((level) => info?.levels.includes(level) ?? false);
  const appliesAs: ModelThinkingInfo["appliesAs"] = {};
  for (const level of levels.length > 0 ? THINKING_LEVEL_NAMES : []) {
    const applied = info?.applies_as?.[level];
    if (isLevel(applied) && levels.includes(applied)) appliesAs[level] = applied;
    else if (levels.includes(level)) appliesAs[level] = level;
  }
  const named = info?.default;
  return {
    client,
    registryRow: row !== undefined,
    levels,
    ...(isLevel(named) && levels.includes(named) ? { default: named } : {}),
    appliesAs,
  };
}

/**
 * The model's own default thinking level (MMSP: the vendor's documented level, else the middle of
 * its list) on its routed client and endpoint; undefined where the model lists no levels.
 */
export function modelDefaultThinkingLevel(
  modelId: string,
  clientType?: string,
  baseUrl?: string,
): ThinkingLevelName | undefined {
  return modelThinkingInfo(modelId, clientType, baseUrl)?.default;
}

/**
 * The level a request at `level` applies as on this model — what a stored level is shown as, and
 * what a write on an explicit action stores. `level` itself where the model lists no levels or
 * MMSP cannot say.
 */
export function thinkingLevelOnModel(
  level: ThinkingLevelName,
  modelId: string,
  clientType?: string,
  baseUrl?: string,
): ThinkingLevelName {
  return modelThinkingInfo(modelId, clientType, baseUrl)?.appliesAs[level] ?? level;
}

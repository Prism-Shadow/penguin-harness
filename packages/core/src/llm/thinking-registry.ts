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
import { sameEndpoint } from "../state/model-connection.js";

/** Clients whose rows send a thinking level only once opted in. */
export const OPT_IN_THINKING_CLIENTS: ReadonlySet<string> = new Set(["openai-chat"]);

/** The registry fields read here; `thinking_levels` is absent on an MMSP that predates them. */
export interface RegistryThinkingRow {
  model: string;
  client: string;
  base_url: string;
  thinking_levels?: string[];
  default_thinking_level?: string;
  thinking_can_disable?: boolean;
}

const registry: RegistryThinkingRow[] =
  (
    mmsp as unknown as { listSupportedModels?: () => RegistryThinkingRow[] }
  ).listSupportedModels?.() ?? [];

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
  if (row !== undefined) return (row.thinking_levels?.length ?? 0) > 0;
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

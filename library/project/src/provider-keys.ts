/**
 * Moving a key that sits on a group's rows to the group (`[providers.<id>].api_key`): the one rule
 * behind the one-time migration of row keys (provider-key-migration.ts) and "Restore defaults". It
 * works on the raw, parsed `.project_config.toml` table.
 *
 * A group's key moves when the group holds none and every keyed row the group key would reach
 * (groupKeyReaches) holds the same one. Then every row keeps running on the key it ran on, and a
 * row of the group without a key gets it. Otherwise nothing moves:
 *
 * - rows holding different keys: no key is picked for the group, not even the one most rows
 *   share, since the group's keyless rows would start using, and billing, a key nobody chose for
 *   them;
 * - a group that holds a key keeps it, and its rows keep theirs.
 *
 * A row the group key would not reach (its own base URL is on another origin) takes no part and
 * keeps its key, whatever the others hold. Nor does `custom`: its rows each reach their own
 * endpoint.
 *
 * Three more cases leave a group alone, because the move would reach a row without a key:
 *
 * - the row runs on another key today, one from the server's environment;
 * - the row is called without a key today (a vLLM or MMSP server that asks for none);
 * - the row's requests go to another host than the keyed rows' (a group with no base URL whose
 *   rows speak different protocols, each to its own client's default endpoint).
 */
import { groupKeyReaches } from "@prismshadow/penguin-core";
import {
  modelCalledKeyless,
  modelEnvironment,
} from "@prismshadow/penguin-library-model/model-catalog/env-keys";

type RawTable = Record<string, unknown>;
/** The server's environment, whose keys the rows without one run on. */
export type Env = Readonly<Record<string, string | undefined>>;

/** One group's move. Never log one: it holds the key. */
export interface ProviderKeyMove {
  provider: string;
  apiKey: string;
  /** The latest `created_at` of the rows the key leaves. */
  createdAt?: string;
  /** Indexes into `models` of the rows the key leaves. */
  rows: number[];
}

/** What decides whether a move is safe: the rows it would give a key, and the ones it comes from. */
interface MoveFacts {
  provider: string;
  apiKey: string;
  /** The group's `[providers.<id>]` table as it stands; empty for none. */
  group: RawTable;
  /** The rows holding the key. */
  keyed: readonly RawTable[];
  /** The rows without a key that the group key would reach. */
  keyless: readonly RawTable[];
}

function isTable(value: unknown): value is RawTable {
  return (
    value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date)
  );
}

/** A non-blank string, or undefined: a blank key or base URL counts as absent. */
function present(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** The latest of some ISO 8601 timestamps (unparseable ones lose), or undefined when there are none. */
function latestTimestamp(values: readonly unknown[]): string | undefined {
  let latest: string | undefined;
  for (const value of values) {
    const at = present(value);
    if (at === undefined) continue;
    if (latest === undefined) {
      latest = at;
      continue;
    }
    const [t, l] = [Date.parse(at), Date.parse(latest)];
    if (Number.isNaN(l) || (!Number.isNaN(t) && t > l)) latest = at;
  }
  return latest;
}

/** What one row's requests use today, besides the file's key. */
function rowRoute(
  row: RawTable,
  provider: string,
  group: RawTable,
  env: Env,
): { envKey?: string; keyless: boolean; origin?: string } {
  const own = {
    provider,
    modelId: String(row.model_id),
    clientType: present(row.client_type),
    baseUrl: present(row.base_url),
  };
  const shape = { baseUrl: present(group.base_url), clientType: present(group.client_type) };
  // Asked without a key, so the client's variables and its default endpoint are both named.
  const { apiKeyEnv, defaultBaseUrl } = modelEnvironment(own, shape);
  const envKey = apiKeyEnv === undefined ? undefined : env[apiKeyEnv]?.trim();
  let origin: string | undefined;
  try {
    origin = new URL(own.baseUrl ?? shape.baseUrl ?? defaultBaseUrl ?? "").origin;
  } catch {
    // No client serves the row, or its URL is none: nothing is sent.
  }
  const keyless = !envKey && modelCalledKeyless(own, shape);
  return { keyless, ...(envKey ? { envKey } : {}), ...(origin !== undefined ? { origin } : {}) };
}

/** Whether giving the group this key would change what a row without one uses, or send it to another host. */
function reachesTooFar({ provider, apiKey, group, keyed, keyless }: MoveFacts, env: Env) {
  const origins = new Set(keyed.map((row) => rowRoute(row, provider, group, env).origin));
  return keyless.some((row) => {
    const { envKey, keyless: open, origin } = rowRoute(row, provider, group, env);
    return (
      open ||
      (envKey !== undefined && envKey !== apiKey) ||
      (origin !== undefined && !origins.has(origin))
    );
  });
}

/**
 * The moves `table` calls for, by the module's rule; the table is not changed. The caller
 * deletes the rows from index `staying` on next: a key that only such rows hold moves even where a
 * row without a key would change to it, because it would be deleted with them otherwise.
 */
export function planProviderKeyMoves(
  table: RawTable,
  env: Env,
  staying = Infinity,
): ProviderKeyMove[] {
  const models: unknown[] = Array.isArray(table.models) ? table.models : [];
  const providers = isTable(table.providers) ? table.providers : {};
  const groups = new Map<string, number[]>();
  models.forEach((row, i) => {
    if (!isTable(row) || typeof row.provider !== "string" || row.provider === "custom") return;
    groups.set(row.provider, [...(groups.get(row.provider) ?? []), i]);
  });
  const moves: ProviderKeyMove[] = [];
  for (const [provider, indexes] of groups) {
    const group = isTable(providers[provider]) ? providers[provider] : {};
    if (present(group.api_key) !== undefined) continue;
    const rowAt = (i: number) => models[i] as RawTable;
    const reached = indexes.filter((i) =>
      groupKeyReaches(present(rowAt(i).base_url), present(group.base_url)),
    );
    const rows = reached.filter((i) => present(rowAt(i).api_key) !== undefined);
    const apiKey = rows.length > 0 ? present(rowAt(rows[0]!).api_key) : undefined;
    if (apiKey === undefined || rows.some((i) => rowAt(i).api_key !== apiKey)) continue;
    const keyless = reached.filter((i) => !rows.includes(i));
    const keyed = rows.map(rowAt);
    if (
      rows.some((i) => i < staying) &&
      reachesTooFar({ provider, apiKey, group, keyed, keyless: keyless.map(rowAt) }, env)
    ) {
      continue;
    }
    const createdAt = latestTimestamp(rows.map((i) => rowAt(i).created_at));
    moves.push({ provider, apiKey, rows, ...(createdAt !== undefined ? { createdAt } : {}) });
  }
  return moves;
}

/** Applies planProviderKeyMoves' answer to the table it was asked about, in place. */
export function applyProviderKeyMoves(table: RawTable, moves: readonly ProviderKeyMove[]): void {
  if (moves.length === 0) return;
  const providers: RawTable = { ...(isTable(table.providers) ? table.providers : {}) };
  for (const { provider, apiKey, createdAt, rows } of moves) {
    const { created_at: _undated, ...group } = isTable(providers[provider])
      ? providers[provider]
      : {};
    providers[provider] = {
      ...group,
      api_key: apiKey,
      ...(createdAt !== undefined ? { created_at: createdAt } : {}),
    };
    for (const i of rows) {
      const row = (table.models as RawTable[])[i]!;
      delete row.api_key;
      delete row.created_at;
    }
  }
  table.providers = providers;
}

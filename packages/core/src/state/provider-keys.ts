/**
 * Moving a key that sits on a group's rows to the group (`[providers.<id>].api_key`): the one rule
 * behind the group-connection hoist of an old file (project-config.ts), the server's "Restore
 * defaults", and its one-time migration of row keys. It works on the raw, parsed
 * `.project_config.toml` table.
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
 */
import { groupKeyReaches } from "./model-connection.js";

type RawTable = Record<string, unknown>;

/** One group's move. Never log one: it holds the key. */
export interface ProviderKeyMove {
  provider: string;
  apiKey: string;
  /** The latest `created_at` of the rows the key leaves. */
  createdAt?: string;
  /** Indexes into `models` of the rows the key leaves. */
  rows: number[];
}

/** What a caller may refuse a move on: the rows it would change the key of, and the ones it comes from. */
export interface ProviderKeyMoveFacts {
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

/**
 * The moves `table` calls for, by the module's rule; the table is not changed. `refuse` is asked
 * about each one and drops it by returning true.
 */
export function planProviderKeyMoves(
  table: RawTable,
  refuse: (facts: ProviderKeyMoveFacts) => boolean = () => false,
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
    if (refuse({ provider, apiKey, group, keyed: rows.map(rowAt), keyless: keyless.map(rowAt) })) {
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

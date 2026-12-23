/**
 * The one-time migration of API keys that sit on single models (owner decision of 2026-12-23). A
 * key typed on a model used to be that model's alone; it is now stored on the model's group, and
 * so a key every keyed model of a group shares moves to the group once.
 *
 * The rule is core's (provider-keys.ts): a group without a key takes the one its keyed rows all
 * hold; rows holding different keys keep them and the group gets none; a group with a key keeps
 * it; a row whose own base URL is on another origin than the group's keeps its key to itself, and
 * so does every `custom` row. Three more cases leave a group alone, because the move would reach a
 * row without a key:
 *
 * - the row runs on another key today, one from the server's environment;
 * - the row is called without a key today (a vLLM or MMSP server that asks for none);
 * - the row's requests go to another host than the keyed rows' (a group with no base URL whose
 *   rows speak different protocols, each to its own client's default endpoint).
 *
 * The file is edited line by line, so its comments, its unknown fields and its layout stay. The
 * result is parsed again and must hold exactly what the rule calls for; otherwise nothing is
 * written and every row keeps its key.
 *
 * Once per Project, recorded in the server's `project_data_migrations` ledger under
 * {@link PROVIDER_KEYS_MIGRATION}: begun before the file is written, finished after, and never run
 * again once finished, so a key the user later gives one model stays on it. The write is atomic
 * and a second run on its result finds nothing, so a start cut short is taken up by the next. A
 * Project this build creates is recorded finished at its creation (the server's
 * ProjectServiceProvider). Run by ProjectConfigService.migrateStoredConfigs as the App starts.
 *
 * Nothing here logs or throws a key: what the TOML parser says of a file quotes its lines, so it
 * is not passed on.
 *
 * BACKWARD COMPATIBILITY. Kept until 1.0. Whoever prepares 1.0 removes this file and its subpath
 * export, its call in ProjectConfigService.migrateStoredConfigs (with readText), the
 * PROVIDER_KEYS_MIGRATION line in the server's ProjectServiceProvider, and
 * test/provider-key-migration.test.ts; see
 * changelog/unreleased/2026-12-22-backward-compatibility.md.
 */
import { isDeepStrictEqual } from "node:util";
import {
  applyProviderKeyMoves,
  parseProjectConfigToml,
  planProviderKeyMoves,
} from "@prismshadow/penguin-core";
import type { ProviderKeyMove, ProviderKeyMoveFacts } from "@prismshadow/penguin-core";
import {
  modelCalledKeyless,
  modelEnvironment,
} from "@prismshadow/penguin-library-model/model-catalog/env-keys";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";

type RawTable = Record<string, unknown>;
type Env = Readonly<Record<string, string | undefined>>;

/** The ledger's name for this migration. */
export const PROVIDER_KEYS_MIGRATION = "2026-12-23-provider-keys";

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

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
    clientType: text(row.client_type),
    baseUrl: text(row.base_url),
  };
  const shape = { baseUrl: text(group.base_url), clientType: text(group.client_type) };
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
function reachesTooFar(
  { provider, apiKey, group, keyed, keyless }: ProviderKeyMoveFacts,
  env: Env,
) {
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

const MODELS_HEADER = /^\s*\[\[\s*models\s*\]\]/;
const PROVIDER_HEADER = /^\s*\[\s*providers\s*\.\s*([A-Za-z0-9_-]+|"(?:[^"\\]|\\.)*"|'[^']*')\s*\]/;
const ANY_HEADER = /^\s*\[/;
/** A key's line, or its date's, as `<field> = <string> <comment>`. */
const KEY_LINE = /^\s*(api_key|created_at)\s*=\s*("(?:[^"\\]|\\.)*"|'[^']*')\s*(#.*)?$/;

/** A bare or quoted TOML key as the string it names. */
function keyName(written: string): string {
  if (written.startsWith("'")) return written.slice(1, -1);
  if (!written.startsWith('"')) return written;
  try {
    return JSON.parse(written) as string;
  } catch {
    return written;
  }
}

/** A provider id as a TOML key: bare where it can be. */
const writtenName = (id: string): string => (/^[A-Za-z0-9_-]+$/.test(id) ? id : JSON.stringify(id));

/**
 * The file's text with `moves` made in it: the key and date lines leave their rows (a comment on
 * such a line stays), and stand under the group's header, which is written before the first model
 * when the file has none. The values are carried as they are spelled. A file laid out otherwise
 * comes out wrong, which the caller sees by parsing it.
 */
function moveKeyLines(source: string, moves: readonly ProviderKeyMove[]): string {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const moveOfRow = new Map(moves.flatMap((move) => move.rows.map((i) => [i, move] as const)));
  /** What stands under each moved group's header: its `api_key` line, then its `created_at`. */
  const moved = new Map<ProviderKeyMove, Map<string, string>>(moves.map((m) => [m, new Map()]));
  const headerAt = new Map<ProviderKeyMove, number>();
  let firstModel = -1;
  let row = -1;
  let section: ProviderKeyMove | undefined;
  const out: string[] = [];
  for (const line of lines) {
    const provider = PROVIDER_HEADER.exec(line)?.[1];
    if (MODELS_HEADER.test(line)) {
      row += 1;
      section = moveOfRow.get(row);
      if (firstModel === -1) {
        // Above the comment that introduces the models, if there is one.
        firstModel = out.length;
        while (firstModel > 0 && out[firstModel - 1]!.trimStart().startsWith("#")) firstModel -= 1;
      }
    } else if (provider !== undefined) {
      const name = keyName(provider);
      section = moves.find((move) => move.provider === name);
      if (section !== undefined) headerAt.set(section, out.length);
    } else if (ANY_HEADER.test(line)) {
      section = undefined;
    } else {
      const [, field, value, comment] = KEY_LINE.exec(line) ?? [];
      if (section !== undefined && field !== undefined) {
        // A group on the move holds no key: what its own table has on these lines is blank.
        const wanted = field === "api_key" ? section.apiKey : section.createdAt;
        const carried = moved.get(section)!;
        if (!carried.has(field) && keyName(value!) === wanted) {
          carried.set(field, `${field} = ${value}`);
        }
        if (comment !== undefined) out.push(comment);
        continue;
      }
    }
    out.push(line);
  }
  const linesOf = (move: ProviderKeyMove) =>
    ["api_key", "created_at"].flatMap((field) => moved.get(move)!.get(field) ?? []);
  const inserts = moves.map((move) => {
    const header = headerAt.get(move);
    return header !== undefined
      ? { at: header + 1, lines: linesOf(move) }
      : {
          at: Math.max(firstModel, 0),
          lines: [`[providers.${writtenName(move.provider)}]`, ...linesOf(move), ""],
        };
  });
  // From the end, so an earlier position is not shifted by a later insert.
  for (const { at, lines: added } of inserts.sort((a, b) => b.at - a.at)) {
    out.splice(at, 0, ...added);
  }
  return out.join(eol);
}

/**
 * A config file's text with its row keys moved to their groups; null when nothing moves, and
 * `"unedited"` when something should but the file is laid out in a way the edit does not hold for.
 */
export function moveRowKeysToProviders(source: string, env: Env): string | null | "unedited" {
  let table: RawTable;
  try {
    table = parseProjectConfigToml(source);
  } catch {
    throw new Error("the config file does not parse as TOML");
  }
  const moves = planProviderKeyMoves(table, (facts) => reachesTooFar(facts, env));
  if (moves.length === 0) return null;
  const expected = structuredClone(table);
  applyProviderKeyMoves(expected, moves);
  const edited = moveKeyLines(source, moves);
  try {
    if (isDeepStrictEqual(structuredClone(parseProjectConfigToml(edited)), expected)) return edited;
  } catch {
    // Not TOML any more: the same answer.
  }
  return "unedited";
}

export interface ProviderKeyMigrationDeps {
  ledger: ProjectDataMigrations;
  projectId: string;
  /** The Project's config file as it is written; null when it has none. */
  read: () => Promise<string | null>;
  /** Replaces it, atomically. */
  write: (text: string) => Promise<void>;
  /** The server's environment, whose keys the rows without one run on. */
  env: Env;
  now: () => string;
}

/**
 * Migrates one Project unless the ledger records it finished. A failed write leaves it begun and
 * unfinished, for the next start to try again; the error reaches the caller.
 */
export async function migrateProviderKeysOnce(deps: ProviderKeyMigrationDeps): Promise<void> {
  const { ledger, projectId, now } = deps;
  const progress = ledger.get(PROVIDER_KEYS_MIGRATION, projectId);
  if (progress !== null && progress.finishedAt !== null) return;
  const source = await deps.read();
  const edited = source === null ? null : moveRowKeysToProviders(source, deps.env);
  if (edited === "unedited") {
    console.warn(
      `[provider-keys] ${projectId}: the config file could not be edited in place; its models keep their own API keys`,
    );
  } else if (edited !== null) {
    ledger.begin(PROVIDER_KEYS_MIGRATION, projectId, now());
    await deps.write(edited);
  }
  ledger.finish(PROVIDER_KEYS_MIGRATION, projectId, now());
}

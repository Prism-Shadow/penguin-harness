/**
 * The one-time migration of API keys that sit on single models (owner decision of 2026-12-23). A
 * key typed on a model used to be that model's alone; it is now stored on the model's group, and
 * so a key every keyed model of a group shares moves to the group once.
 *
 * Which keys move is provider-keys.ts's rule: every model that has a key keeps running on it, and
 * nothing moves where a model without one runs on another key today, is called without one, or
 * sends its requests to another host.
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
import { parseProjectConfigToml } from "@prismshadow/penguin-core";
import type { ProjectDataMigrations } from "@prismshadow/penguin-library-setting";
import { applyProviderKeyMoves, planProviderKeyMoves } from "./provider-keys.js";
import type { Env, ProviderKeyMove } from "./provider-keys.js";

type RawTable = Record<string, unknown>;

/** The ledger's name for this migration. */
export const PROVIDER_KEYS_MIGRATION = "2026-12-23-provider-keys";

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
  const moves = planProviderKeyMoves(table, env);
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

/** How often a file that changed under the edit is read afresh before the next start is left to it. */
const ATTEMPTS = 5;

/**
 * Migrates one Project unless the ledger records it finished. The file is read again right before
 * it is replaced; one saved in between is edited afresh, so that save is not lost. A failed write
 * leaves the migration begun and unfinished, for the next start to try again; the error reaches
 * the caller.
 */
export async function migrateProviderKeysOnce(deps: ProviderKeyMigrationDeps): Promise<void> {
  const { ledger, projectId, now } = deps;
  const progress = ledger.get(PROVIDER_KEYS_MIGRATION, projectId);
  if (progress !== null && progress.finishedAt !== null) return;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const source = await deps.read();
    const edited = source === null ? null : moveRowKeysToProviders(source, deps.env);
    if (edited === "unedited") {
      console.warn(
        `[provider-keys] ${projectId}: the config file could not be edited in place; its models keep their own API keys`,
      );
    } else if (edited !== null) {
      ledger.begin(PROVIDER_KEYS_MIGRATION, projectId, now());
      if ((await deps.read()) !== source) continue;
      await deps.write(edited);
    }
    ledger.finish(PROVIDER_KEYS_MIGRATION, projectId, now());
    return;
  }
  throw new Error("the config file kept changing while it was read");
}

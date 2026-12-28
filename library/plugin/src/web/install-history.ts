/**
 * Where this browser last installed plugins, per Project: which Agent took which plugin, and when.
 * The market reads it for two choices an app store makes for you (06 「插件库页」, 2026-12-08):
 *
 * - **Open** opens a plugin with the Agent that most recently installed it ({@link openingTarget}).
 * - **The install guide's location** starts on one Agent ({@link defaultLocation}): the General
 *   Agent, else the Agent last in use, else the one the last install went to.
 *
 * The server keeps no install time, so the record is this browser's: written when an install made
 * here succeeds, read best-effort (a browser that refuses storage simply has no record). An Agent
 * the record names that is gone, or no longer carries the plugin, is skipped; without a usable
 * record the current Agent stands in, then the first Agent in the list's order.
 *
 * Kept in `localStorage` under `penguin.pluginInstalls.<projectId>` as
 * `{ plugins: { [plugin]: { [targetKey]: ms } }, last: { keys: string[], at: ms } }`. A value that
 * does not parse is read as no record.
 */
import type { PluginsPageStorage } from "./plugin-groups";

const KEY_PREFIX = "penguin.pluginInstalls.";

/** One Project's record. */
export interface InstallHistory {
  /** When each Agent (by install-target key) last took each plugin, in ms. */
  plugins: Record<string, Record<string, number>>;
  /** The Agents the last install went to, and when. */
  last: { keys: string[]; at: number } | null;
}

const EMPTY: InstallHistory = { plugins: {}, last: null };

type Storage = PluginsPageStorage & { setItem: (key: string, value: string) => void };

function storageOf(storage: Storage | undefined): Storage | null {
  if (storage !== undefined) return storage;
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/** This Project's record, or an empty one when there is none or it does not parse. */
export function readInstallHistory(projectId: string, storage?: Storage): InstallHistory {
  try {
    const raw = storageOf(storage)?.getItem(KEY_PREFIX + projectId);
    if (raw === null || raw === undefined) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<InstallHistory>;
    const plugins =
      parsed.plugins !== null && typeof parsed.plugins === "object" ? parsed.plugins : {};
    const last =
      parsed.last !== null &&
      typeof parsed.last === "object" &&
      Array.isArray(parsed.last?.keys) &&
      typeof parsed.last?.at === "number"
        ? {
            keys: parsed.last.keys.filter((k): k is string => typeof k === "string"),
            at: parsed.last.at,
          }
        : null;
    return { plugins, last };
  } catch {
    return EMPTY;
  }
}

/** Notes that `keys` took `plugin` at `at`: both the plugin's own line and the last location. */
export function recordInstall(
  projectId: string,
  plugin: string,
  keys: readonly string[],
  at: number,
  storage?: Storage,
): void {
  if (keys.length === 0) return;
  const history = readInstallHistory(projectId, storage);
  const line = { ...(history.plugins[plugin] ?? {}) };
  for (const key of keys) line[key] = at;
  const next: InstallHistory = {
    plugins: { ...history.plugins, [plugin]: line },
    last: { keys: [...keys], at },
  };
  try {
    storageOf(storage)?.setItem(KEY_PREFIX + projectId, JSON.stringify(next));
  } catch {
    /* best-effort: this visit still made its choice */
  }
}

/**
 * The Agent a plugin opens with: of `candidates` (the targets that carry the whole plugin and can
 * be acted on, in the list's order), the one this browser saw take it most recently, else the
 * current Agent when it is one of them, else the first. Null when there is none.
 */
export function openingTarget(
  history: InstallHistory,
  plugin: string,
  candidates: readonly string[],
  currentKey: string | undefined,
): string | null {
  const line = history.plugins[plugin] ?? {};
  let best: string | null = null;
  for (const key of candidates) {
    const at = line[key];
    if (at !== undefined && (best === null || at > (line[best] ?? -Infinity))) best = key;
  }
  if (best !== null) return best;
  if (currentKey !== undefined && candidates.includes(currentKey)) return currentKey;
  return candidates[0] ?? null;
}

/**
 * The install guide's starting location, one Agent of those that can take the plugin
 * (`available`, in the list's order): the General Agent (`generalKey`, this server's built-in
 * one), else the current Agent — the one last in use — else the first the last install went to,
 * else the first that can. Null when no Agent can.
 */
export function defaultLocation(
  history: InstallHistory,
  available: readonly string[],
  currentKey: string | undefined,
  generalKey: string | undefined,
): string | null {
  for (const key of [generalKey, currentKey, ...(history.last?.keys ?? [])]) {
    if (key !== undefined && available.includes(key)) return key;
  }
  return available[0] ?? null;
}

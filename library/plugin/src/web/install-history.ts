/**
 * Where this browser last installed what, for a Project: the server keeps no install time. The
 * market opens a plugin with the Agent that took it last and starts the guide on a likely one. A
 * record that can't be read is none.
 */
const KEY_PREFIX = "penguin.pluginInstalls.";

/** One Project's record. */
export interface InstallHistory {
  /** When each Agent (by install-target key) last took each plugin, in ms. */
  plugins: Record<string, Record<string, number>>;
  /** The Agents the last install went to, and when. */
  last: { keys: string[]; at: number } | null;
}

const EMPTY: InstallHistory = { plugins: {}, last: null };

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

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

/** The one that took it last, else the current one, else the first; null without any. */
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

/** The General Agent, else the current one, else where the last install went, else the first. */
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

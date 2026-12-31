import type { PluginConfigEntry } from "@prismshadow/penguin-library-plugin/types";

/** What a group reports anew at every read. */
const LIVE = ["notices", "actions", "report", "backend", "unavailable"] as const;

/**
 * The live parts of `fresh` laid over the entries on screen, after something changed the machine;
 * their values stay, and so do drafts being edited. One that is no longer reported goes.
 */
export function withLiveParts(
  entries: readonly PluginConfigEntry[],
  fresh: readonly PluginConfigEntry[],
  parts: ReadonlyArray<(typeof LIVE)[number]> = LIVE,
): PluginConfigEntry[] {
  return entries.map((entry) => {
    const next = fresh.find((other) => other.name === entry.name);
    if (next === undefined) return entry;
    const merged = { ...entry };
    for (const part of parts) {
      delete merged[part];
      if (next[part] !== undefined) Object.assign(merged, { [part]: next[part] });
    }
    return merged;
  });
}

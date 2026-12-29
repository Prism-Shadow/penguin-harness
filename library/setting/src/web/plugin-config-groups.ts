/**
 * Which page draws a settings group (an entry of `/api/admin/plugin-config`): every group lands on
 * exactly one. A group a plugin declares is on that plugin's page, on whichever machine declares it
 * (lib/plugin-pages.ts). Of the host's own, the sandbox and Agent State History have pages, and the
 * rest are on plugin sources; so are the groups of a machine too old to name their plugins.
 */
import type { PluginConfigEntry } from "@prismshadow/penguin-library-plugin/types";
import { entryPlugin } from "./lib/plugin-pages";

/** The host's sandbox group: the Agent sandbox page. */
export const SANDBOX_GROUP = "sandbox";

/** The host's Agent State Git engine group: drawn on the Developer page. */
export const AGENT_STATE_HISTORY_GROUP = "agent-state-history";

/** A page of the Plugins group, as a settings group lands on it. */
export type GroupPage =
  { kind: "sources" } | { kind: "sandbox" } | { kind: "plugin"; plugin: string };

/**
 * The cards `page` draws from `entries` (one machine's answer): the groups standing on their own
 * there, each with the groups drawn inside it following it in the caller's members.
 */
export function cardsOn(
  page: GroupPage,
  entries: readonly PluginConfigEntry[],
): PluginConfigEntry[] {
  const names = new Set(entries.map((e) => e.name));
  // An entry whose parent is not listed stands on its own rather than disappearing.
  const own = entries.filter((e) => e.parent === undefined || !names.has(e.parent));
  return own.filter((entry) => {
    const plugin = entryPlugin(entry, entries);
    switch (page.kind) {
      case "plugin":
        return plugin === page.plugin;
      case "sandbox":
        return plugin === undefined && entry.name === SANDBOX_GROUP;
      case "sources":
        return (
          plugin === undefined &&
          entry.name !== SANDBOX_GROUP &&
          entry.name !== AGENT_STATE_HISTORY_GROUP
        );
    }
  });
}

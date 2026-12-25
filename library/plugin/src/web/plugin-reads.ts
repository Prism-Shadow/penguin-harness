/**
 * The plugin market's own server reads, kept for the page load (lib/read-store.ts), so a return
 * to the page starts from what it last showed and each answer is read again behind it:
 *
 * - `pluginLibrary`: a server's plugin library (`getPluginLibrary`), under {@link libraryKey}:
 *   this server's ({@link LIBRARY_KEY}), and a machine's for a conversation there. A server that
 *   re-assembled itself, or changed a plugin's module, may list others: its library turns stale.
 * - `pluginIndex`: the registry, every module plugin the deployment could ask for, under
 *   {@link INDEX_KEY}.
 * - `pluginMarket`: the market's curation — the selected plugins and the art — under
 *   {@link MARKET_KEY}.
 * - `installedPlugins`: what a server runs of the module plugins and what the Project's tables
 *   list for it — this server's own (machine null) and a machine's when it is in view — under
 *   {@link installedPluginsKey}.
 *
 * None is remembered across a reload: this server answers them in one request each. (Of a library,
 * the message box keeps its modes: the session library's prompt-modes.ts.) The per-Agent installs,
 * which a reload would otherwise lose for every machine, are agent-installs.ts.
 */
import type { InstalledPluginsResponse } from "@prismshadow/penguin-library-machine/contract";
import type {
  PluginIndexResponse,
  PluginLibraryResponse,
  PluginMarketResponse,
} from "@prismshadow/penguin-library-plugin/types";
import { useEffect } from "react";
import {
  getPluginIndex,
  getPluginLibrary,
  createReadStore,
  readKey,
  subscribeUserEvents,
  useRead,
} from "@prismshadow/penguin-web/internal";
import type { ReadState } from "@prismshadow/penguin-web/internal";

export const pluginLibrary = createReadStore<PluginLibraryResponse>({
  what: "the plugin library could not be read",
});
export const LIBRARY_KEY = "library";

/** The key of a server's plugin library: this server's (null) or a machine's. */
export const libraryKey = (machineId: string | null): string =>
  machineId === null ? LIBRARY_KEY : `${LIBRARY_KEY}\0${machineId}`;

subscribeUserEvents((event) => {
  const machineId = event.type === "machine_event" ? event.machineId : null;
  const news = event.type === "machine_event" ? event.event : event;
  if (
    news.type === "contributions_changed" ||
    news.type === "plugin_modules_changed" ||
    news.type === "resync_required"
  ) {
    const key = libraryKey(machineId);
    if (pluginLibrary.keys().includes(key)) pluginLibrary.invalidate(key);
  }
});

/**
 * A server's plugin library, for a reader beside the Plugins page (a composer): asked for when the
 * reader opens, unless answered within the last two seconds, and again when it turns stale.
 * `ask` false asks nothing yet and returns what is known. The reader doesn't render for the asking.
 */
export function usePluginLibrary(
  machineId: string | null,
  ask: boolean,
): ReadState<PluginLibraryResponse> {
  return useRead(pluginLibrary, libraryKey(machineId), () => getPluginLibrary(machineId), {
    enabled: ask,
    quiet: true,
  });
}

export const pluginIndex = createReadStore<PluginIndexResponse>();
export const INDEX_KEY = "index";

export const pluginMarket = createReadStore<PluginMarketResponse>();
export const MARKET_KEY = "market";

export const installedPlugins = createReadStore<InstalledPluginsResponse>();

/** The key of a server's module plugins for a Project: this server's (`machineId` null) or a machine's. */
export function installedPluginsKey(projectId: string, machineId: string | null): string {
  return readKey(projectId, machineId, "installed-plugins");
}

export const INDEX_RECHECK_MS = 3_000;

/** The index may initially answer from its embedded source while the published releases load. */
export function useLocalPluginIndex(enabled: boolean) {
  const registry = useRead(pluginIndex, enabled ? INDEX_KEY : null, () => getPluginIndex(), {
    minAgeMs: 0,
  });
  const pending = registry.error === null ? (registry.value?.pending?.length ?? 0) : 0;
  useEffect(() => {
    if (!enabled || registry.reading || pending === 0) return;
    const timer = setTimeout(() => pluginIndex.invalidate(INDEX_KEY), INDEX_RECHECK_MS);
    return () => clearTimeout(timer);
  }, [enabled, registry.reading, pending]);
  return registry;
}

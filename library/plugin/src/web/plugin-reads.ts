/**
 * The market's reads, kept for the page load: each server's library, the index, the curation, and
 * what each server runs. None outlives a reload: this server answers them in one request each.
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

/** Read when the reader opens, unless answered within two seconds, and again when stale. */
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

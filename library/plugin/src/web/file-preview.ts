import { isCompatibleWithPenguin } from "@prismshadow/penguin-core/plugin-index";
import type { PluginIndexResponse } from "../types";
import {
  getPluginLibrary,
  getInstalledPlugins,
  installPlugin,
  notifyPluginsChanged,
  useAuth,
} from "@prismshadow/penguin-web/internal";
import { installOnAgent, type AgentTarget } from "./agent-plugin-writes";
import {
  pluginLibrary,
  LIBRARY_KEY,
  useLocalPluginIndex,
  invalidatePluginIndex,
} from "./plugin-reads";

/** A tag is only a discovery hint. Files must still match the installed tab and its receipt. */
export function previewPluginFor(index: PluginIndexResponse | null, extension: string) {
  if (!index || !extension || index.pending?.length) return;
  const [entry, other] = index.plugins.filter(
    (p) =>
      p.keywords?.includes("preview-" + extension) &&
      !p.keywords.includes("internal") &&
      isCompatibleWithPenguin(p.compatible, index.penguinVersion) &&
      p.integrity &&
      p.channels?.some((c) => c.kind === "github" && c.url),
  );
  if (!entry || other) return;
  if (
    entry.localInstall &&
    (!entry.localInstall.libraryOnly || entry.localInstall.version !== entry.version)
  )
    return;
  return entry;
}

export function usePreviewPlugin(extension: string, machineId: string | null) {
  const { user } = useAuth();
  const index = useLocalPluginIndex(!!extension, machineId);
  const entry = previewPluginFor(index.value, extension);
  if (!entry || !entry.integrity) return;
  const integrity = entry.integrity;
  const workbenchId = entry.name.split("/").at(-1)!;
  const ready = !!entry.localInstall;
  return {
    entry,
    workbenchId,
    ready,
    allowed: ready || user?.isAdmin === true,
    async install(target: AgentTarget, signal: AbortSignal) {
      if (!ready) {
        // Scope the download to the Agent's server, not the fleet's shared table.
        const { machineId: local } = await getInstalledPlugins(target.projectId, machineId);
        signal.throwIfAborted();
        await installPlugin(
          target.projectId,
          entry.name + "@" + entry.version,
          local,
          machineId,
          integrity,
        );
        if (machineId === null) pluginLibrary.invalidate(LIBRARY_KEY);
        invalidatePluginIndex(machineId);
        notifyPluginsChanged(target.projectId);
      }
      signal.throwIfAborted();
      const library = await getPluginLibrary(machineId);
      const item = library.groups
        .flatMap((group) => group.plugins)
        .find((p) => p.package === entry.name);
      if (
        !item ||
        item.version !== entry.version ||
        item.workbenches?.length !== 1 ||
        item.workbenches[0]?.name !== workbenchId ||
        item.modules ||
        item.skills.length ||
        item.hooks.length ||
        item.mcpServers.length
      )
        throw Error("Expected one file preview");
      signal.throwIfAborted();
      const { lists } = await installOnAgent(target, [item.package]);
      const receipt = lists.workbenches?.find(
        (w) => w.name === workbenchId && w.plugin === item.name,
      );
      if (
        !receipt ||
        receipt.pluginVersion !== entry.version ||
        receipt.version !== item.workbenches[0].version
      )
        throw Error("Preview not installed");
      return receipt;
    },
  };
}

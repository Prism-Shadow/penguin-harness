/**
 * What each of the Project's machines offers the plugin market, read on that machine: its
 * library, its registry index and the server modules it runs. The answers are kept for the tab
 * (lib/catalog-storage.ts) as display data only — no file locations, no MCP setup or targets — so
 * a machine out of reach keeps its cards. Which rows they make, and where each row's actions go,
 * is market-rows.ts.
 */
import { useRef } from "react";
import type { InstalledPluginsResponse } from "@prismshadow/penguin-library-machine/contract";
import type { PluginGroupItem, PluginIndexEntry } from "@prismshadow/penguin-library-plugin/types";
import * as api from "@prismshadow/penguin-web/internal";
import { createCatalogStore, useMachineCatalogs } from "@prismshadow/penguin-web/internal";
import type { MachineMarketData } from "./market-rows";

interface StoredLibrary {
  groups: PluginGroupItem[];
  penguinVersion?: string;
}

interface StoredIndex {
  plugins: PluginIndexEntry[];
  penguinVersion?: string;
}

const libraries = createCatalogStore<StoredLibrary>(
  "plugin-libraries.v2",
  ({ groups, penguinVersion }) => ({
    ...(penguinVersion !== undefined ? { penguinVersion } : {}),
    groups: groups.map((group) => ({
      ...group,
      plugins: group.plugins.map((plugin) => {
        const {
          name,
          title,
          titleZh,
          description,
          descriptionZh,
          shortDescription,
          shortDescriptionZh,
          version,
          package: pkg,
          source,
          compatible,
          skills,
          workbenches,
          hooks,
          hookVersion,
          mcpServers,
        } = plugin;
        return {
          name,
          title,
          titleZh,
          description,
          descriptionZh,
          shortDescription,
          shortDescriptionZh,
          version,
          package: pkg,
          source,
          ...(compatible !== undefined ? { compatible } : {}),
          skills: skills.map(({ name, version, description }) => ({ name, version, description })),
          workbenches,
          hooks,
          hookVersion,
          mcpServers: mcpServers.map(({ name, transport, oauth, signIn }) => ({
            name,
            transport,
            oauth,
            signIn,
            setup: [],
            target: "",
          })),
        };
      }),
    })),
  }),
  (value) => value !== null && typeof value === "object" && Array.isArray(value.groups),
);
const indexes = createCatalogStore<StoredIndex>(
  "plugin-index.v2",
  ({ plugins, penguinVersion }) => ({
    ...(penguinVersion !== undefined ? { penguinVersion } : {}),
    plugins: plugins.map(
      ({
        name,
        title,
        titleZh,
        version,
        description,
        descriptionZh,
        shortDescription,
        shortDescriptionZh,
        authors,
        license,
        categories,
        compatible,
        localInstall,
        onlyOn,
      }) => ({
        name,
        title,
        titleZh,
        version,
        description,
        descriptionZh,
        shortDescription,
        shortDescriptionZh,
        authors,
        license,
        categories,
        ...(compatible !== undefined ? { compatible } : {}),
        localInstall,
        ...(onlyOn !== undefined ? { onlyOn } : {}),
      }),
    ),
  }),
  (value) => value !== null && typeof value === "object" && Array.isArray(value.plugins),
);
const deployments = createCatalogStore<InstalledPluginsResponse>(
  "plugin-deployments.v1",
  ({ machineId, plugins, shipped, restartPending }) => ({
    machineId,
    shipped,
    restartPending,
    file: "",
    plugins: plugins.map(
      ({ specifier, active, builtin, modules, replaces, everywhere, machines, here }) => ({
        specifier,
        active,
        builtin,
        modules,
        replaces,
        everywhere,
        machines,
        here,
      }),
    ),
  }),
  (value) => Array.isArray(value.plugins) && Array.isArray(value.shipped),
);

const loadLibrary = (_: string, id: string) =>
  api.getPluginLibrary(id).then(({ groups, penguinVersion }) => ({ groups, penguinVersion }));
const loadIndex = (_: string, id: string) =>
  api.getPluginIndex(id).then(({ plugins, penguinVersion }) => ({ plugins, penguinVersion }));

/** One machine's market as the page reads it: its answers (market-rows.ts), and how to ask again. */
export interface MachineMarket extends MachineMarketData {
  /** Out of reach, or one of its reads failed: its cards stand as last answered. */
  unavailable: boolean;
  /** Connected, and a read failed: asking again may help. */
  retryable: boolean;
  /** Connected and asked, with no answer yet about the modules it runs and no failure either. */
  runningPending: boolean;
  /** Asks the machine for all three again. */
  refresh: () => void;
  /** Asks the machine again for the modules it runs, and settles when it has answered. */
  rereadRunning: () => Promise<void>;
}

const NO_MACHINES: MachineMarket[] = [];

function sameMarketData(a: MachineMarket, b: MachineMarket): boolean {
  return (
    a.machineId === b.machineId &&
    a.label === b.label &&
    a.library === b.library &&
    a.index === b.index &&
    a.penguinVersion === b.penguinVersion &&
    a.running === b.running &&
    a.libraryLive === b.libraryLive &&
    a.indexLive === b.indexLive &&
    a.runningLive === b.runningLive &&
    a.unavailable === b.unavailable &&
    a.retryable === b.retryable &&
    a.runningPending === b.runningPending
  );
}

/**
 * Every machine's library, registry index and running modules, each read on that machine
 * through this server's proxy (lib/machine-catalogs.ts), in the machines list's order.
 * Keeps referential stability when no machine's data changed so downstream market memos hit.
 */
export function useMachineMarkets(projectId: string | null): MachineMarket[] {
  const libs = useMachineCatalogs(libraries, projectId, loadLibrary);
  const registry = useMachineCatalogs(indexes, projectId, loadIndex);
  const installed = useMachineCatalogs(deployments, projectId, api.getInstalledPlugins);
  const latestRef = useRef({ libs, registry, installed });
  latestRef.current = { libs, registry, installed };
  const prevRef = useRef<MachineMarket[]>(NO_MACHINES);

  if (libs.length === 0) {
    prevRef.current = NO_MACHINES;
    return NO_MACHINES;
  }

  const next = libs.map((library, i): MachineMarket => {
    const index = registry[i]!;
    const running = installed[i]!;
    const connected = library.machine.link === "connected";
    const failed = Boolean(library.error || running.error || index.error);
    const machineId = library.machine.machineId;
    return {
      machineId,
      label: library.machine.label,
      library: library.value?.groups ?? null,
      index: index.value?.plugins ?? null,
      penguinVersion:
        (index.live ? index.value?.penguinVersion : undefined) ??
        (library.live ? library.value?.penguinVersion : undefined) ??
        index.value?.penguinVersion ??
        library.value?.penguinVersion,
      running: running.value,
      libraryLive: library.live,
      indexLive: index.live,
      runningLive: running.live,
      unavailable: !connected || failed,
      retryable: connected && failed,
      runningPending: connected && running.value === null && running.error === null,
      refresh: () => {
        const cur = latestRef.current;
        const idx = cur.libs.findIndex((entry) => entry.machine.machineId === machineId);
        if (idx === -1) return;
        cur.libs[idx]!.refresh();
        cur.installed[idx]!.refresh();
        cur.registry[idx]!.refresh();
      },
      rereadRunning: () => {
        const cur = latestRef.current;
        const idx = cur.installed.findIndex((entry) => entry.machine.machineId === machineId);
        return idx === -1 ? Promise.resolve() : cur.installed[idx]!.reread();
      },
    };
  });

  const prev = prevRef.current;
  if (prev.length === next.length && next.every((item, i) => sameMarketData(prev[i]!, item))) {
    return prev;
  }
  prevRef.current = next;
  return next;
}

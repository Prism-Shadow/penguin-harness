/** Installing a library plugin on an Agent, updating it there and taking it off. */
import { useMemo, useState } from "react";
import { toast } from "@prismshadow/penguin-kit";
import type { PluginItem } from "@prismshadow/penguin-library-plugin/types";
import {
  S,
  agentDisplayName,
  toastApiError,
  toastFailure,
  toastInstall,
  toldFailure,
} from "@prismshadow/penguin-web/internal";
import {
  installOnAgent,
  toastWriteError,
  uninstallFromAgent,
  writeErrorText,
} from "./agent-plugin-writes";
import type { InstallTarget } from "./install-target";
import type { QuietWrite } from "./plugin-card-props";
import type { AgentInstalls, InstalledMap } from "./plugin-status";

const NO_INSTALLS: AgentInstalls = { skills: new Map(), hooks: new Map(), mcp: new Map() };

/** What an Agent holds with every part of `plugin` there, at the library's version, or gone. */
function withPlugin(installs: AgentInstalls, plugin: PluginItem, on: boolean): AgentInstalls {
  const skills = new Map(installs.skills);
  const hooks = new Map(installs.hooks);
  const mcp = new Map(installs.mcp);
  const workbenches = new Map(installs.workbenches);
  for (const { name, version } of plugin.workbenches ?? []) {
    if (on) workbenches.set(name, { plugin: plugin.name, version });
    else if (workbenches.get(name)?.plugin === plugin.name) workbenches.delete(name);
  }
  for (const { name, version } of plugin.skills) {
    if (on) skills.set(name, version);
    else skills.delete(name);
  }
  if (plugin.hooks.length > 0) {
    if (on) hooks.set(plugin.name, plugin.hookVersion ?? "");
    else hooks.delete(plugin.name);
  }
  for (const { name, transport, target, signIn } of plugin.mcpServers) {
    // It waits for nothing yet: the install's answer says what it really waits for.
    if (on)
      mcp.set(name, { name, transport, target, signIn, plugin: plugin.name, missingKeys: [] });
    else if (mcp.get(name)?.plugin === plugin.name) mcp.delete(name);
  }
  return { skills, hooks, mcp, workbenches };
}

export function useAgentWrites({
  projectId,
  known,
  targets,
  titleOf,
  reloadAgents,
}: {
  projectId: string | null;
  /** What each target holds, as its server last said. */
  known: InstalledMap;
  targets: readonly InstallTarget[];
  titleOf: (name: string) => string;
  /** Reads the Agent list of a machine (null: this server) again: counts and update marks. */
  reloadAgents: (machineId: string | null) => void;
}) {
  /** The writes under way, by target: shown as they will be. */
  const [writing, setWriting] = useState<InstalledMap>(() => new Map());
  const installed: InstalledMap = useMemo(
    () => (writing.size === 0 ? known : new Map([...known, ...writing])),
    [known, writing],
  );
  const placeOf = (key: string) => {
    const target = targets.find((t) => t.key === key);
    return {
      projectId: projectId ?? "",
      agentId: target?.agent.agentId ?? key,
      machineId: target?.machine?.machineId ?? null,
    };
  };

  /** One request for the whole plugin. What could not be removed is named; the rest is gone. */
  const toggle = async (key: string, plugin: PluginItem, on: boolean, report?: QuietWrite) => {
    const target = targets.find((t) => t.key === key);
    if (projectId === null || target === undefined || target.machine?.live === false) return false;
    const where = placeOf(key);
    const optimistic = withPlugin(installed.get(key) ?? NO_INSTALLS, plugin, on);
    setWriting((m) => new Map(m).set(key, optimistic));
    const name = agentDisplayName(target.agent);
    const agentName =
      target.machine === null ? name : S.plugins.onMachine(name, target.machine.label);
    try {
      if (on) {
        const done = await installOnAgent(where, [plugin.name]);
        if (report === undefined)
          toastInstall(
            `${S.plugins.installedToast(plugin.name, agentName)}${S.agent.takesEffectSuffix}`,
            plugin.name,
            done.modules,
            target.machine?.label,
          );
      } else {
        // "Nothing of it is here" is the state asked for, so it does not fail the uninstall.
        const outcome = await uninstallFromAgent(
          where,
          plugin.name,
          plugin,
          report?.deleteData ?? false,
        );
        if (report === undefined) toastRemoved(plugin.name, agentName, outcome);
        else report.onRemoved?.(outcome);
      }
    } catch (e) {
      if (report === undefined) toastWriteError(e, where.machineId);
      else report.onError(writeErrorText(e, where.machineId));
      return false;
    } finally {
      setWriting((m) =>
        m.get(key) === optimistic ? new Map([...m].filter(([other]) => other !== key)) : m,
      );
    }
    reloadAgents(where.machineId);
    return true;
  };

  /** Takes the library's copy on every Agent named: installing again is the update. */
  const update = async (name: string, keys: string[]) => {
    if (projectId === null || keys.length === 0) return;
    const results = await Promise.allSettled(
      keys.map((key) => installOnAgent(placeOf(key), [name])),
    );
    const failed = results.find((r) => r.status === "rejected");
    if (failed === undefined) toast.success(S.plugins.updatedToast(titleOf(name), keys.length));
    else toastApiError(failed.reason);
    // After a partial failure too: some Agent moved.
    for (const machineId of new Set(keys.map((key) => placeOf(key).machineId)))
      reloadAgents(machineId);
  };

  return {
    installed,
    toggle,
    update,
    forget: () => setWriting((m) => (m.size === 0 ? m : new Map())),
  };
}

function toastRemoved(
  name: string,
  agentName: string,
  outcome: Awaited<ReturnType<typeof uninstallFromAgent>>,
): void {
  const failed = outcome.kind === "removed" ? outcome.failed : [];
  if (failed.length === 0) {
    toast.success(`${S.plugins.uninstalledToast(name, agentName)}${S.agent.takesEffectSuffix}`);
    return;
  }
  const named = failed.map((f) => S.agentPlugins.failedPart(f.name, f.error));
  toastFailure(
    toldFailure(S.agentPlugins.uninstallPartly(name, named.join(S.todo.listSeparator)), {
      what: "a plugin's parts could not all be removed",
      facts: [["Plugin", name]],
      detail: failed.map((f) => `${f.name}: ${f.error}`).join("\n"),
    }),
  );
}

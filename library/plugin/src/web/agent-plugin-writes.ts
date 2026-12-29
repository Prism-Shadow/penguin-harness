/**
 * Installing and uninstalling a plugin on one Agent, for the market and the Agent's page: the
 * request on the Agent's server, and its answer in the shared store. What to say is the caller's.
 * An uninstall that finds nothing is done. A machine older than a request answers 404 with another
 * code: it needs an update. A plugin's server module comes along; on a machine this server lists
 * it, so the Agent is read once more a little later.
 */
import type {
  PluginItem,
  PluginModuleStatus,
  PluginUninstallResponse,
} from "@prismshadow/penguin-library-plugin/types";
import { toast } from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  ApiError,
  installWithModules,
  type AgentPluginInstall,
  type ModuleOutcome,
  apiErrorText,
  S,
  toastApiError,
} from "@prismshadow/penguin-web/internal";
import { agentInstalls, installsKey, rereadInstalls, withoutPlugin } from "./agent-installs";

/** The Agent a write is about, on the server it lives on. */
export interface AgentTarget {
  projectId: string;
  agentId: string;
  /** The machine the Agent lives on; null for this server. */
  machineId: string | null;
}

/** How long after this server listed a machine's module the Agent is read from it once more. */
const MACHINE_REREAD_MS = 3000;

/** Reads a machine's Agent again now and once more after {@link MACHINE_REREAD_MS}. */
function rereadAfterListing(target: AgentTarget): void {
  const { projectId, agentId, machineId } = target;
  rereadInstalls(projectId, machineId, agentId);
  setTimeout(() => rereadInstalls(projectId, machineId, agentId), MACHINE_REREAD_MS);
}

/** Reinstalling is an update. Throws what the request threw. */
export async function installOnAgent(
  target: AgentTarget,
  names: string[],
): Promise<AgentPluginInstall> {
  const { projectId, agentId, machineId } = target;
  const done = await installWithModules(target, names);
  agentInstalls.accept(installsKey(projectId, machineId, agentId), done.lists);
  // After the answer is taken: a read started before it would be outdated by it.
  if (done.listedOnMachine) rereadAfterListing(target);
  return done;
}

/** The install's rule for its server module, pressed as a button. */
export async function askModuleOnAgent(
  target: AgentTarget,
  mod: Pick<PluginModuleStatus, "plugin" | "package">,
): Promise<ModuleOutcome> {
  const { projectId, machineId } = target;
  if (machineId !== null) {
    try {
      await api.installPlugin(projectId, mod.package, machineId);
    } catch (e) {
      return { plugin: mod.plugin, action: "failed", reason: apiErrorText(e) };
    }
    rereadAfterListing(target);
    return { plugin: mod.plugin, action: "enabled" };
  }
  const res = await api.askPluginModule(projectId, mod.plugin);
  const action = res.moduleActions.find((a) => a.plugin === mod.plugin);
  // Nothing done is what an ask answers when the module already runs: as good as enabled.
  if (action === undefined) return { plugin: mod.plugin, action: "enabled" };
  return action.action === "failed"
    ? { plugin: mod.plugin, action: "failed", reason: action.reason ?? "" }
    : { plugin: mod.plugin, action: action.action };
}

/** Toasts what an ask for `title`'s server module came to. */
export function toastModuleAsked(title: string, outcome: ModuleOutcome): void {
  const words = S.agentPlugins.module.asked;
  switch (outcome.action) {
    case "enabled":
      toast.success(words.enabled(title));
      return;
    case "requested":
      toast.success(words.requested(title));
      return;
    case "blocked":
      toast.warning(words.blocked(title));
      return;
    case "failed":
      toast.warning(words.failed(title, outcome.reason));
      return;
    case "install-on-machine":
      toast.warning(words.onMachine(title));
      return;
  }
}

export type UninstallOutcome =
  | {
      kind: "removed";
      failed: NonNullable<PluginUninstallResponse["failed"]>;
      /** The workbench data folders the uninstall left in place. */
      keptData: NonNullable<PluginUninstallResponse["keptData"]>;
    }
  /** 404 `plugin_not_installed`: nothing of it was there, which is the state asked for. */
  | { kind: "nothing-left" };

/** Whether a failed request is the server saying the Agent carries nothing of the plugin. */
const nothingInstalled = (e: unknown): boolean =>
  e instanceof ApiError && e.status === 404 && e.code === "plugin_not_installed";

/** The workbenches' data stays unless `deleteData`. */
export async function uninstallFromAgent(
  target: AgentTarget,
  name: string,
  plugin: PluginItem | null,
  deleteData = false,
): Promise<UninstallOutcome> {
  const { projectId, agentId, machineId } = target;
  const res = await api
    .uninstallAgentPlugin(projectId, agentId, name, machineId, deleteData)
    .catch((e: unknown) => {
      if (nothingInstalled(e)) return null;
      throw e;
    });
  // What it removed is known; the Agent is read again to confirm it.
  const key = installsKey(projectId, machineId, agentId);
  const before = agentInstalls.get(key).value;
  if (before !== null && plugin !== null) agentInstalls.accept(key, withoutPlugin(before, plugin));
  rereadInstalls(projectId, machineId, agentId);
  return res === null
    ? { kind: "nothing-left" }
    : { kind: "removed", failed: res.failed ?? [], keptData: res.keptData ?? [] };
}

/** A 404 from a machine that is not `plugin_not_installed`: the machine is older than the request. */
export function isOutdatedMachine(e: unknown, machineId: string | null): boolean {
  return machineId !== null && e instanceof ApiError && e.status === 404 && !nothingInstalled(e);
}

/** Toasts a failed write: the machine-outdated sentence for such a machine, the API error otherwise. */
export function toastWriteError(e: unknown, machineId: string | null): void {
  if (isOutdatedMachine(e, machineId)) toast.error(S.errors.byCode.machine_outdated);
  else toastApiError(e);
}

/** The same failure in words, for a surface that says it in place of a toast (the install guide). */
export function writeErrorText(e: unknown, machineId: string | null): string {
  return isOutdatedMachine(e, machineId) ? S.errors.byCode.machine_outdated : apiErrorText(e);
}

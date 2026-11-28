/**
 * The installs and server changes the plugin market starts, kept for the page load rather than by
 * the page that started them: an install (the server's part — on this server, or on a machine's
 * list this server keeps — then adding the plugin to the agents chosen before it started), a
 * package update, a removal. A run goes on while the person moves from the grid to a plugin's page
 * and back, or leaves the market altogether, and every surface that shows the plugin reads where
 * it stands from here: its card's button and cover, its page's button, and the update on an
 * Agent's Plugins tab. Nothing is lost by closing or navigating; only the server can stop a
 * change, and it never does halfway (an install cannot be cancelled).
 *
 * One server change at a time per Project: the server re-assembles the App after each, so the
 * cards of the other plugins hold their button while one runs rather than queueing behind it.
 * Adding a plugin that is already on the server to agents changes nothing on the server and holds
 * nobody up.
 *
 * A run is keyed by the Project, the machine whose list it writes and the package. While it runs
 * it holds its last report: the server's stage and a channel download's amount, then how many of
 * the chosen agents have the plugin. A run that failed stays, with why and where it stopped, until
 * the next attempt or until it is dismissed; Retry runs again what had not happened — the whole
 * install when the server's part failed, else adding to the agents that did not take it, with the
 * same choice. One that finished leaves, and the reads it moved are read again or take its answer.
 *
 * The server's answer is this server's list for the Project, which the read store takes only while
 * nothing newer has been asked: a read that started or answered after the change started may
 * already know more than the change's answer, so the key is read again instead of overwritten.
 */
import { createStore } from "zustand/vanilla";
import { useStore } from "zustand/react";
import type { InstalledPluginsResponse, PluginItem } from "@prismshadow/penguin-server/api";
import { toastAttention, toastSuccess, type Failure } from "@prismshadow/penguin-ui";
import * as api from "../../api/endpoints";
import { ApiError } from "../../api/client";
import { apiErrorText } from "../../lib/api-error";
import { toastInstall, type ModuleOutcome } from "../../lib/agent-plugin-install";
import { failureOf, toldFailure } from "../../lib/failure";
import { notifyPluginsChanged } from "../../lib/project-change-events";
import { S } from "../../lib/strings";
import { toastApiError, toastFailure } from "../../lib/toast-api-error";
import { installOnAgent, isOutdatedMachine } from "./agent-plugin-writes";
import type { AttachProgress, DownloadProgress, InstallStep } from "./install-progress";
import {
  INDEX_KEY,
  LIBRARY_KEY,
  installedPlugins,
  installedPluginsKey,
  pluginIndex,
  pluginLibrary,
} from "./plugin-reads";
import { agentInstallable, stdioServers } from "./plugin-status";

/** What a change writes: which package, on which machine's list, for which Project. */
export interface ServerChange {
  projectId: string;
  /** The machine whose list it writes: this server's id, or a machine's. */
  machineId: string;
  specifier: string;
  /** True installs (or enables, or updates to `version`); false removes. */
  install: boolean;
  /** The release to install, when it is not the newest the sources offer. */
  version?: string;
  /** How a toast names the plugin. */
  title: string;
  /** A package update: its own words, and a failure said in a toast rather than kept. */
  update?: boolean;
  /** The bar's stages, when the caller draws one. */
  stages?: readonly InstallStep[];
}

/** An install that stopped: why, and where the reports stood when it did. */
export interface InstallFailure {
  /** The words and, for a failure rather than a refusal, the report they offer. */
  failure: Failure;
  stage: api.InstallStage | null;
  progress: DownloadProgress | null;
}

/** An agent the plugin is added to once it is on the server, as chosen before the install started. */
export interface AttachTarget {
  /** The install target's key: what the market's install map names it by. */
  key: string;
  agentId: string;
  /** The machine the agent lives on; null for this server. */
  machineId: string | null;
  /** How the words name it (with its machine, for a machine's agent). */
  name: string;
  /** The machine's alias, for what becomes of a server module there. */
  machineLabel?: string;
}

/** Adding the plugin to agents: to whom, and how the library plugin is found then. */
export interface AttachPlan {
  targets: readonly AttachTarget[];
  /**
   * The library plugin to add, read once the server has it (its library read again after an
   * install); null when the package carries nothing for agents — server modules alone. Throws,
   * with why, when the plugin is not there yet (a machine still fetching what it was handed).
   */
  plugin: () => Promise<PluginItem | null>;
  /**
   * The person saw, before confirming, the command each of its stdio servers runs: the plugin was
   * known then. Otherwise a plugin that turns out to bring one is not added without being read.
   */
  commandsShown: boolean;
}

/** One run as it stands: running, or one that failed and is kept until dismissed or retried. */
export interface ServerRun {
  projectId: string;
  machineId: string;
  specifier: string;
  install: boolean;
  update: boolean;
  phase: "running" | "failed";
  /** The part running or stopped: the server's, or adding to the agents. */
  step: "server" | "agents";
  /** The run has a server part. */
  server: boolean;
  /** The bar's stages, taken when the run started: they hold while the plugin's state moves. */
  stages: readonly InstallStep[] | null;
  stage: api.InstallStage | null;
  progress: DownloadProgress | null;
  /** Adding to the agents: how many have it, of how many; null before that part. */
  attach: AttachProgress | null;
  /** The agents still to add it to (all of them until the server's part is done). */
  plan: AttachPlan | null;
  failure: InstallFailure | null;
  /** What Retry runs: what had not happened, with the same choice; null for a change without. */
  retry: (() => Promise<boolean>) | null;
  /** When it started, for the read store's newer-answer check. */
  startedAt: number;
}

/** What the page that started a change adds once it lands, when it still can. */
export interface ServerChangeHooks {
  /** This server's id: a change for another machine reads that machine again. */
  selfId: string | undefined;
  /** Reads again what the machine named by the change runs (it applies the list on its own). */
  rereadMachine?: () => Promise<void>;
  /** Reads the Agent list again (an install may have landed Agent content). */
  reloadAgents?: () => Promise<unknown>;
  /** Reads a machine's Agent list again once the plugin was added to one of its agents. */
  reloadMachineAgents?: (machineId: string) => void;
}

/** An install: the server's part when the plugin is not there yet, then the agents. */
export interface InstallRequest {
  projectId: string;
  /** The machine whose list the server's part writes (this server's id for this server). */
  machineId: string;
  /** The run's name on that machine: the package, or a library plugin's name without one. */
  specifier: string;
  title: string;
  /** The server's part: install (or enable) the package; null when the server has it already. */
  server: { version?: string } | null;
  /** The agents to add it to; null for a plugin of server modules alone. */
  attach: AttachPlan | null;
  /** The bar's stages for this install (install-progress.ts `installPlan`). */
  stages: readonly InstallStep[];
}

const SEP = "\u0000";
export const runKey = (projectId: string, machineId: string, specifier: string) =>
  `${projectId}${SEP}${machineId}${SEP}${specifier}`;

const store = createStore<{ runs: Readonly<Record<string, ServerRun>> }>(() => ({ runs: {} }));

function put(key: string, run: ServerRun | null): void {
  store.setState(({ runs }) => {
    const next = { ...runs };
    if (run === null) delete next[key];
    else next[key] = run;
    return { runs: next };
  });
}

function patch(key: string, change: Partial<ServerRun>): void {
  const run = store.getState().runs[key];
  if (run !== undefined) put(key, { ...run, ...change });
}

/** A server change holds the Project's list: adding to agents does not. */
const holdsList = (run: ServerRun) => run.phase === "running" && run.step === "server";

/** The run of one package on one machine's list, running or failed; null without one. */
export function serverRun(
  projectId: string,
  machineId: string,
  specifier: string,
): ServerRun | null {
  return store.getState().runs[runKey(projectId, machineId, specifier)] ?? null;
}

/** The server change running in a Project, if one is. */
export function runningChange(projectId: string | null): ServerRun | null {
  if (projectId === null) return null;
  return (
    Object.values(store.getState().runs).find(
      (run) => run.projectId === projectId && holdsList(run),
    ) ?? null
  );
}

/** {@link serverRun}, kept current. */
export function useServerRun(
  projectId: string | null,
  machineId: string | undefined,
  specifier: string | undefined,
): ServerRun | null {
  return useStore(store, ({ runs }) =>
    projectId === null || machineId === undefined || specifier === undefined
      ? null
      : (runs[runKey(projectId, machineId, specifier)] ?? null),
  );
}

/** Every run of a Project, kept current: what the market's cards read theirs from. */
export function useServerRuns(projectId: string | null): Readonly<Record<string, ServerRun>> {
  const runs = useStore(store, (state) => state.runs);
  if (projectId === null) return {};
  return runs;
}

/** {@link runningChange}, kept current. */
export function useRunningChange(projectId: string | null): ServerRun | null {
  return useStore(store, ({ runs }) =>
    projectId === null
      ? null
      : (Object.values(runs).find((run) => run.projectId === projectId && holdsList(run)) ?? null),
  );
}

/** Forgets a failed run (its note's Dismiss); a running one stays. */
export function dismissServerFailure(
  projectId: string,
  machineId: string,
  specifier: string,
): void {
  const key = runKey(projectId, machineId, specifier);
  if (store.getState().runs[key]?.phase === "failed") put(key, null);
}

/** Runs a failed run again, with the choice it was started with; false when there is none. */
export async function retryServerRun(
  projectId: string,
  machineId: string,
  specifier: string,
): Promise<boolean> {
  const run = serverRun(projectId, machineId, specifier);
  if (run === null || run.phase !== "failed" || run.retry === null) return false;
  return run.retry();
}

/**
 * Takes the change's answer into this server's list for the Project, unless a read asked after
 * the change started is in flight or has answered: then that key is read again, and the newest
 * ask is what shows.
 */
function settleList(projectId: string, next: InstalledPluginsResponse, startedAt: number): void {
  const key = installedPluginsKey(projectId, null);
  const now = installedPlugins.get(key);
  if (!now.reading && (now.at === null || now.at <= startedAt)) installedPlugins.accept(key, next);
  else installedPlugins.invalidate(key);
}

/** A fresh run in the store. */
function fresh(
  change: Pick<ServerChange, "projectId" | "machineId" | "specifier" | "install" | "update">,
  parts: {
    server: boolean;
    plan: AttachPlan | null;
    stages: readonly InstallStep[] | null;
    startedAt: number;
  },
): ServerRun {
  const attaching = !parts.server && parts.plan !== null;
  return {
    projectId: change.projectId,
    machineId: change.machineId,
    specifier: change.specifier,
    install: change.install,
    update: change.update === true,
    phase: "running",
    step: attaching ? "agents" : "server",
    server: parts.server,
    stages: parts.stages,
    stage: null,
    progress: null,
    attach: attaching ? { added: 0, total: parts.plan!.targets.length } : null,
    plan: parts.plan,
    failure: null,
    retry: null,
    startedAt: parts.startedAt,
  };
}

/**
 * The server's part of a change, the run already in the store: the request, its reports into the
 * run, and the reads it moved. Throws what the request threw, with the last report it had made.
 */
async function serverPart(
  key: string,
  change: ServerChange,
  hooks: ServerChangeHooks,
  startedAt: number,
  last: { stage: api.InstallStage | null; progress: DownloadProgress | null },
): Promise<InstalledPluginsResponse> {
  const here = change.machineId === hooks.selfId;
  const next = change.install
    ? await api.installPluginStream(
        change.projectId,
        change.version ? `${change.specifier}@${change.version}` : change.specifier,
        change.machineId,
        (received, total) => {
          last.progress = { received, total };
          patch(key, { progress: last.progress });
        },
        (stage) => {
          last.stage = stage;
          last.progress = null;
          // A download belongs to one source: the next step's words replace its percent.
          patch(key, { stage, progress: null });
        },
      )
    : await api.uninstallPlugin(change.projectId, change.specifier, change.machineId);
  notifyPluginsChanged(change.projectId);
  // A machine is handed its part in the background: its card keeps the state it had until the
  // machine is asked again, and the tables' new answer is taken together with the machine's.
  if (!here && hooks.rereadMachine !== undefined) {
    await hooks.rereadMachine().catch(() => undefined);
  }
  settleList(change.projectId, next, startedAt);
  // What landed may carry Agent content: the library (and the registry's rows) are read again,
  // so the plugin can be added to its agents without a reload.
  if (change.install && here) {
    pluginLibrary.invalidate(LIBRARY_KEY);
    pluginIndex.invalidate(INDEX_KEY);
    void hooks.reloadAgents?.().catch(() => undefined);
  }
  return next;
}

/**
 * Runs a change on the server — a removal, a package update — unless one is already running in
 * its Project (then nothing happens and false is answered). The run is in the store from the first
 * moment; the page's hooks run once it lands, whether or not the page is still on screen — each
 * only reads again. A failed install is kept on the run with what Retry does; an update or a
 * removal that failed is said in a toast.
 */
export async function runServerChange(
  change: ServerChange,
  hooks: ServerChangeHooks,
): Promise<boolean> {
  if (runningChange(change.projectId) !== null) return false;
  const key = runKey(change.projectId, change.machineId, change.specifier);
  const startedAt = Date.now();
  put(key, fresh(change, { server: true, plan: null, stages: change.stages ?? null, startedAt }));
  // The server's last report, kept for a failure to say where the install stopped.
  const last = {
    stage: null as api.InstallStage | null,
    progress: null as DownloadProgress | null,
  };
  try {
    const next = await serverPart(key, change, hooks, startedAt, last);
    put(key, null);
    said(change, next);
    return true;
  } catch (e) {
    if (change.install && change.update !== true) {
      failServer(key, e, last, () => runServerChange(change, hooks));
    } else {
      put(key, null);
      if (change.update === true) {
        toastApiError(e, {
          what: "a plugin package could not be updated",
          text: S.plugins.packageUpdateFailed(change.title, apiErrorText(e)),
        });
      } else toastApiError(e);
    }
    return false;
  }
}

/** Keeps a run whose server part failed, stopped where the server last reported. */
function failServer(
  key: string,
  e: unknown,
  last: { stage: api.InstallStage | null; progress: DownloadProgress | null },
  retry: () => Promise<boolean>,
): void {
  patch(key, {
    phase: "failed",
    step: "server",
    stage: last.stage,
    progress: last.progress,
    failure: {
      failure: failureOf(e, { what: "a plugin could not be installed on the server" }),
      stage: last.stage,
      progress: last.progress,
    },
    retry,
  });
}

/**
 * An install as one run: the server's part when the plugin is not there yet, then — with no
 * further question — adding it to the agents chosen before it started. Answers whether it all
 * happened; nothing starts while another server change runs in the Project (an install with a
 * server part), or while this plugin's own run is under way.
 *
 * Adding to agents happens from here, not from the page, so it happens whether or not the page
 * is still on screen. A plugin that turns out to carry nothing for agents ends with the server's
 * part; one that turns out to bring a stdio server the person had not been shown ends there too,
 * and is said, so its command is read before it is added. An agent that did not take it keeps the
 * run, failed at that last stage, with Retry adding it to the agents that did not.
 */
export async function runInstall(
  request: InstallRequest,
  hooks: ServerChangeHooks,
): Promise<boolean> {
  const key = runKey(request.projectId, request.machineId, request.specifier);
  if (store.getState().runs[key]?.phase === "running") return false;
  if (request.server !== null && runningChange(request.projectId) !== null) return false;
  const change: ServerChange = {
    projectId: request.projectId,
    machineId: request.machineId,
    specifier: request.specifier,
    install: true,
    title: request.title,
    ...(request.server?.version !== undefined ? { version: request.server.version } : {}),
  };
  const startedAt = Date.now();
  const plan = request.attach !== null && request.attach.targets.length > 0 ? request.attach : null;
  put(
    key,
    fresh(change, { server: request.server !== null, plan, stages: request.stages, startedAt }),
  );
  let landed: InstalledPluginsResponse | null = null;
  if (request.server !== null) {
    const last = {
      stage: null as api.InstallStage | null,
      progress: null as DownloadProgress | null,
    };
    try {
      landed = await serverPart(key, change, hooks, startedAt, last);
    } catch (e) {
      failServer(key, e, last, () => runInstall(request, hooks));
      return false;
    }
  }
  if (plan === null) {
    put(key, null);
    if (landed !== null) said(change, landed);
    return true;
  }
  return attach(key, request, plan, hooks, landed);
}

/** The last stage of an install: the plugin added to each chosen agent, one after another. */
async function attach(
  key: string,
  request: InstallRequest,
  plan: AttachPlan,
  hooks: ServerChangeHooks,
  landed: InstalledPluginsResponse | null,
): Promise<boolean> {
  const total = plan.targets.length;
  patch(key, { step: "agents", stage: null, progress: null, attach: { added: 0, total } });
  const change = { projectId: request.projectId, specifier: request.specifier };
  let plugin: PluginItem | null;
  try {
    plugin = await plan.plugin();
  } catch (error) {
    failAttach(key, request, plan, hooks, [...plan.targets], error, null);
    return false;
  }
  if (plugin === null || !agentInstallable(plugin)) {
    // A package of server modules alone: the server's part was the whole install.
    put(key, null);
    if (landed !== null) said({ ...change, install: true, title: request.title }, landed);
    return true;
  }
  if (!plan.commandsShown && stdioServers(plugin).length > 0) {
    put(key, null);
    toastAttention(S.plugins.installModel.readCommandsFirst(request.title));
    return true;
  }
  // The agents' toast says the install; the server's part says only what went otherwise.
  if (landed !== null) said({ ...change, install: true, title: request.title }, landed, true);
  const failed: { target: AttachTarget; error: unknown }[] = [];
  const took: AttachTarget[] = [];
  let modules: readonly ModuleOutcome[] = [];
  for (const target of plan.targets) {
    try {
      const done = await installOnAgent(
        { projectId: request.projectId, agentId: target.agentId, machineId: target.machineId },
        [plugin.name],
      );
      if (modules.length === 0) modules = done.modules;
      took.push(target);
      patch(key, { attach: { added: took.length, total } });
    } catch (error) {
      failed.push({ target, error });
    }
  }
  // The counts, the update marks and the module's state are read off the Agent lists.
  if (took.some((t) => t.machineId === null)) void hooks.reloadAgents?.().catch(() => undefined);
  for (const machineId of new Set(
    took.flatMap((t) => (t.machineId === null ? [] : [t.machineId])),
  )) {
    hooks.reloadMachineAgents?.(machineId);
  }
  if (took.length > 0) {
    const names = took.map((t) => t.name).join(S.todo.listSeparator);
    toastInstall(
      `${S.plugins.installedToast(request.title, names)}${S.agent.takesEffectSuffix}`,
      plugin.name,
      modules,
      took[0]?.machineLabel,
    );
  }
  if (failed.length === 0) {
    put(key, null);
    return true;
  }
  const first = failed[0]!;
  failAttach(
    key,
    request,
    plan,
    hooks,
    failed.map((f) => f.target),
    isOutdatedMachine(first.error, first.target.machineId)
      ? new Error(S.errors.byCode.machine_outdated)
      : first.error,
    plugin,
  );
  return false;
}

/** Why, in words: the server's for its answer, the app's own for what it found itself. */
const reasonOf = (error: unknown): string =>
  error instanceof ApiError || !(error instanceof Error) ? apiErrorText(error) : error.message;

/**
 * Keeps a run whose last stage did not happen for some of its agents: why, said as exactly that,
 * and Retry adding the plugin to those agents alone, with the plugin it had found.
 */
function failAttach(
  key: string,
  request: InstallRequest,
  plan: AttachPlan,
  hooks: ServerChangeHooks,
  targets: readonly AttachTarget[],
  error: unknown,
  plugin: PluginItem | null,
): void {
  const names = targets.map((t) => t.name).join(S.todo.listSeparator);
  const rest: AttachPlan = {
    targets,
    plugin: plugin === null ? plan.plugin : () => Promise.resolve(plugin),
    commandsShown: plan.commandsShown,
  };
  patch(key, {
    phase: "failed",
    step: "agents",
    plan: rest,
    failure: {
      failure: failureOf(error, {
        what: "a plugin installed on the server could not be added to an agent",
        text: S.plugins.installModel.attachFailed(request.title, names, reasonOf(error)),
      }),
      stage: null,
      progress: null,
    },
    retry: () => runInstall({ ...request, server: null, attach: rest }, hooks),
  });
}

/**
 * The toast a landed change says: what the running process now has, a load failure included.
 * `quiet` leaves out a plain success, which the agents' toast says once the install is done.
 */
function said(
  change: Pick<ServerChange, "specifier" | "title" | "install" | "update" | "version">,
  next: InstalledPluginsResponse,
  quiet = false,
): void {
  const { specifier, title } = change;
  const row = next.plugins.find((p) => p.specifier === specifier);
  if (!change.install) {
    toastSuccess(S.common.saved);
    return;
  }
  const reason = row?.error ?? (change.update === true ? row?.unsatisfied?.reason : undefined);
  if (next.loading === true) toastSuccess(S.plugins.installModel.loadingToast(title));
  else if (reason !== undefined) {
    toastFailure(
      toldFailure(S.plugins.deploymentFailedToast(title, reason), {
        what: "a plugin failed to load after it was installed",
        facts: [["Plugin", specifier]],
        detail: reason,
      }),
    );
  } else if (change.update === true && change.version !== undefined) {
    toastSuccess(S.plugins.packageUpdated(title, change.version));
  } else if (next.installed?.from === "offline") {
    toastSuccess(S.plugins.installModel.offlineToast(title));
  } else if (!quiet) toastSuccess(S.plugins.deploymentInstalledToast(title));
}

/** Clears every run: a test's fresh start. */
export function resetServerRuns(): void {
  store.setState({ runs: {} });
}

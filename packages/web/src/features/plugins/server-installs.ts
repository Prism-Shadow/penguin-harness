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
 * An uninstall is the install run backwards, as one run too: off the agents chosen before it
 * started, one after another, then — when that was chosen as well — off the server, which stops
 * its module and deletes its files.
 *
 * A run is keyed by the Project, the machine whose list it writes and the package. While it runs
 * it holds its last report: the server's stage and the amount of a download the server makes
 * itself, then how many of the chosen agents have the plugin (or have lost it); and its log, a
 * line a step — the server's own lines, and the page's for each agent. A run that failed stays,
 * with why and where it stopped, until the next attempt or until it is dismissed; Retry runs
 * again what had not happened — the whole install when the server's part failed, else adding to
 * the agents that did not take it, with the same choice; for an uninstall, the agents it did not
 * leave and then the server — and the log carries on from where it stopped. One that finished
 * leaves, and the reads it moved are read again or take its answer.
 *
 * The server's answer is this server's list for the Project, which the read store takes only while
 * nothing newer has been asked: a read that started or answered after the change started may
 * already know more than the change's answer, so the key is read again instead of overwritten.
 */
import { createStore } from "zustand/vanilla";
import { useStore } from "zustand/react";
import type {
  InstalledPluginsResponse,
  PluginInstallLogLine,
  PluginItem,
} from "@prismshadow/penguin-server/api";
import { toastAttention, toastSuccess, type Failure } from "@prismshadow/penguin-ui";
import * as api from "../../api/endpoints";
import { ApiError } from "../../api/client";
import { apiErrorText } from "../../lib/api-error";
import { toastInstall, type ModuleOutcome } from "../../lib/agent-plugin-install";
import { failureOf, toldFailure } from "../../lib/failure";
import { notifyPluginsChanged } from "../../lib/project-change-events";
import { S } from "../../lib/strings";
import { toastApiError, toastFailure } from "../../lib/toast-api-error";
import { installOnAgent, isOutdatedMachine, uninstallFromAgent } from "./agent-plugin-writes";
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
  /** An uninstall: off the chosen agents, then off the server when that was chosen too. */
  uninstall: boolean;
  phase: "running" | "failed";
  /** The part running or stopped: the server's, or adding to the agents. */
  step: "server" | "agents";
  /** The run has a server part. */
  server: boolean;
  /** The bar's stages, taken when the run started: they hold while the plugin's state moves. */
  stages: readonly InstallStep[] | null;
  stage: api.InstallStage | null;
  progress: DownloadProgress | null;
  /**
   * Adding to the agents: how many have it, of how many; null before that part. An uninstall
   * counts the agents it has left the same way.
   */
  attach: AttachProgress | null;
  /** The agents still to add it to (all of them until the server's part is done). */
  plan: AttachPlan | null;
  /**
   * An uninstall's agents: those it takes it off while it runs, those that kept it once it
   * stopped; null for an install.
   */
  detach: readonly AttachTarget[] | null;
  failure: InstallFailure | null;
  /** What Retry runs: what had not happened, with the same choice; null for a change without. */
  retry: (() => Promise<boolean>) | null;
  /** When it started, for the read store's newer-answer check. */
  startedAt: number;
  /** What it has done so far, a line a step; a retry's lines follow the stopped attempt's. */
  log: readonly PluginInstallLogLine[];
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

/** The log of a run that ended, kept for the page load so its page can still show it. */
export interface FinishedRun {
  uninstall: boolean;
  log: readonly PluginInstallLogLine[];
}

const store = createStore<{
  runs: Readonly<Record<string, ServerRun>>;
  finished: Readonly<Record<string, FinishedRun>>;
}>(() => ({ runs: {}, finished: {} }));

function put(key: string, run: ServerRun | null): void {
  store.setState(({ runs }) => {
    const next = { ...runs };
    if (run === null) delete next[key];
    else next[key] = run;
    return { runs: next };
  });
}

/** A run that ended leaves the store; its log stays, as the plugin's last. */
function finish(key: string): void {
  const run = store.getState().runs[key];
  put(key, null);
  if (run === undefined || run.log.length === 0) return;
  store.setState(({ finished }) => ({
    finished: { ...finished, [key]: { uninstall: run.uninstall, log: run.log } },
  }));
}

function patch(key: string, change: Partial<ServerRun>): void {
  const run = store.getState().runs[key];
  if (run !== undefined) put(key, { ...run, ...change });
}

/** Adds a line to a run's log: the server's own, as it sent it. */
function heard(key: string, line: PluginInstallLogLine): void {
  const run = store.getState().runs[key];
  if (run !== undefined) put(key, { ...run, log: [...run.log, line] });
}

/** Adds a line of the page's own to a run's log, timed now. */
function say(key: string, level: PluginInstallLogLine["level"], text: string): void {
  heard(key, { at: Date.now(), level, text });
}

/** Ends a stopped run's log on why, unless the server's last line said it already. */
function sayFailure(key: string, error: unknown): void {
  if (store.getState().runs[key]?.log.at(-1)?.level !== "error") say(key, "error", reasonOf(error));
}

/** The log a new attempt starts from: a retry's carries on from the attempt that stopped. */
function carried(key: string): PluginInstallLogLine[] {
  const run = store.getState().runs[key];
  if (run?.phase !== "failed" || run.log.length === 0) return [];
  return [...run.log, { at: Date.now(), level: "info", text: S.plugins.installModel.log.again }];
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

/** The logs of the runs that ended in this page load, by run key ({@link runKey}), kept current. */
export function useFinishedRuns(): Readonly<Record<string, FinishedRun>> {
  return useStore(store, (state) => state.finished);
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
    log: readonly PluginInstallLogLine[];
  },
): ServerRun {
  const attaching = !parts.server && parts.plan !== null;
  return {
    projectId: change.projectId,
    machineId: change.machineId,
    specifier: change.specifier,
    install: change.install,
    update: change.update === true,
    uninstall: false,
    phase: "running",
    step: attaching ? "agents" : "server",
    server: parts.server,
    stages: parts.stages,
    stage: null,
    progress: null,
    attach: attaching ? { added: 0, total: parts.plan!.targets.length } : null,
    plan: parts.plan,
    detach: null,
    failure: null,
    retry: null,
    startedAt: parts.startedAt,
    log: parts.log,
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
        {
          onProgress: (received, total) => {
            last.progress = { received, total };
            patch(key, { progress: last.progress });
          },
          onStage: (stage) => {
            last.stage = stage;
            last.progress = null;
            // A download belongs to one source: the next step's words replace its percent.
            patch(key, { stage, progress: null });
          },
          onLog: (line) => heard(key, line),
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
  put(
    key,
    fresh(change, {
      server: true,
      plan: null,
      stages: change.stages ?? null,
      startedAt,
      log: carried(key),
    }),
  );
  // The server's last report, kept for a failure to say where the install stopped.
  const last = {
    stage: null as api.InstallStage | null,
    progress: null as DownloadProgress | null,
  };
  try {
    const next = await serverPart(key, change, hooks, startedAt, last);
    finish(key);
    said(change, next);
    return true;
  } catch (e) {
    if (change.install && change.update !== true) {
      failServer(key, e, last, () => runServerChange(change, hooks));
    } else {
      finish(key);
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
  sayFailure(key, e);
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
    fresh(change, {
      server: request.server !== null,
      plan,
      stages: request.stages,
      startedAt,
      log: carried(key),
    }),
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
    finish(key);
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
    finish(key);
    if (landed !== null) said({ ...change, install: true, title: request.title }, landed);
    return true;
  }
  if (!plan.commandsShown && stdioServers(plugin).length > 0) {
    finish(key);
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
      say(key, "info", S.plugins.installModel.log.added(target.name));
      patch(key, { attach: { added: took.length, total } });
    } catch (error) {
      failed.push({ target, error });
      say(
        key,
        "error",
        S.plugins.installModel.log.addFailed(target.name, attachReason(error, target)),
      );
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
    finish(key);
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

/** Why an agent's write failed: a machine older than the request says so, as the toast would. */
const attachReason = (error: unknown, target: Pick<AttachTarget, "machineId">): string =>
  isOutdatedMachine(error, target.machineId) ? S.errors.byCode.machine_outdated : reasonOf(error);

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
  // A plugin that could not be read stopped before any agent, so nothing has said why yet.
  if (plugin === null) sayFailure(key, error);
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

/** An uninstall: off the agents chosen before it started, then off the server when chosen too. */
export interface UninstallRequest {
  projectId: string;
  /** The machine whose copy it is: this server's id, or a machine's (its card's). */
  machineId: string;
  /** The package (or a library plugin's name without one), as the run is keyed. */
  specifier: string;
  title: string;
  /**
   * The library plugin the agents carry: its name, and its entry when the page has it (what the
   * page drops from the Agent's lists at once); null for a plugin of server modules alone.
   */
  plugin: { name: string; item: PluginItem | null } | null;
  /** The agents to take it off, in the order they were listed. */
  targets: readonly AttachTarget[];
  /**
   * Off the server too: the server to ask, null for this one (a machine is asked through this
   * server's tunnel, and its listing in this Project's table for it goes as well). Null, the
   * server keeps it.
   */
  server: { machine: string | null } | null;
  /** The bar's stages (install-progress.ts `uninstallPlan`). */
  stages: readonly InstallStep[];
  /** Reads again what the uninstall moved, whether or not it all went. */
  reread: () => void;
}

/**
 * An uninstall as one run, the install backwards: off each chosen agent in turn, then — with no
 * further question — off the server when that was chosen, which takes it from every other agent
 * there too, stops its module and deletes its files. Answers whether it all happened; nothing
 * starts while this plugin's own run is under way, or, for one that leaves the server, while
 * another server change runs in the Project.
 *
 * An agent that keeps it — the request failed, or a part would not go — is said in the log as it
 * happens; the run goes on through the other agents and then stops before the server, failed,
 * with Retry taking it off the agents that kept it and then the server. A server that refuses or
 * fails keeps the run failed at its last stage, with Retry asking the server again. Parts the
 * server could not delete from another agent are said in a toast: the package is gone by then,
 * so there is nothing left to retry.
 */
export async function runUninstall(request: UninstallRequest): Promise<boolean> {
  const key = runKey(request.projectId, request.machineId, request.specifier);
  if (store.getState().runs[key]?.phase === "running") return false;
  if (request.server !== null && runningChange(request.projectId) !== null) return false;
  const words = S.plugins.installModel;
  const targets = request.plugin === null ? [] : request.targets;
  const total = targets.length;
  const log = carried(key);
  put(key, {
    ...fresh(
      {
        projectId: request.projectId,
        machineId: request.machineId,
        specifier: request.specifier,
        install: false,
      },
      {
        server: request.server !== null,
        plan: null,
        stages: request.stages,
        startedAt: Date.now(),
        log,
      },
    ),
    uninstall: true,
    detach: targets,
    step: total > 0 ? "agents" : "server",
    attach: total > 0 ? { added: 0, total } : null,
  });
  const kept: AttachTarget[] = [];
  // Why the first agent that kept it did, for the stopped run's words.
  let why: string | null = null;
  let left = 0;
  for (const target of targets) {
    try {
      const outcome = await uninstallFromAgent(
        { projectId: request.projectId, agentId: target.agentId, machineId: target.machineId },
        request.plugin!.name,
        request.plugin!.item,
      );
      const stayed = outcome.kind === "removed" ? outcome.failed : [];
      if (stayed.length > 0) {
        for (const part of stayed) {
          say(key, "error", words.log.partStayed(target.name, part.name, part.error));
        }
        why ??= stayed
          .map((part) => S.agentPlugins.failedPart(part.name, part.error))
          .join(S.todo.listSeparator);
        kept.push(target);
        continue;
      }
      say(
        key,
        "info",
        outcome.kind === "nothing-left"
          ? words.log.nothingOn(target.name)
          : words.log.removed(target.name),
      );
      left += 1;
      patch(key, { attach: { added: left, total } });
    } catch (error) {
      const reason = attachReason(error, target);
      say(key, "error", words.log.removeFailed(target.name, reason));
      why ??= reason;
      kept.push(target);
    }
  }
  const names = (list: readonly AttachTarget[]) =>
    list.map((t) => t.name).join(S.todo.listSeparator);
  if (kept.length > 0) {
    request.reread();
    const reason = why ?? "";
    const text = words.uninstallFailed(request.title, names(kept), reason);
    patch(key, {
      phase: "failed",
      detach: kept,
      failure: {
        failure: toldFailure(text, {
          what: "a plugin could not be removed from an agent",
          facts: [["Plugin", request.specifier]],
          detail: reason,
        }),
        stage: null,
        progress: null,
      },
      retry: () => runUninstall({ ...request, targets: kept }),
    });
    return false;
  }
  let elsewhere = 0;
  if (request.server !== null) {
    const machine = request.server.machine;
    patch(key, { step: "server", attach: null });
    say(key, "info", words.log.fromServer);
    try {
      if (machine !== null)
        await api.uninstallPlugin(request.projectId, request.specifier, machine);
      const done = await api.uninstallPluginFromServer(request.specifier, machine);
      // A machine older than the log answers without one.
      for (const line of done.log ?? []) heard(key, line);
      notifyPluginsChanged(request.projectId);
      if (machine === null) dropFromReads(request);
      elsewhere = done.agents.length;
      const stayed = done.agents.flatMap((a) =>
        (a.failed ?? []).map((f) =>
          S.agentPlugins.failedPart(`${a.agentName} · ${f.name}`, f.error),
        ),
      );
      if (stayed.length > 0) {
        finish(key);
        request.reread();
        toastFailure(
          toldFailure(words.uninstalledPartly(request.title, stayed.join(S.todo.listSeparator)), {
            what: "a plugin's parts could not all be removed from the server's agents",
            facts: [["Plugin", request.specifier]],
            detail: stayed.join("\n"),
          }),
        );
        return true;
      }
    } catch (error) {
      sayFailure(key, error);
      request.reread();
      patch(key, {
        phase: "failed",
        failure: {
          failure: failureOf(error, {
            what: "a plugin could not be uninstalled from the server",
            text: words.serverUninstallFailed(request.title, reasonOf(error)),
          }),
          stage: null,
          progress: null,
        },
        retry: () => runUninstall({ ...request, targets: [] }),
      });
      return false;
    }
  }
  finish(key);
  request.reread();
  toastSuccess(
    request.server !== null
      ? words.uninstalledToast(request.title, total + elsewhere)
      : `${S.plugins.uninstalledToast(request.title, names(targets))}${S.agent.takesEffectSuffix}`,
  );
  return true;
}

/**
 * What an uninstall took off this server, dropped from the reads the market draws at once, so the
 * button lands on Install rather than passing through what the old reads still say; the reads
 * that follow confirm it.
 */
function dropFromReads(request: UninstallRequest): void {
  const name = request.plugin?.name;
  const library = pluginLibrary.get(LIBRARY_KEY).value;
  if (library !== null && name !== undefined) {
    pluginLibrary.accept(LIBRARY_KEY, {
      ...library,
      groups: library.groups.map((g) => ({
        ...g,
        plugins: g.plugins.filter((p) => p.name !== name),
      })),
    });
  }
  const key = installedPluginsKey(request.projectId, null);
  const list = installedPlugins.get(key).value;
  if (list !== null) {
    installedPlugins.accept(key, {
      ...list,
      plugins: list.plugins.filter((p) => p.specifier !== request.specifier),
    });
  }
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
  store.setState({ runs: {}, finished: {} });
}

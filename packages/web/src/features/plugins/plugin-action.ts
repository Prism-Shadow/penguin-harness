/**
 * A plugin's one action button, as its card, its row and its page show it (pure decisions, unit
 * tested): what the button says and what a press does, read off where the plugin stands for this
 * reader. Every surface shows the same button in the same state, the way a store's Install / Open
 * button is one button on the list and on the app's page.
 *
 * In order, the first that holds:
 *
 * - **running** — an install of it (or a server change, or an uninstall) is under way: the step
 *   it is at, in the button's one-line words — a download only its percent, the bar and the cover
 *   saying the rest — over the run's staged bar; a press says more, in the popover.
 * - **failed** — its last install (or uninstall) stopped: Retry, which runs again what had not
 *   happened, with the same choice, without asking again.
 * - **package-update** — an admin, and the sources offer a newer release of the package this
 *   server holds: "Update to vX", confirmed before it runs.
 * - **update** — Agents of the Project carry an older copy: Update, confirmed (it overwrites).
 * - **install** — nothing of it in use yet: Install. A press opens the popover with the one
 *   decision it needs (the agents, pre-selected), then the install runs to the end; enabling a
 *   module the build ships, with nothing for agents, needs no decision and starts at once.
 * - **add** — an admin installed it on the server and no agent has it yet: "Add to agent", the
 *   same popover, the run only adding it.
 * - **open** — a workbench of it is installed on an Agent of this server: Open.
 * - **quick** — an agent here has it and it has a quick start: Quick start, on that agent.
 * - **agents** — some Agents carry it and there is nothing to open or start: how many, which
 *   opens the list of agents.
 * - **server** — a server module: its state in a word ("Installed on server", "Failed to load").
 * - **ask** — a member, and the plugin is not on the server: Install, whose popover says only an
 *   admin installs on the server and offers to ask one.
 *
 * Until this server has said what its own Agents (or its tables) hold, the button is Install,
 * held (`pending`): a count the first answer would overturn is not shown.
 */
import { S } from "../../lib/strings";
import type { ModuleState, PluginStatus } from "./plugin-status";
import {
  installStepWords,
  uninstallStepWords,
  type AttachProgress,
  type DownloadProgress,
} from "./install-progress";
import type { InstallStage } from "../../api/endpoints";

/** What the server's part of an install is for this plugin and this reader. */
export type ServerStep =
  /** On the server already (or, for a module, running for this Project). */
  | "done"
  /** Not on the server: an admin installs it. */
  | "install"
  /** A server module the build ships, not run by this Project yet: an admin enables it. */
  | "enable"
  /** Not on the server: a member asks an admin. */
  | "ask"
  /** Listed, but the selected machine has not reported a running module. */
  | "unavailable";

export type PluginActionKind =
  | "pending"
  | "running"
  | "failed"
  | "package-update"
  | "update"
  | "install"
  | "add"
  | "open"
  | "quick"
  | "agents"
  | "server"
  | "ask";

export interface PluginAction {
  kind: PluginActionKind;
  label: string;
  /** The words a screen reader hears, where the label shortens them (a download's percent). */
  name?: string;
  /** The button runs nothing: pending, or another plugin's server change is running. */
  disabled: boolean;
  /** Why it is held, said on hover. */
  hint?: string;
  /** The button's accent: the next thing to do. A settled state reads in the neutral box. */
  primary: boolean;
}

/** What the button is read from. */
export interface PluginActionInputs {
  /** This server's answer about its own Agents (or its tables) is not in yet. */
  pending: boolean;
  /** This plugin's install or server change, as the store holds it; null without one. */
  run: {
    phase: "running" | "failed";
    stage: InstallStage | null;
    progress: DownloadProgress | null;
    /** Adding to the chosen agents; null before that part. */
    attach: AttachProgress | null;
    /** An uninstall, at the agents or at the server. */
    uninstall?: { step: "agents" | "server" } | undefined;
  } | null;
  /** Another plugin's server change is running in the Project: one at a time. */
  blocked: boolean;
  isAdmin: boolean;
  server: ServerStep;
  /** It has something for Agents (Skills, hooks, MCP servers, workbenches). */
  agentContent: boolean;
  /** Its library plugin is on this server, so it can go on an Agent now. */
  onServer: boolean;
  /** An admin put it on the server (it does not ship with the build). */
  installedByAdmin: boolean;
  /** A module the build ships whose library plugin also carries Agent content. */
  shippedHybrid: boolean;
  /** How many Agents carry it. */
  agents: number;
  /** How many reachable Agents carry an older copy. */
  behind: number;
  /** The release an admin can update this server's package to; null without one. */
  packageUpdate: string | null;
  /** A workbench of it opens here. */
  canOpen: boolean;
  /** An agent here has all of it and it has a quick start. */
  canQuickStart: boolean;
  /** Its server module's state, when it is one. */
  module: ModuleState | undefined;
  status: PluginStatus;
}

export function pluginAction(input: PluginActionInputs): PluginAction {
  const run = input.run;
  if (run?.phase === "running" && run.uninstall !== undefined) {
    const words = uninstallStepWords(run.uninstall.step, null);
    return {
      kind: "running",
      label: uninstallStepWords(run.uninstall.step, null, true),
      name: words,
      disabled: false,
      primary: false,
    };
  }
  if (run?.phase === "running") {
    const words = installStepWords(
      run.progress,
      run.stage,
      true,
      false,
      run.attach === null ? null : "",
    );
    const total = run.attach === null ? run.progress?.total : null;
    return {
      kind: "running",
      label:
        run.progress != null && total != null && total > 0
          ? percentOf(run.progress.received, total)
          : words,
      name: words,
      disabled: false,
      primary: false,
    };
  }
  if (input.pending) {
    return { kind: "pending", label: S.skills.install, disabled: true, primary: true };
  }
  const held = input.blocked;
  if (run?.phase === "failed") {
    return { kind: "failed", label: S.common.retry, disabled: held, primary: true };
  }
  if (input.packageUpdate !== null && input.isAdmin) {
    return {
      kind: "package-update",
      label: S.plugins.updatePackageTo(input.packageUpdate),
      disabled: held,
      primary: true,
    };
  }
  if (input.behind > 0) {
    return { kind: "update", label: S.skills.updateAction, disabled: held, primary: true };
  }
  if (input.shippedHybrid && input.server === "enable") {
    return { kind: "install", label: S.skills.install, disabled: held, primary: true };
  }
  if (input.agentContent && input.onServer) {
    if (input.agents === 0) {
      return input.installedByAdmin
        ? { kind: "add", label: S.plugins.installModel.addToAgents, disabled: false, primary: true }
        : { kind: "install", label: S.skills.install, disabled: false, primary: true };
    }
    if (input.canOpen) {
      return { kind: "open", label: S.plugins.openApp, disabled: false, primary: false };
    }
    if (input.canQuickStart) {
      return { kind: "quick", label: S.skills.quickInvoke, disabled: false, primary: false };
    }
    return {
      kind: "agents",
      label: S.plugins.marketAgentInstalls(input.agents),
      disabled: false,
      primary: false,
    };
  }
  if (input.module === "active" || input.module === "pending") {
    if (input.server === "done" && !input.agentContent) {
      return {
        kind: "server",
        label: S.plugins.marketServerInstalled,
        disabled: false,
        primary: false,
      };
    }
  }
  if (input.module !== undefined && input.module !== "none" && !input.agentContent) {
    return {
      kind: "server",
      label: S.plugins.status[input.status],
      disabled: false,
      primary: false,
    };
  }
  if (input.server === "ask") {
    return { kind: "ask", label: S.skills.install, disabled: false, primary: true };
  }
  return { kind: "install", label: S.skills.install, disabled: held, primary: true };
}

/** A download's amount on the button: its percent alone. */
const percentOf = (received: number, total: number) => `${Math.floor((received / total) * 100)}%`;

/** Whether a press on this state can start an install, so the button holds room for its steps. */
const RUNS: ReadonlySet<PluginActionKind> = new Set([
  "running",
  "failed",
  "package-update",
  "install",
  "add",
]);

/**
 * Every label the button of one plugin may show from its state, so the button is as wide as the
 * widest from the first frame and a press that starts an install moves nothing beside it: the
 * action, and — where a press may start an install — each step's words with the widest percent,
 * and Retry. A settled button is as wide as its own words.
 */
export function actionSizes(action: PluginAction): string[] {
  if (!RUNS.has(action.kind)) return [action.label];
  const words = S.plugins.installModel.stepShort;
  return [
    action.label,
    S.skills.install,
    words.checking,
    words.installing,
    words.loading,
    words.adding,
    words.removing,
    words.removingServer,
    S.plugins.downloading(null),
    percentOf(1, 1),
    S.common.retry,
  ];
}

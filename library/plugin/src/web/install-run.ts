/**
 * An install as one run (06 「插件库页」 安装导引, 2026-12-09): the steps it will take, in order,
 * and how each stands. The guide's Install starts it and it goes on by itself to the end — the
 * server's part, the library reading it, each chosen Agent, the plugin's apps — so a plugin with a
 * workbench needs no second Install. A failed step stops the run there; Retry picks it up at that
 * step, and what is done stays done.
 *
 * Pure: the plan, a step's name, the next step to run, and the log's lines. The guide runs it
 * (use-install-run.ts) against the page's server install and the Agent writes.
 */
import { S } from "@prismshadow/penguin-web/internal";

/** What a step does. */
export type RunStepKind =
  /** Download the package into this server's plugin library (npm, an archive or a release). */
  | "fetch"
  /** Start the package's server modules (the App re-assembles); `enable` for one the build ships. */
  | "modules"
  | "enable"
  /** List it for a machine, which downloads it from its own sources. */
  | "handoff"
  /** Wait until that machine's library has it. */
  | "machineLibrary"
  /** Add it to one Agent. */
  | "agent"
  /** Create a blank Agent that carries it (the location's 「新建空白 Agent」). */
  | "newAgent"
  /** Load its workbenches on the Agents that took it. */
  | "apps";

export interface RunStep {
  /** Stable for the run: `agent:<target key>` for an Agent's, the kind for the rest. */
  key: string;
  kind: RunStepKind;
  /** The Agent's target key, for an `agent` step. */
  target?: string;
}

/** `stopped`: the step a cancel stopped the run at (every other step is pending again). */
export type RunStepState = "pending" | "current" | "done" | "failed" | "stopped";

/** What the plan is made from: what the server still has to do, where, and for whom. */
export interface RunPlanInput {
  server: "install" | "enable" | "none";
  /** The install is for another machine, which fetches the package itself. */
  remote: boolean;
  /** The package carries server modules; null while nobody has read it. */
  modules: boolean | null;
  /** The chosen Agents' target keys, in the order they were listed; {@link NEW_AGENT} for a new one. */
  agents: readonly string[];
  /** It carries a workbench; null while nobody has read it. */
  workbench: boolean | null;
}

/**
 * The run's steps, only those that will happen: a step the plan cannot know of yet (a server
 * module of a package not downloaded) is not listed rather than listed and then dropped, so the
 * column never changes shape while it runs.
 */
/** The location's 「新建空白 Agent」, as a chosen target: the run creates it. */
export const NEW_AGENT = "+new";

export function planRun(input: RunPlanInput): RunStep[] {
  const steps: RunStep[] = [];
  if (input.server === "install" && input.remote) {
    steps.push({ key: "handoff", kind: "handoff" });
    if (input.agents.length > 0) steps.push({ key: "machineLibrary", kind: "machineLibrary" });
  } else if (input.server === "install") {
    steps.push({ key: "fetch", kind: "fetch" });
    if (input.modules === true) steps.push({ key: "modules", kind: "modules" });
  } else if (input.server === "enable") {
    steps.push({ key: "enable", kind: "enable" });
  }
  for (const target of input.agents) {
    steps.push(
      target === NEW_AGENT
        ? { key: "newAgent", kind: "newAgent" }
        : { key: `agent:${target}`, kind: "agent", target },
    );
  }
  if (input.workbench === true && input.agents.length > 0) {
    steps.push({ key: "apps", kind: "apps" });
  }
  return steps;
}

/** A step's name: fixed for the run, whatever its state. */
export function stepName(
  step: RunStep,
  names: { machine: string; agent: (key: string) => string; newAgent?: string },
) {
  const words = S.plugins.run;
  switch (step.kind) {
    case "fetch":
      return words.fetch;
    case "modules":
      return words.modules;
    case "enable":
      return words.enable;
    case "handoff":
      return words.handoff(names.machine);
    case "machineLibrary":
      return words.machineLibrary(names.machine);
    case "agent":
      return words.agent(names.agent(step.target ?? ""));
    case "newAgent":
      return words.newAgent(names.newAgent ?? "");
    case "apps":
      return words.apps;
  }
}

/** The steps the server's part covers: they run as one request, and retry as one. */
export const SERVER_KINDS: ReadonlySet<RunStepKind> = new Set([
  "fetch",
  "modules",
  "enable",
  "handoff",
]);

/** Where a run starts again: its first step not done. -1 when every step is done. */
export function resumeAt(
  steps: readonly RunStep[],
  states: ReadonlyMap<string, RunStepState>,
): number {
  const at = steps.findIndex((s) => states.get(s.key) !== "done");
  if (at === -1) return -1;
  // The server's steps are one request: a failure in a later one of them retries from the first.
  if (SERVER_KINDS.has(steps[at]!.kind)) {
    const first = steps.findIndex((s) => SERVER_KINDS.has(s.kind));
    return first === -1 ? at : Math.min(first, at);
  }
  return at;
}

/** One line of the run's log: when, and what. */
export interface RunLogLine {
  at: number;
  text: string;
}

/**
 * The run's own lines and the server's, in the order they happened: a line the run wrote while
 * the server's install was under way (a cancel asked for) sits among the server's lines, not
 * before them all. On the same instant the run's own line comes first.
 */
export function mergeLog(own: readonly RunLogLine[], server: readonly RunLogLine[]): RunLogLine[] {
  const out: RunLogLine[] = [];
  let i = 0;
  let j = 0;
  while (i < own.length || j < server.length) {
    if (j >= server.length || (i < own.length && own[i]!.at <= server[j]!.at)) out.push(own[i++]!);
    else out.push(server[j++]!);
  }
  return out;
}

const two = (n: number) => String(n).padStart(2, "0");

/** The log as the fold shows and copies it: each line led by its time of day. */
export function logText(lines: readonly RunLogLine[]): string[] {
  return lines.map(({ at, text }) => {
    const d = new Date(at);
    return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}  ${text}`;
  });
}

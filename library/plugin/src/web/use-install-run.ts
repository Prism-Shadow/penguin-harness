/**
 * Runs an install's plan (install-run.ts) from its first step to its last, or to the step that
 * fails: the server's part through the page (its progress arrives as the guide's props), then the
 * library reading the plugin, each chosen Agent, the plugin's apps. Retry runs it again from the
 * step that failed. The log gathers the run's own lines and the server's `log` lines, each with
 * the time it was said.
 *
 * The hook waits on props it does not own — the server install's end, the library reading the
 * plugin — with `until`, a predicate checked after every render and on a timer, so a run started
 * by one click goes on by itself while the page's state catches up behind it.
 */
import { useEffect, useRef, useState } from "react";
import type { InstalledPluginsResponse } from "@prismshadow/penguin-library-machine/contract";
import type { Failure } from "@prismshadow/penguin-ui";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import { S } from "@prismshadow/penguin-web/internal";
import {
  resumeAt,
  SERVER_KINDS,
  type RunLogLine,
  type RunStep,
  type RunStepState,
} from "./install-run";
import type { InstallFailure } from "./plugin-install-flow";

/** How a server install the page ran came out. */
export type ServerOutcome =
  { ok: true; response: InstalledPluginsResponse | null } | { ok: false; failure: InstallFailure };

/** One app the run loaded on one Agent, and what the load came to. */
export interface AppPrepared {
  target: string;
  app: string;
  error: string | null;
}

/** Everything the run reads and calls, as of the latest render. */
export interface InstallRunIo {
  /** The page's server install: under way, its last stage, its failure and its log lines. */
  busy: boolean;
  serverLog: readonly RunLogLine[];
  stage: InstallStage | null;
  failure: InstallFailure | null;
  /** Starts the page's server install; its outcome, where the page reports one. */
  startServer: () => Promise<ServerOutcome> | void;
  /** The library on the plugin's server lists it: Agents can take it. */
  libraryReady: boolean;
  /** Asks the library to be read again while the run waits for it. */
  refreshLibrary?: (() => void) | undefined;
  /** Adds the plugin to one Agent: null once it took it, else why not. */
  addTo: (target: string) => Promise<string | null>;
  /**
   * Creates the blank Agent the location chose, carrying the plugin, and reads it into the list:
   * its target key. Rejects, with why, when it was not created.
   */
  createAgent?: (() => Promise<string>) | undefined;
  /** The blank Agent's name, as the steps say it. */
  newAgentName?: string | undefined;
  /** Loads the plugin's apps on these Agents (`reload` on a retry). */
  prepareApps: (targets: readonly string[], reload: boolean) => Promise<AppPrepared[]>;
  /** An Agent's name as the steps say it. */
  nameOf: (target: string) => string;
  /** A step's name, for the retry's log line. */
  stepNameOf: (step: RunStep) => string;
  /** The library is on another machine: wait longer for it, and say so. */
  remote: boolean;
}

/** Where a run stands. */
export type RunPhase = "idle" | "running" | "failed" | "done";

export interface RunFailure {
  step: string;
  failure: Failure;
  /** The server install failed: the guide offers its next steps (sources, AI, a zip). */
  server: boolean;
}

/** How long the run waits for the library to read the plugin, here and on a machine. */
const LIBRARY_WAIT_MS = 30_000;
const MACHINE_LIBRARY_WAIT_MS = 180_000;
/** How often it asks the library to be read again meanwhile. */
const LIBRARY_POLL_MS = 4_000;

class StepFailed extends Error {
  constructor(
    readonly failure: Failure,
    readonly server = false,
  ) {
    super(failure.text);
  }
}

const said = (text: string): Failure => ({ text, report: null });

export function useInstallRun(io: InstallRunIo) {
  const latest = useRef(io);
  latest.current = io;
  const [steps, setSteps] = useState<readonly RunStep[]>([]);
  const [states, setStates] = useState<ReadonlyMap<string, RunStepState>>(new Map());
  const [phase, setPhase] = useState<RunPhase>("idle");
  const [failure, setFailure] = useState<RunFailure | null>(null);
  const [log, setLog] = useState<readonly RunLogLine[]>([]);
  const [added, setAdded] = useState<readonly string[]>([]);
  /** The page's server install for this run is under way: its lines are shown live. */
  const [serverLive, setServerLive] = useState(false);
  /** The run's state, for the async steps that outlive the render that started them. */
  const run = useRef({ steps: [] as readonly RunStep[], states: new Map<string, RunStepState>() });
  const waiters = useRef(new Set<() => void>());
  /** The Agent a done `newAgent` step created, by its target key. */
  const created = useRef<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  // Each render may satisfy a wait.
  useEffect(() => {
    for (const check of [...waiters.current]) check();
  });

  const note = (text: string) => setLog((l) => [...l, { at: Date.now(), text }]);
  const mark = (key: string, state: RunStepState) => {
    run.current.states = new Map(run.current.states).set(key, state);
    setStates(run.current.states);
  };

  /** Resolves once `ready` holds (checked each render and every poll), or rejects at `timeoutMs`. */
  const until = (ready: () => boolean, timeoutMs: number, onPoll?: () => void) =>
    new Promise<void>((resolve, reject) => {
      if (ready()) return resolve();
      const started = Date.now();
      let timer: ReturnType<typeof setInterval> | undefined;
      const check = () => {
        if (ready()) {
          finish();
          resolve();
        } else if (Date.now() - started >= timeoutMs) {
          finish();
          reject(new Error("timeout"));
        }
      };
      const finish = () => {
        waiters.current.delete(check);
        if (timer !== undefined) clearInterval(timer);
      };
      waiters.current.add(check);
      timer = setInterval(() => {
        onPoll?.();
        check();
      }, LIBRARY_POLL_MS);
    });

  /** The server's part: one request for every server step, its lines kept for the log. */
  const runServer = async (): Promise<InstalledPluginsResponse | null> => {
    setServerLive(true);
    const started = latest.current.startServer();
    let response: InstalledPluginsResponse | null = null;
    try {
      if (started !== undefined) {
        const outcome = await started;
        if (!outcome.ok) throw new StepFailed(outcome.failure.failure, true);
        response = outcome.response;
      } else {
        // A caller that reports no outcome: its busy flag rises and falls around the install.
        let saw = false;
        await until(
          () => {
            if (latest.current.busy) saw = true;
            return (saw && !latest.current.busy) || latest.current.failure !== null;
          },
          24 * 60 * 60_000,
        );
        const failed = latest.current.failure;
        if (failed !== null) throw new StepFailed(failed.failure, true);
      }
    } finally {
      // The server's lines join the run's own, so a retry's new install does not lose them.
      const lines = latest.current.serverLog;
      if (lines.length > 0) setLog((l) => [...l, ...lines]);
      setServerLive(false);
    }
    return response;
  };

  /** Runs the steps from `from` to the end, or to the step that fails. */
  const go = async (from: number, retry: boolean) => {
    const all = run.current.steps;
    setPhase("running");
    setFailure(null);
    let current: RunStep | undefined;
    try {
      for (let i = from; i < all.length; i++) {
        const step = all[i]!;
        current = step;
        if (run.current.states.get(step.key) === "done") continue;
        if (SERVER_KINDS.has(step.kind)) {
          // Every server step runs in the one request.
          const serverSteps = all.filter((s) => SERVER_KINDS.has(s.kind));
          for (const s of serverSteps) mark(s.key, s === serverSteps[0] ? "current" : "pending");
          const response = await runServer();
          const agentsAfter = all.some((s) => s.kind === "agent" || s.kind === "newAgent");
          if (response?.installed?.library === false && agentsAfter) {
            note(S.plugins.run.nothingForAgents);
            for (const s of all) mark(s.key, "done");
            break;
          }
          const remote = latest.current.remote;
          if (!remote && agentsAfter && !latest.current.libraryReady) {
            note(S.plugins.run.log.waitLibrary);
            await until(
              () => latest.current.libraryReady,
              LIBRARY_WAIT_MS,
              latest.current.refreshLibrary,
            ).catch(() => {
              throw new StepFailed(said(S.plugins.run.libraryTimeout));
            });
            note(S.plugins.run.log.libraryRead);
          }
          for (const s of serverSteps) mark(s.key, "done");
          i = all.indexOf(serverSteps[serverSteps.length - 1]!);
          continue;
        }
        mark(step.key, "current");
        if (step.kind === "machineLibrary") {
          note(S.plugins.run.log.waitLibrary);
          await until(
            () => latest.current.libraryReady,
            MACHINE_LIBRARY_WAIT_MS,
            latest.current.refreshLibrary,
          ).catch(() => {
            throw new StepFailed(said(S.plugins.run.machineTimeout));
          });
          note(S.plugins.run.log.libraryRead);
        } else if (step.kind === "agent") {
          const target = step.target ?? "";
          const name = latest.current.nameOf(target);
          note(S.plugins.run.log.agentStart(name));
          const why = await latest.current.addTo(target);
          if (why !== null) {
            note(S.plugins.run.log.agentFailed(name, why));
            throw new StepFailed(said(why));
          }
          note(S.plugins.run.log.agentDone(name));
          setAdded((keys) => (keys.includes(target) ? keys : [...keys, target]));
        } else if (step.kind === "newAgent") {
          const name = latest.current.newAgentName ?? "";
          note(S.plugins.run.log.agentCreating(name));
          const create = latest.current.createAgent;
          let key: string;
          try {
            if (create === undefined) throw new Error(S.plugins.guide.agentFailed);
            key = await create();
          } catch (e) {
            const why = e instanceof Error ? e.message : String(e);
            note(S.plugins.run.log.agentFailed(name, why));
            throw new StepFailed(said(why));
          }
          created.current = key;
          note(S.plugins.run.log.agentCreated(name));
          setAdded((keys) => (keys.includes(key) ? keys : [...keys, key]));
        } else if (step.kind === "apps") {
          const targets = all
            .filter(
              (s) =>
                (s.kind === "agent" || s.kind === "newAgent") &&
                run.current.states.get(s.key) === "done",
            )
            .map((s) => (s.kind === "newAgent" ? (created.current ?? "") : (s.target ?? "")))
            .filter((key) => key !== "");
          const results = await latest.current.prepareApps(targets, retry);
          const broken: string[] = [];
          for (const r of results) {
            const name = latest.current.nameOf(r.target);
            if (r.error === null) note(S.plugins.run.log.appReady(r.app, name));
            else {
              note(S.plugins.run.log.appFailed(r.app, name, r.error));
              broken.push(`${r.app}: ${r.error}`);
            }
          }
          if (broken.length > 0) throw new StepFailed(said(broken.join("\n")));
        }
        mark(step.key, "done");
      }
      if (!live.current) return;
      setPhase("done");
      note(S.plugins.run.log.done);
    } catch (err) {
      const failed: RunFailure = {
        step: current?.key ?? "",
        failure:
          err instanceof StepFailed
            ? err.failure
            : said(err instanceof Error ? err.message : String(err)),
        server: err instanceof StepFailed && err.server,
      };
      // A server failure in its re-assembly stopped at its module step; any other, at its first.
      let at = current;
      if (current !== undefined && SERVER_KINDS.has(current.kind)) {
        const serverSteps = all.filter((s) => SERVER_KINDS.has(s.kind));
        const loading = latest.current.failure?.stage?.stage === "loading";
        at =
          (loading ? serverSteps.find((s) => s.kind === "modules") : undefined) ?? serverSteps[0];
        for (const s of serverSteps)
          mark(s.key, s === at ? "failed" : s.kind === "fetch" && loading ? "done" : "pending");
        if (failed.server) note(S.plugins.run.log.serverFailed(failed.failure.text));
      } else if (current !== undefined) mark(current.key, "failed");
      setFailure({ ...failed, step: at?.key ?? failed.step });
      setPhase("failed");
    }
  };

  /** Starts a run of these steps from the first. */
  const start = (plan: readonly RunStep[], opening: string) => {
    run.current = {
      steps: plan,
      states: new Map(plan.map((s) => [s.key, "pending" as RunStepState])),
    };
    setSteps(plan);
    setStates(run.current.states);
    setAdded([]);
    created.current = null;
    setLog([{ at: Date.now(), text: opening }]);
    void go(0, false);
  };

  /** Runs again from the step that failed; what is done stays done. */
  const retry = () => {
    const at = resumeAt(run.current.steps, run.current.states);
    if (at === -1) return;
    note(S.plugins.run.log.retry(latest.current.stepNameOf(run.current.steps[at]!)));
    void go(at, true);
  };

  // While the server's part runs, its lines arrive through the page; the stage moves the
  // download on to the module's start.
  const serverRunning =
    phase === "running" &&
    steps.some((s) => SERVER_KINDS.has(s.kind) && states.get(s.key) === "current");
  const shown = new Map(states);
  if (serverRunning && io.stage?.stage === "loading") {
    const fetch = steps.find((s) => s.kind === "fetch");
    const modules = steps.find((s) => s.kind === "modules");
    if (fetch !== undefined && modules !== undefined) {
      shown.set(fetch.key, "done");
      shown.set(modules.key, "current");
    }
  }

  return {
    steps,
    states: shown as ReadonlyMap<string, RunStepState>,
    phase,
    failure,
    added,
    serverRunning,
    /** The run's lines, the server's live ones after them while its install runs. */
    log: serverLive ? [...log, ...io.serverLog] : log,
    start,
    retry,
  };
}

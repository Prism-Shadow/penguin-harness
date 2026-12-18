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
 *
 * CANCEL (06 「插件库页」 安装导引, 2026-12-15). Until the run reaches a commit step — the server
 * re-assembling for its module, enabling a shipped one, or handing the plugin to a machine, which
 * the server says by calling its run no longer cancellable — `cancel` stops it: the server's part
 * is cancelled there and rolls itself back (05 「中途取消」), a step of the page's own finishes
 * the request it is in, and then what the run had done is undone in reverse — the plugin removed
 * from the Agents it was added to, the blank Agent it created deleted, the package it put in the
 * library removed. The run ends `cancelled`, stopped at the step it was on, every other step
 * pending again, and the log says each thing undone and then 「已取消」. Past a commit step the
 * run finishes (`finishing`). While the server's part runs on a server that never said it can be
 * cancelled (an older one), there is nothing to offer (`hidden`).
 */
import { useEffect, useRef, useState } from "react";
import type { InstalledPluginsResponse } from "@prismshadow/penguin-library-machine/contract";
import type { Failure } from "@prismshadow/penguin-ui";
import type { InstallStage } from "@prismshadow/penguin-web/internal";
import { S } from "@prismshadow/penguin-web/internal";
import {
  resumeAt,
  SERVER_KINDS,
  mergeLog,
  type RunLogLine,
  type RunStep,
  type RunStepState,
} from "./install-run";
import type { InstallFailure } from "./plugin-install-flow";

/** How a server install the page ran came out; `cancelled` when it was cancelled and rolled back. */
export type ServerOutcome =
  | { ok: true; response: InstalledPluginsResponse | null; log?: readonly RunLogLine[] }
  | { ok: false; failure: InstallFailure; cancelled?: boolean; log?: readonly RunLogLine[] };

/** What asking the server to cancel its install came to (`DELETE …/runs/:run`). */
export type ServerCancel = "cancelling" | "committing" | "missing" | "failed";

/** What taking the plugin off one Agent came to: why not (null when it did), and the data kept. */
export interface UndoneAgent {
  error: string | null;
  keptData: readonly string[];
}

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
  /** Loads the plugin's apps on these Agents (`reload` on a retry); stops between apps once `signal` aborts. */
  prepareApps: (
    targets: readonly string[],
    reload: boolean,
    signal?: AbortSignal,
  ) => Promise<AppPrepared[]>;
  /**
   * The server's install of this run as its stream says it: whether it can still be cancelled;
   * null before it has said, or on a server that never says (one older than cancelling).
   */
  serverRun?: { cancellable: boolean } | null | undefined;
  /** Asks the server to cancel its install under way. */
  cancelServer?: (() => Promise<ServerCancel>) | undefined;
  /** Takes the plugin off one Agent again, keeping its apps' data (a cancel's undo). */
  removeFrom?: ((target: string) => Promise<UndoneAgent>) | undefined;
  /** Deletes the blank Agent the run created (a cancel's undo): null once it is gone, else why not. */
  deleteAgent?: ((target: string) => Promise<string | null>) | undefined;
  /** Takes the package the run installed out of the server's library (a cancel's undo). */
  removeFromLibrary?: (() => Promise<string | null>) | undefined;
  /** An Agent's name as the steps say it. */
  nameOf: (target: string) => string;
  /** A step's name, for the retry's log line. */
  stepNameOf: (step: RunStep) => string;
  /** The library is on another machine: wait longer for it, and say so. */
  remote: boolean;
}

/** Where a run stands. */
export type RunPhase = "idle" | "running" | "cancelling" | "cancelled" | "failed" | "done";

/**
 * What a running run offers about stopping: `available` (the Cancel button), `cancelling` (the
 * cancel is being carried out), `finishing` (past a commit step: it will finish), or `hidden`
 * (nothing: not running, or the server's part on a server that cannot cancel it).
 */
export type CancelView = "hidden" | "available" | "cancelling" | "finishing";

/** The server steps past which a run cannot stop: the re-assembly, the enable, the hand-off. */
const COMMIT_KINDS: ReadonlySet<RunStep["kind"]> = new Set(["modules", "enable", "handoff"]);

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

/** The run was cancelled: it stops here and undoes what it did. `server`: the server rolled back its part. */
class RunCancelled extends Error {
  constructor(readonly server = false) {
    super("cancelled");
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
  /** A cancel was asked for: the run stops at the next step boundary and undoes what it did. */
  const cancelRequested = useRef(false);
  /** The step the run was on when the cancel came: it is marked stopped. */
  const stoppedAt = useRef<string | null>(null);
  /** The run has reached a commit step: it finishes whatever is asked. */
  const committed = useRef(false);
  /** The server's part is in flight (its request open). */
  const serverInFlight = useRef(false);
  /** Aborted by a cancel: the apps step stops between apps. */
  const cancelSignal = useRef(new AbortController());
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
    serverInFlight.current = true;
    const started = latest.current.startServer();
    let completedLog: readonly RunLogLine[] | undefined;
    let response: InstalledPluginsResponse | null = null;
    try {
      if (started !== undefined) {
        const outcome = await started;
        completedLog = outcome.log;
        if (!outcome.ok && outcome.cancelled === true) throw new RunCancelled(true);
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
      serverInFlight.current = false;
      // The server's lines join the run's own, so a retry's new install does not lose them.
      // A fast stream can end and leave the market before React paints its final lines.
      const lines = completedLog ?? latest.current.serverLog;
      if (lines.length > 0) setLog((l) => mergeLog(l, lines));
      setServerLive(false);
    }
    return response;
  };

  /** Stops at a step boundary once a cancel has been asked for. */
  const checkCancel = () => {
    if (cancelRequested.current) throw new RunCancelled();
  };

  /**
   * Undoes what the run did, newest first (the cancel's second half): the plugin off each Agent it
   * was added to, the blank Agent deleted, the package out of the library — each said in the log.
   */
  const undo = async (all: readonly RunStep[]) => {
    const io = latest.current;
    const words = S.plugins.run.log;
    for (const step of [...all].reverse()) {
      if (run.current.states.get(step.key) !== "done") continue;
      if (step.kind === "agent") {
        const target = step.target ?? "";
        const name = io.nameOf(target);
        if (io.removeFrom === undefined) continue;
        const out = await io.removeFrom(target).catch((e: unknown): UndoneAgent => ({
          error: e instanceof Error ? e.message : String(e),
          keptData: [],
        }));
        if (out.error !== null) note(words.agentUndoFailed(name, out.error));
        else {
          note(words.agentUndone(name));
          for (const path of out.keptData) note(words.dataKept(path));
        }
      } else if (step.kind === "newAgent") {
        const key = created.current;
        const name = io.newAgentName ?? "";
        if (key === null || io.deleteAgent === undefined) continue;
        const why = await io
          .deleteAgent(key)
          .catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
        note(why === null ? words.newAgentUndone(name) : words.newAgentUndoFailed(name, why));
      } else if (step.kind === "fetch") {
        if (io.removeFromLibrary === undefined) continue;
        const why = await io
          .removeFromLibrary()
          .catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
        note(why === null ? words.libraryUndone : words.libraryUndoFailed(why));
      }
    }
  };

  /** Runs the steps from `from` to the end, or to the step that fails. */
  const go = async (from: number, retry: boolean) => {
    const all = run.current.steps;
    setPhase("running");
    setFailure(null);
    cancelRequested.current = false;
    stoppedAt.current = null;
    committed.current = false;
    cancelSignal.current = new AbortController();
    let current: RunStep | undefined;
    try {
      for (let i = from; i < all.length; i++) {
        const step = all[i]!;
        current = step;
        if (run.current.states.get(step.key) === "done") continue;
        checkCancel();
        if (SERVER_KINDS.has(step.kind)) {
          // Every server step runs in the one request.
          const serverSteps = all.filter((s) => SERVER_KINDS.has(s.kind));
          for (const s of serverSteps) mark(s.key, s === serverSteps[0] ? "current" : "pending");
          stoppedAt.current = serverSteps[0]!.key;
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
              () => latest.current.libraryReady || cancelRequested.current,
              LIBRARY_WAIT_MS,
              latest.current.refreshLibrary,
            ).catch(() => {
              throw new StepFailed(said(S.plugins.run.libraryTimeout));
            });
            if (!cancelRequested.current) note(S.plugins.run.log.libraryRead);
          }
          for (const s of serverSteps) mark(s.key, "done");
          i = all.indexOf(serverSteps[serverSteps.length - 1]!);
          continue;
        }
        mark(step.key, "current");
        stoppedAt.current = step.key;
        if (step.kind === "machineLibrary") {
          note(S.plugins.run.log.waitLibrary);
          await until(
            () => latest.current.libraryReady || cancelRequested.current,
            MACHINE_LIBRARY_WAIT_MS,
            latest.current.refreshLibrary,
          ).catch(() => {
            throw new StepFailed(said(S.plugins.run.machineTimeout));
          });
          checkCancel();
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
          const results = await latest.current.prepareApps(
            targets,
            retry,
            cancelSignal.current.signal,
          );
          checkCancel();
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
      checkCancel();
      if (!live.current) return;
      setPhase("done");
      note(S.plugins.run.log.done);
    } catch (err) {
      if (cancelRequested.current || err instanceof RunCancelled) {
        // A step that failed while the cancel was on its way is said, then undone like the rest.
        if (!(err instanceof RunCancelled)) {
          note(err instanceof Error ? err.message : String(err));
        } else if (err.server) note(S.plugins.run.log.serverRolledBack);
        await undo(all);
        const at = stoppedAt.current ?? current?.key ?? null;
        for (const s of all) mark(s.key, s.key === at ? "stopped" : "pending");
        note(S.plugins.run.log.cancelled);
        setPhase("cancelled");
        return;
      }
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

  /**
   * Cancels the run: the server's part through the server while it can still stop, then — at the
   * next step boundary — the steps done are undone (see the header).
   */
  const cancel = async () => {
    if (cancelRequested.current || committed.current) return;
    if (
      run.current.steps.some(
        (s) => COMMIT_KINDS.has(s.kind) && run.current.states.get(s.key) === "done",
      )
    ) {
      return;
    }
    cancelRequested.current = true;
    cancelSignal.current.abort();
    setPhase("cancelling");
    note(S.plugins.run.log.cancelRequested);
    const io = latest.current;
    if (!serverInFlight.current || io.serverRun?.cancellable !== true) return;
    const answer = (await io.cancelServer?.()) ?? "failed";
    // Past its commit point already, on a run whose server part commits for good: it finishes.
    // On one that only lands in the library, the run undoes it once the part has answered.
    if (answer === "committing" && run.current.steps.some((s) => COMMIT_KINDS.has(s.kind))) {
      cancelRequested.current = false;
      committed.current = true;
      setPhase("running");
      note(S.plugins.run.log.pastCommit);
    }
  };

  // The server saying its run no longer cancels, on a run with a commit step: from here on it
  // finishes. Remembered, since the page forgets the server's run once its part is over.
  // A commit step done says the same, from a server that never says it (an older one).
  const serverCommitted =
    (io.serverRun?.cancellable === false && steps.some((s) => COMMIT_KINDS.has(s.kind))) ||
    steps.some((s) => COMMIT_KINDS.has(s.kind) && states.get(s.key) === "done");
  if (phase === "running" && serverCommitted) committed.current = true;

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

  const cancelView: CancelView =
    phase === "cancelling"
      ? "cancelling"
      : phase !== "running"
        ? "hidden"
        : committed.current || serverCommitted
          ? "finishing"
          : serverRunning && (io.serverRun ?? null) === null
            ? "hidden"
            : "available";

  return {
    steps,
    states: shown as ReadonlyMap<string, RunStepState>,
    phase,
    cancelView,
    cancel: () => void cancel(),
    failure,
    added,
    serverRunning,
    /** The run's lines, with the server's live ones among them while its install runs. */
    log: serverLive ? mergeLog(log, io.serverLog) : log,
    start,
    retry,
  };
}

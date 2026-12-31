/**
 * The update's "stop everything" step (the design's 「安装前清场」, #2126): before ShipIt,
 * NSIS or the AppImage swap replaces the bundle, every other process running from it has to
 * be gone — a `penguin server` a launchd job started, a `penguin web` in a terminal, a second
 * copy of the app — or the swap aborts ("App Still Running", NSIS's "cannot be closed").
 *
 * Order, graceful first: the server named by the data root's lock, when it runs this
 * installation, is asked through its shutdown endpoint; every other process of the
 * installation gets SIGTERM (Windows has no graceful signal for a windowless process, so
 * `taskkill /T /F` straight away); survivors of the grace period get SIGKILL. Then the table
 * is read again: a process that comes back after being stopped is being restarted by a
 * supervisor (launchd, cron, systemd, a Windows service), which this step cannot win
 * against — it stops and names the process, its parent, and what to do.
 *
 * Only processes inside the installation scope (process-table.ts) are ever signalled, and
 * never the app's own. Pure orchestration over injected ports: no Electron import, no real
 * clock, so every exit path is decided by the answers the caller's `list` and `alive` give.
 */
import { belongsToInstall } from "./process-table.js";
import type { InstallScope, ProcessInfo } from "./process-table.js";

export interface DrainDeps {
  platform: NodeJS.Platform;
  scope: InstallScope;
  list(): Promise<ProcessInfo[]>;
  /** The app's own processes (main + Electron helpers + its utility children): never signalled here, they leave with the app. */
  ownPids(): ReadonlySet<number>;
  /** The live server.lock of the shell's data root, or null. */
  serverLock(): Promise<{ pid: number; port: number } | null>;
  /** Graceful stop through POST /api/desktop/shutdown with the shell's minted credential; false when it could not be asked. */
  shutdownServer(lock: { pid: number; port: number }): Promise<boolean>;
  /** POSIX signal. "gone" = ESRCH, "denied" = EPERM. */
  signal(pid: number, sig: "SIGTERM" | "SIGKILL"): "sent" | "gone" | "denied";
  /** Windows `taskkill /PID <pid> /T /F`. */
  forceKill(pid: number): Promise<"sent" | "gone" | "denied">;
  /** process.kill(pid, 0): true while it exists (EPERM counts as existing). */
  alive(pid: number): boolean;
  now(): number;
  sleep(ms: number): Promise<void>;
  log(line: string): void;
  timing?: Partial<DrainTiming>;
}

export interface DrainTiming {
  graceMs: number;
  killWaitMs: number;
  pollMs: number;
  overallMs: number;
  rounds: number;
}

export interface StoppedProcess {
  pid: number;
  command: string;
  method: "shutdown-endpoint" | "SIGTERM" | "SIGKILL" | "taskkill";
}

export interface Blocker {
  pid: number;
  command: string;
  ppid: number | null;
  parentCommand: string | null;
  reason: "refused" | "denied" | "respawned";
}

export type DrainResult =
  | { ok: true; stopped: StoppedProcess[] }
  | { ok: false; stopped: StoppedProcess[]; blockers: Blocker[] };

/** A grace close to the server's own ≤5 s wrap-up, and an overall bound of about 30 s (the design). */
const DEFAULT_TIMING: DrainTiming = {
  graceMs: 6_000,
  killWaitMs: 3_000,
  pollMs: 200,
  overallMs: 30_000,
  rounds: 3,
};

/** Command lines can be arbitrarily long; logs and dialogs show the front of them. */
const MAX_SHOWN_COMMAND = 300;

function shown(command: string): string {
  const text = command.trim();
  if (text === "") return "unknown command";
  return text.length > MAX_SHOWN_COMMAND ? `${text.slice(0, MAX_SHOWN_COMMAND)}…` : text;
}

type Method = StoppedProcess["method"];

/** A process being stopped, and the method that was last applied to it. */
interface Pending {
  proc: ProcessInfo;
  method: Method;
}

/**
 * The app's own pids, plus — in the AppImage form — the in-scope ancestors of them: the
 * AppImage runtime that launched this app keeps its mount alive and leaves with it, and
 * stopping it would pull the files out from under the running app.
 */
function ownSet(deps: DrainDeps, procs: readonly ProcessInfo[]): Set<number> {
  const own = new Set(deps.ownPids());
  if (deps.scope.kind !== "appimage") return own;
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  for (const pid of [...own]) {
    let parent = byPid.get(pid)?.ppid ?? null;
    while (parent !== null && !own.has(parent)) {
      const proc = byPid.get(parent);
      if (!proc || !belongsToInstall(proc, deps.scope)) break;
      own.add(parent);
      parent = proc.ppid;
    }
  }
  return own;
}

function blockerFor(
  proc: ProcessInfo,
  reason: Blocker["reason"],
  procs: readonly ProcessInfo[],
): Blocker {
  const parent = proc.ppid === null ? undefined : procs.find((p) => p.pid === proc.ppid);
  return {
    pid: proc.pid,
    command: proc.command,
    ppid: proc.ppid,
    parentCommand: parent ? parent.command : null,
    reason,
  };
}

const REASON_TEXT: Record<Blocker["reason"], string> = {
  refused: "did not exit when stopped",
  denied: "this app is not allowed to stop it",
  respawned: "it was started again after being stopped",
};

/** Stops every process of `deps.scope` except the app's own, and reports what it could not stop. */
export async function drainInstall(deps: DrainDeps): Promise<DrainResult> {
  const t: DrainTiming = { ...DEFAULT_TIMING, ...deps.timing };
  const deadline = deps.now() + t.overallMs;
  const windows = deps.platform === "win32";
  const stopped: StoppedProcess[] = [];
  /** Every pid that was a candidate in an earlier round. */
  const seen = new Set<number>();

  const record = (proc: ProcessInfo, method: Method): void => {
    stopped.push({ pid: proc.pid, command: proc.command, method });
    deps.log(`[update] stopped pid ${proc.pid} (${shown(proc.command)}) via ${method}`);
  };

  const fail = (blockers: Blocker[]): DrainResult => {
    for (const b of blockers) {
      const parent =
        b.ppid === null
          ? ""
          : ` [parent pid ${b.ppid}${b.parentCommand === null ? "" : ` (${shown(b.parentCommand)})`}]`;
      deps.log(
        `[update] cannot stop pid ${b.pid} (${shown(b.command)}): ${REASON_TEXT[b.reason]}${parent}`,
      );
    }
    deps.log(`[update] drain failed: ${blockers.length} process(es) still running`);
    return { ok: false, stopped, blockers };
  };

  const list = async (): Promise<ProcessInfo[]> => {
    try {
      return await deps.list();
    } catch (err) {
      deps.log(`[update] could not list processes: ${String(err)}`);
      return [];
    }
  };

  /** Polls `alive` until every pid is gone or `ms` (capped by the overall deadline) runs out. */
  const waitGone = async (pending: Map<number, Pending>, ms: number): Promise<void> => {
    const until = Math.min(deps.now() + ms, deadline);
    for (;;) {
      for (const pid of [...pending.keys()]) if (!deps.alive(pid)) pending.delete(pid);
      // Whatever left during this wait is recorded by the caller from the difference.
      if (pending.size === 0) return;
      const left = until - deps.now();
      if (left <= 0) return;
      await deps.sleep(Math.min(t.pollMs, left));
    }
  };

  /** Drains `targets`; returns the processes that could not be stopped. */
  const drainRound = async (
    targets: ProcessInfo[],
    lock: { pid: number; port: number } | null,
    procs: readonly ProcessInfo[],
  ): Promise<Blocker[]> => {
    const blockers: Blocker[] = [];
    let rest = targets;
    /** The lock's server that was asked and did not leave in its grace: straight to the hard stop. */
    let escalate: Pending | null = null;

    const server = lock === null ? undefined : targets.find((p) => p.pid === lock.pid);
    if (server && lock) {
      rest = targets.filter((p) => p !== server);
      deps.log(`[update] asking the server pid ${server.pid} on port ${lock.port} to shut down`);
      // A request that throws is one that could not be made: the server is signalled instead.
      const asked = await deps.shutdownServer(lock).catch(() => false);
      if (asked) {
        const pending = new Map([
          [server.pid, { proc: server, method: "shutdown-endpoint" as Method }],
        ]);
        await waitGone(pending, t.graceMs);
        if (pending.size === 0) record(server, "shutdown-endpoint");
        else escalate = { proc: server, method: "shutdown-endpoint" };
      } else {
        deps.log(
          `[update] the server pid ${server.pid} could not be asked to shut down; signalling it`,
        );
        rest = targets;
      }
    }

    // First stop: SIGTERM on POSIX; Windows has nothing gentler than taskkill for a windowless process.
    const pending = new Map<number, Pending>();
    if (rest.length > 0) {
      deps.log(`[update] ${windows ? "taskkill" : "SIGTERM"} to ${rest.length} process(es)`);
    }
    for (const proc of rest) {
      const method: Method = windows ? "taskkill" : "SIGTERM";
      const answer = windows ? await deps.forceKill(proc.pid) : deps.signal(proc.pid, "SIGTERM");
      if (answer === "gone") {
        deps.log(`[update] pid ${proc.pid} (${shown(proc.command)}) had already exited`);
      } else if (answer === "denied") {
        blockers.push(blockerFor(proc, "denied", procs));
      } else {
        pending.set(proc.pid, { proc, method });
      }
    }
    const firstWait = new Map(pending);
    await waitGone(firstWait, windows ? t.killWaitMs : t.graceMs);
    for (const [pid, entry] of pending) {
      if (!firstWait.has(pid)) {
        record(entry.proc, entry.method);
        pending.delete(pid);
      }
    }
    if (escalate) pending.set(escalate.proc.pid, escalate);

    // Hard stop for the survivors; a taskkill that already ran is not repeated.
    const killed = new Map<number, Pending>();
    for (const [pid, entry] of pending) {
      if (entry.method === "taskkill") {
        blockers.push(blockerFor(entry.proc, "refused", procs));
        continue;
      }
      const method: Method = windows ? "taskkill" : "SIGKILL";
      const answer = windows ? await deps.forceKill(pid) : deps.signal(pid, "SIGKILL");
      if (answer === "gone") record(entry.proc, entry.method);
      else if (answer === "denied") blockers.push(blockerFor(entry.proc, "denied", procs));
      else killed.set(pid, { proc: entry.proc, method });
    }
    if (killed.size > 0) {
      deps.log(`[update] ${windows ? "taskkill" : "SIGKILL"} to ${killed.size} process(es)`);
      const survivors = new Map(killed);
      await waitGone(survivors, t.killWaitMs);
      for (const [pid, entry] of killed) {
        if (survivors.has(pid)) blockers.push(blockerFor(entry.proc, "refused", procs));
        else record(entry.proc, entry.method);
      }
    }
    return blockers;
  };

  for (let round = 1; round <= t.rounds; round++) {
    const procs = await list();
    const own = ownSet(deps, procs);
    const fresh = procs.filter(
      (p) => !seen.has(p.pid) && !own.has(p.pid) && belongsToInstall(p, deps.scope),
    );
    if (round > 1 && fresh.length === 0) break;
    const lock = await deps.serverLock();
    if (round > 1) {
      // A server of this installation holding the lock again after the stop: a supervisor restarted it.
      const respawned = lock === null ? undefined : fresh.find((p) => p.pid === lock.pid);
      if (respawned) return fail([blockerFor(respawned, "respawned", procs)]);
    }
    if (round > 1 && deps.now() >= deadline) {
      return fail(fresh.map((p) => blockerFor(p, "respawned", procs)));
    }
    deps.log(`[update] drain round ${round}: ${fresh.length} process(es) of this installation`);
    for (const p of fresh) seen.add(p.pid);
    if (fresh.length === 0) break;
    const blockers = await drainRound(fresh, lock, procs);
    if (blockers.length > 0) return fail(blockers);
    if (round === t.rounds) {
      // The rounds are spent: anything of this installation that is still appearing keeps being restarted.
      const after = await list();
      const ownAfter = ownSet(deps, after);
      const still = after.filter(
        (p) => !seen.has(p.pid) && !ownAfter.has(p.pid) && belongsToInstall(p, deps.scope),
      );
      if (still.length > 0) return fail(still.map((p) => blockerFor(p, "respawned", after)));
    }
  }
  deps.log(`[update] drain finished: ${stopped.length} process(es) stopped`);
  return { ok: true, stopped };
}

const ADVICE: Record<Blocker["reason"], string> = {
  refused: "It did not exit when it was stopped. Quit it yourself, then try the update again.",
  denied:
    "This app is not allowed to stop it; it may belong to another user account. Quit it from that account or as an administrator, then try the update again.",
  respawned:
    "It started again right after it was stopped, so a job is restarting it (a launchd agent, cron, systemd, or a Windows service). Stop that job first, then try the update again.",
};

/** English text for the native dialog and the updater's error message: names every blocker's pid, command and parent, and what to do (a respawn: stop the job that restarts it — launchd, cron, systemd, a Windows service — then retry). */
export function drainFailureText(blockers: Blocker[]): { message: string; detail: string } {
  const count = blockers.length;
  const message =
    count === 1
      ? "The update was not installed: a process of this installation is still running."
      : `The update was not installed: ${count} processes of this installation are still running.`;
  const sections = blockers.map((b) => {
    const lines = [`Process ${b.pid}: ${shown(b.command)}`];
    if (b.ppid !== null) {
      lines.push(
        `Started by process ${b.ppid}${b.parentCommand === null ? "" : `: ${shown(b.parentCommand)}`}`,
      );
    }
    lines.push(ADVICE[b.reason]);
    return lines.join("\n");
  });
  sections.push(
    "The downloaded update is kept; restart and update again once these processes are gone.",
  );
  return { message, detail: sections.join("\n\n") };
}

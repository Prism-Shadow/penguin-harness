import { describe, expect, it } from "vitest";
import type { InstallScope, ProcessInfo } from "../src/process-table.js";
import { drainFailureText, drainInstall } from "../src/update-drain.js";
import type { Blocker, DrainDeps } from "../src/update-drain.js";

/**
 * The update's "stop everything" step, driven against a fake machine with a fake clock.
 *
 * - Given a background `penguin server` from the bundle holding the data root's lock, it is
 *   asked to stop through the shutdown endpoint, is never signalled, and the drain succeeds.
 * - Given a bundle CLI process, it gets SIGTERM and is recorded as stopped that way.
 * - Given a process that ignores SIGTERM (or a server that ignores the shutdown request), it
 *   gets SIGKILL, and the log names that method.
 * - On Windows every process goes straight to taskkill; no POSIX signal is ever sent.
 * - Given a process that survives SIGKILL, the drain fails within seconds naming its pid
 *   (refused); given one the app may not signal (EPERM), it fails naming it (denied).
 * - Given a server that a supervisor brings back with a new pid after its stop, the drain
 *   fails at once naming the new pid and its parent (respawned); given a job that keeps
 *   starting fresh bundle processes, the drain gives up after its rounds with them as
 *   respawned.
 * - Given a server whose shutdown endpoint cannot be reached (refused or throwing), it is
 *   signalled instead.
 * - Processes outside the bundle — another copy of the app, a sibling path that only starts
 *   with the bundle's name, another install's server holding the lock — are never signalled
 *   and never asked to shut down; neither are the app's own processes.
 * - A process table that cannot be read stops nothing and lets the update go ahead.
 * - The failure text names every blocker's pid and parent, and tells what to do about each.
 */

const BUNDLE = "/Applications/PenguinHarness.app";
const APP = `${BUNDLE}/Contents/MacOS/PenguinHarness`;
const CLI = `${APP} ${BUNDLE}/Contents/Resources/app/dist/cli.js`;
const MAC_SCOPE: InstallScope = { kind: "dir", dir: BUNDLE, caseInsensitive: false };
const WIN_DIR = "C:\\Program Files\\PenguinHarness";
const WIN_EXE = `${WIN_DIR}\\PenguinHarness.exe`;
const WIN_SCOPE: InstallScope = { kind: "dir", dir: WIN_DIR, caseInsensitive: true };

type Reaction = "exit" | "ignore" | "denied";

interface FakeProcess extends ProcessInfo {
  onTerm?: Reaction;
  onKill?: Reaction;
  onShutdown?: "exit" | "ignore";
  /** Runs when the process exits: a supervisor restarting it, a job spawning another. */
  onExit?: () => void;
  diesAt?: number;
}

const LAUNCHD: FakeProcess = { pid: 1, ppid: 0, exe: null, command: "/sbin/launchd" };
const MAIN: FakeProcess = { pid: 100, ppid: 1, exe: null, command: APP };
const HELPER: FakeProcess = {
  pid: 101,
  ppid: 100,
  exe: null,
  command: `${BUNDLE}/Contents/Frameworks/PenguinHarness Helper.app/Contents/MacOS/PenguinHarness Helper --type=renderer`,
};

function server(pid: number, extra: Partial<FakeProcess> = {}): FakeProcess {
  return { pid, ppid: 1, exe: null, command: `${CLI} server`, ...extra };
}

function cli(pid: number, extra: Partial<FakeProcess> = {}): FakeProcess {
  return { pid, ppid: 1, exe: null, command: `${CLI} run --agent writer`, ...extra };
}

/** A machine whose processes react to signals on a virtual clock that only `sleep` advances. */
function machine(opts: {
  procs: FakeProcess[];
  platform?: NodeJS.Platform;
  scope?: InstallScope;
  own?: number[];
  lock?: { pid: number; port: number } | null;
  /** How the shutdown request fares: answered (default), refused, or thrown. */
  endpoint?: "answers" | "refused" | "throws";
}) {
  let clock = 0;
  const procs = new Map<number, FakeProcess>(opts.procs.map((p) => [p.pid, { ...p }]));
  const state = { lock: opts.lock ?? null };
  const signals: Array<[number, string]> = [];
  const shutdowns: number[] = [];
  const logs: string[] = [];

  const reap = (): void => {
    for (const p of [...procs.values()]) {
      if (p.diesAt === undefined || p.diesAt > clock) continue;
      procs.delete(p.pid);
      if (state.lock?.pid === p.pid) state.lock = null;
      p.onExit?.();
    }
  };
  const dieIn = (p: FakeProcess, ms: number): void => {
    p.diesAt = Math.min(p.diesAt ?? Infinity, clock + ms);
  };
  const hit = (pid: number, reaction: (p: FakeProcess) => Reaction | undefined, ms: number) => {
    reap();
    const p = procs.get(pid);
    if (!p) return "gone" as const;
    const r = reaction(p) ?? "exit";
    if (r === "denied") return "denied" as const;
    if (r === "exit") dieIn(p, ms);
    return "sent" as const;
  };

  const deps: DrainDeps = {
    platform: opts.platform ?? "darwin",
    scope: opts.scope ?? MAC_SCOPE,
    list: async () => {
      reap();
      return [...procs.values()].map(({ pid, ppid, exe, command }) => ({
        pid,
        ppid,
        exe,
        command,
      }));
    },
    ownPids: () => new Set(opts.own ?? [MAIN.pid, HELPER.pid]),
    serverLock: async () => {
      reap();
      return state.lock;
    },
    shutdownServer: async (lock) => {
      shutdowns.push(lock.pid);
      if (opts.endpoint === "refused") return false;
      if (opts.endpoint === "throws") throw new Error("connect ECONNREFUSED");
      const p = procs.get(lock.pid);
      if (p && p.onShutdown !== "ignore") dieIn(p, 1_000);
      return true;
    },
    signal: (pid, sig) => {
      signals.push([pid, sig]);
      return sig === "SIGTERM" ? hit(pid, (p) => p.onTerm, 300) : hit(pid, (p) => p.onKill, 20);
    },
    forceKill: async (pid) => {
      signals.push([pid, "taskkill"]);
      return hit(pid, (p) => p.onKill, 20);
    },
    alive: (pid) => {
      reap();
      return procs.has(pid);
    },
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
      reap();
    },
    log: (line) => logs.push(line),
  };
  return {
    deps,
    signals,
    shutdowns,
    logs,
    clock: () => clock,
    add: (p: FakeProcess) => procs.set(p.pid, { ...p }),
    setLock: (lock: { pid: number; port: number } | null) => {
      state.lock = lock;
    },
  };
}

describe("drainInstall", () => {
  it("a bundle server holding the lock is stopped through the shutdown endpoint, never signalled", async () => {
    const m = machine({
      procs: [LAUNCHD, MAIN, HELPER, server(41131)],
      lock: { pid: 41131, port: 63782 },
    });

    const result = await drainInstall(m.deps);

    expect(result).toEqual({
      ok: true,
      stopped: [{ pid: 41131, command: `${CLI} server`, method: "shutdown-endpoint" }],
    });
    expect(m.shutdowns).toEqual([41131]);
    expect(m.signals).toEqual([]);
    expect(m.logs).toContain(`[update] stopped pid 41131 (${CLI} server) via shutdown-endpoint`);
  });

  it("a bundle CLI process gets SIGTERM and is recorded as stopped that way", async () => {
    const m = machine({ procs: [LAUNCHD, MAIN, cli(500)] });

    const result = await drainInstall(m.deps);

    expect(result).toEqual({
      ok: true,
      stopped: [{ pid: 500, command: `${CLI} run --agent writer`, method: "SIGTERM" }],
    });
    expect(m.signals).toEqual([[500, "SIGTERM"]]);
  });

  it("a process that ignores SIGTERM, and a server that ignores the shutdown request, get SIGKILL", async () => {
    const m = machine({
      procs: [LAUNCHD, MAIN, cli(500, { onTerm: "ignore" }), server(600, { onShutdown: "ignore" })],
      lock: { pid: 600, port: 4000 },
    });

    const result = await drainInstall(m.deps);

    expect(result.ok).toBe(true);
    expect(result.stopped.map(({ pid, method }) => ({ pid, method }))).toEqual(
      expect.arrayContaining([
        { pid: 500, method: "SIGKILL" },
        { pid: 600, method: "SIGKILL" },
      ]),
    );
    expect(m.logs).toContain(`[update] stopped pid 500 (${CLI} run --agent writer) via SIGKILL`);
    expect(m.signals).not.toContainEqual([600, "SIGTERM"]);
  });

  it("on Windows every process goes to taskkill, and no POSIX signal is sent", async () => {
    const winServer: FakeProcess = {
      pid: 7000,
      ppid: 1,
      exe: WIN_EXE,
      command: `"${WIN_EXE}" "${WIN_DIR}\\resources\\app\\dist\\cli.js" server`,
      onShutdown: "ignore",
    };
    const winShell: FakeProcess = {
      pid: 7100,
      ppid: 7000,
      exe: `${WIN_DIR}\\resources\\git\\usr\\bin\\sh.exe`,
      command: "sh.exe -c ls",
    };
    const m = machine({
      platform: "win32",
      scope: WIN_SCOPE,
      own: [9000],
      procs: [winServer, winShell, { pid: 9000, ppid: 1, exe: WIN_EXE, command: `"${WIN_EXE}"` }],
      lock: { pid: 7000, port: 4000 },
    });

    const result = await drainInstall(m.deps);

    expect(result.ok).toBe(true);
    expect(result.stopped.map((s) => s.method)).toEqual(["taskkill", "taskkill"]);
    expect(m.signals.map(([, how]) => how)).toEqual(["taskkill", "taskkill"]);
    expect(m.signals.map(([pid]) => pid)).not.toContain(9000);
  });

  it("a process that survives SIGKILL fails the drain within seconds, naming its pid", async () => {
    const m = machine({ procs: [LAUNCHD, MAIN, cli(500, { onTerm: "ignore", onKill: "ignore" })] });

    const result = await drainInstall(m.deps);

    expect(result).toMatchObject({
      ok: false,
      blockers: [{ pid: 500, reason: "refused", ppid: 1, parentCommand: "/sbin/launchd" }],
    });
    expect(m.clock()).toBeLessThanOrEqual(10_000);
    expect(m.logs.some((l) => l.includes("cannot stop pid 500"))).toBe(true);
  });

  it("a process the app may not signal fails the drain as denied", async () => {
    const m = machine({ procs: [LAUNCHD, MAIN, cli(500, { onTerm: "denied" })] });

    const result = await drainInstall(m.deps);

    expect(result).toMatchObject({ ok: false, blockers: [{ pid: 500, reason: "denied" }] });
  });

  it("a server that comes back with a new pid after its stop is reported as respawned, with its parent", async () => {
    const m = machine({
      procs: [LAUNCHD, MAIN],
      lock: { pid: 41131, port: 63782 },
    });
    m.add(
      server(41131, {
        onExit: () => {
          m.add(server(41200));
          m.setLock({ pid: 41200, port: 63790 });
        },
      }),
    );

    const result = await drainInstall(m.deps);

    expect(result).toEqual({
      ok: false,
      stopped: [{ pid: 41131, command: `${CLI} server`, method: "shutdown-endpoint" }],
      blockers: [
        {
          pid: 41200,
          command: `${CLI} server`,
          ppid: 1,
          parentCommand: "/sbin/launchd",
          reason: "respawned",
        },
      ],
    });
    expect(m.shutdowns).toEqual([41131]);
    expect(m.signals).toEqual([]);
  });

  it("a job that keeps starting bundle processes is given up on after the rounds, as respawned", async () => {
    const m = machine({ procs: [LAUNCHD, MAIN] });
    const spawn = (pid: number): FakeProcess => cli(pid, { onExit: () => m.add(spawn(pid + 1)) });
    m.add(spawn(500));

    const result = await drainInstall(m.deps);

    expect(result).toMatchObject({ ok: false, blockers: [{ pid: 503, reason: "respawned" }] });
    expect(result.stopped.map((s) => s.pid)).toEqual([500, 501, 502]);
  });

  it.each(["refused", "throws"] as const)(
    "a server whose shutdown endpoint cannot be reached (%s) is signalled instead",
    async (endpoint) => {
      const m = machine({
        procs: [LAUNCHD, MAIN, server(600)],
        lock: { pid: 600, port: 4000 },
        endpoint,
      });

      const result = await drainInstall(m.deps);

      expect(result).toEqual({
        ok: true,
        stopped: [{ pid: 600, command: `${CLI} server`, method: "SIGTERM" }],
      });
    },
  );

  it("processes outside the bundle and the app's own are never signalled or asked to shut down", async () => {
    const otherInstallServer: FakeProcess = {
      pid: 800,
      ppid: 1,
      exe: null,
      command:
        "/opt/homebrew/bin/node /opt/homebrew/lib/node_modules/@prismshadow/penguin-cli/dist/cli.js server",
    };
    const m = machine({
      procs: [
        LAUNCHD,
        MAIN,
        HELPER,
        otherInstallServer,
        {
          pid: 801,
          ppid: 1,
          exe: null,
          command: "/Users/wei/Applications/PenguinHarness.app/Contents/MacOS/PenguinHarness",
        },
        {
          pid: 802,
          ppid: 1,
          exe: null,
          command: "/Applications/PenguinHarness.app2/Contents/MacOS/PenguinHarness",
        },
        { pid: 803, ppid: 1, exe: null, command: "penguin server" },
      ],
      lock: { pid: 800, port: 4000 },
    });

    const result = await drainInstall(m.deps);

    expect(result).toEqual({ ok: true, stopped: [] });
    expect(m.signals).toEqual([]);
    expect(m.shutdowns).toEqual([]);
  });

  it("a process table that cannot be read stops nothing and lets the update go ahead", async () => {
    const m = machine({ procs: [LAUNCHD, MAIN, cli(500)] });
    m.deps.list = async () => {
      throw new Error("ps: not found");
    };

    const result = await drainInstall(m.deps);

    expect(result).toEqual({ ok: true, stopped: [] });
    expect(m.signals).toEqual([]);
    expect(m.logs.some((l) => l.includes("could not list processes"))).toBe(true);
  });
});

describe("drainFailureText", () => {
  it("names every blocker's pid and parent, and what to do about a restarting job", () => {
    const blockers: Blocker[] = [
      {
        pid: 41200,
        command: `${CLI} server`,
        ppid: 1,
        parentCommand: "/sbin/launchd",
        reason: "respawned",
      },
      { pid: 500, command: "", ppid: null, parentCommand: null, reason: "refused" },
    ];

    const { message, detail } = drainFailureText(blockers);

    expect(message).toContain("2");
    for (const pid of ["41200", "500"]) expect(detail).toContain(pid);
    expect(detail).toContain("/sbin/launchd");
    expect(detail).toMatch(/launchd agent, cron, systemd, or a Windows service/);
  });
});

/**
 * Which server the app talks to (src/server-choice.ts), over a fake data root and process table.
 *
 * - Given no live lock, the app starts its own server.
 * - Given a live lock, the app connects — whoever started that server: `penguin web`, launchd,
 *   another installation — and an unpackaged run always connects.
 * - Given the lock holder runs from this installation but reports another version (a process
 *   from before an update), the app replaces it; given the same version, or a version it cannot
 *   read, or a process it cannot see, it connects.
 * - Given a server that went away, the app waits up to the grace period for its lock to come
 *   back (a restart, a launchd KeepAlive) before starting one of its own.
 * - Stopping a stale holder goes graceful first and ends with what it could do: the endpoint,
 *   then SIGTERM, then SIGKILL (taskkill on Windows); one it may not signal is left alone.
 */
import { describe, expect, it } from "vitest";
import type { InstallScope, ProcessInfo } from "../src/process-table.js";
import {
  chooseServer,
  SERVER_RETURN_GRACE_MS,
  stopLockHolder,
  waitForServerLock,
} from "../src/server-choice.js";
import type { LockHolder, ServerChoiceDeps, StopHolderDeps } from "../src/server-choice.js";

const BUNDLE: InstallScope = {
  kind: "dir",
  dir: "/Applications/PenguinHarness.app",
  caseInsensitive: false,
};
const LOCK: LockHolder = { pid: 4242, port: 7364 };

const bundledCli: ProcessInfo = {
  pid: 4242,
  ppid: 1,
  exe: null,
  command:
    "/Applications/PenguinHarness.app/Contents/MacOS/PenguinHarness /Applications/PenguinHarness.app/Contents/Resources/cli/index.js server",
};
const npmCli: ProcessInfo = {
  pid: 4242,
  ppid: 1,
  exe: null,
  command:
    "/usr/local/bin/node /usr/local/lib/node_modules/@prismshadow/penguin-cli/dist/index.js web",
};

function deps(over: Partial<ServerChoiceDeps>): ServerChoiceDeps {
  return {
    lock: async () => LOCK,
    scope: BUNDLE,
    processOf: async () => bundledCli,
    serverVersion: async () => "0.2.22",
    appVersion: "0.2.22",
    ...over,
  };
}

describe("choosing the server", () => {
  it("starts one when nobody holds the data root", async () => {
    expect(await chooseServer(deps({ lock: async () => null }))).toEqual({ kind: "start" });
  });

  it("connects to a server of this installation running the app's version", async () => {
    expect(await chooseServer(deps({}))).toEqual({ kind: "connect", lock: LOCK });
  });

  it("connects to another installation's server whatever version it runs", async () => {
    const choice = await chooseServer(
      deps({ processOf: async () => npmCli, serverVersion: async () => "0.1.0" }),
    );
    expect(choice).toEqual({ kind: "connect", lock: LOCK });
  });

  it("replaces a process of this installation that runs another version", async () => {
    const choice = await chooseServer(deps({ serverVersion: async () => "0.2.21" }));
    expect(choice).toEqual({
      kind: "replace",
      lock: LOCK,
      command: bundledCli.command,
      version: "0.2.21",
    });
  });

  it("connects when the version or the process cannot be read, and in an unpackaged run", async () => {
    const unknownVersion = await chooseServer(deps({ serverVersion: async () => null }));
    const failingVersion = await chooseServer(
      deps({
        serverVersion: async () => {
          throw new Error("refused");
        },
      }),
    );
    const unseen = await chooseServer(
      deps({ processOf: async () => null, serverVersion: async () => "0.1.0" }),
    );
    const unpackaged = await chooseServer(
      deps({ scope: null, serverVersion: async () => "0.1.0" }),
    );
    for (const choice of [unknownVersion, failingVersion, unseen, unpackaged]) {
      expect(choice).toEqual({ kind: "connect", lock: LOCK });
    }
  });
});

/** A clock that only moves when the code under test sleeps. */
function clock() {
  let now = 0;
  return {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms;
    },
  };
}

describe("waiting for a departed server", () => {
  it("connects back to a server whose lock returns within the grace period", async () => {
    const c = clock();
    const back = await waitForServerLock({
      ...c,
      lock: async () => (c.now() >= 3_000 ? { pid: 5151, port: 7364 } : null),
    });
    expect(back).toEqual({ pid: 5151, port: 7364 });
    expect(c.now()).toBeLessThan(SERVER_RETURN_GRACE_MS);
  });

  it("gives up once the grace period has passed with nobody holding the root", async () => {
    const c = clock();
    const back = await waitForServerLock({ ...c, lock: async () => null });
    expect(back).toBeNull();
    expect(c.now()).toBeGreaterThanOrEqual(SERVER_RETURN_GRACE_MS);
  });
});

/** A machine with one process that exits after the given step. */
function machine(opts: {
  platform?: NodeJS.Platform;
  exitsOn: "shutdown" | "SIGTERM" | "SIGKILL" | "taskkill" | "never";
  shutdownAnswers?: boolean;
  signalAnswer?: "sent" | "denied";
}) {
  const c = clock();
  let alive = true;
  const steps: string[] = [];
  const log: string[] = [];
  const d: StopHolderDeps = {
    platform: opts.platform ?? "darwin",
    shutdownServer: async () => {
      steps.push("shutdown");
      if (opts.exitsOn === "shutdown") alive = false;
      return opts.shutdownAnswers ?? true;
    },
    signal: (_pid, sig) => {
      steps.push(sig);
      if (opts.signalAnswer === "denied") return "denied";
      if (opts.exitsOn === sig) alive = false;
      return "sent";
    },
    forceKill: async () => {
      steps.push("taskkill");
      if (opts.exitsOn === "taskkill") alive = false;
      return "sent";
    },
    alive: () => alive,
    ...c,
    log: (line) => log.push(line),
  };
  return { d, steps, log, isAlive: () => alive };
}

describe("stopping a stale server", () => {
  it("stops it through the shutdown endpoint without signalling it", async () => {
    const m = machine({ exitsOn: "shutdown" });
    expect(await stopLockHolder(m.d, LOCK)).toBe(true);
    expect(m.steps).toEqual(["shutdown"]);
    expect(m.log.join("\n")).toContain("shutdown endpoint");
  });

  it("escalates to SIGTERM and then SIGKILL when the server does not go", async () => {
    const m = machine({ exitsOn: "SIGKILL" });
    expect(await stopLockHolder(m.d, LOCK)).toBe(true);
    expect(m.steps).toEqual(["shutdown", "SIGTERM", "SIGKILL"]);
    expect(m.log.join("\n")).toContain("SIGKILL");
  });

  it("uses taskkill on Windows and sends no POSIX signal", async () => {
    const m = machine({ platform: "win32", exitsOn: "taskkill", shutdownAnswers: false });
    expect(await stopLockHolder(m.d, LOCK)).toBe(true);
    expect(m.steps).toEqual(["shutdown", "taskkill"]);
  });

  it("leaves a process it may not signal alone and says it did not stop", async () => {
    const m = machine({ exitsOn: "never", shutdownAnswers: false, signalAnswer: "denied" });
    expect(await stopLockHolder(m.d, LOCK)).toBe(false);
    expect(m.isAlive()).toBe(true);
  });
});

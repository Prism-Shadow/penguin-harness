/**
 * The update's "stop everything" step against real processes (Linux only: it reads /proc and
 * sends real signals). The installation is a temporary directory holding copies of `sleep`
 * and `sh`; processes started from those copies are the installation's, and a `sleep` started
 * from the system's own binary is a process of nobody's installation.
 *
 * - Given a process of the installation that exits on SIGTERM, it is stopped that way.
 * - Given a process of the installation that ignores SIGTERM, it is stopped with SIGKILL.
 * - Given a process started from the same program at another path, it is never signalled and
 *   is still running afterwards.
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listProcesses } from "../src/process-table.js";
import { processAlive, signalProcess, taskkill } from "../src/process-signals.js";
import { drainInstall } from "../src/update-drain.js";

const children: ChildProcess[] = [];
let installDir: string | null = null;

afterEach(() => {
  for (const child of children.splice(0)) {
    if (child.pid !== undefined && processAlive(child.pid)) child.kill("SIGKILL");
  }
  if (installDir !== null) fs.rmSync(installDir, { recursive: true, force: true });
  installDir = null;
});

function start(file: string, args: string[]): ChildProcess {
  const child = spawn(file, args, { stdio: "ignore" });
  children.push(child);
  return child;
}

/** Waits until /proc shows `pid` running from `exe` (exec has replaced the forked image). */
async function runningFrom(pid: number, exe: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const row = (await listProcesses({ platform: "linux" })).find((p) => p.pid === pid);
    if (row?.exe === exe) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`pid ${pid} never ran from ${exe}`);
}

describe.skipIf(process.platform !== "linux")("stopping an installation's real processes", () => {
  it("stops the installation's processes, gracefully first, and leaves everything else running", async () => {
    installDir = fs.mkdtempSync(path.join(os.tmpdir(), "PenguinHarness drain "));
    const sleep = path.join(installDir, "sleep");
    const sh = path.join(installDir, "sh");
    fs.copyFileSync("/bin/sleep", sleep);
    fs.copyFileSync("/bin/sh", sh);
    fs.chmodSync(sleep, 0o755);
    fs.chmodSync(sh, 0o755);

    const polite = start(sleep, ["300"]);
    const stubborn = start(sh, ["-c", `trap '' TERM; while true; do '${sleep}' 1; done`]);
    const unrelated = start("/bin/sleep", ["300"]);
    await runningFrom(polite.pid!, sleep);
    await runningFrom(stubborn.pid!, sh);

    const log: string[] = [];
    const result = await drainInstall({
      platform: "linux",
      scope: { kind: "dir", dir: installDir, caseInsensitive: false },
      list: () => listProcesses({ platform: "linux" }),
      ownPids: () => new Set([process.pid]),
      serverLock: async () => null,
      shutdownServer: async () => false,
      signal: signalProcess,
      forceKill: taskkill,
      alive: processAlive,
      now: Date.now,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      log: (line) => log.push(line),
      timing: { graceMs: 1_500, killWaitMs: 1_500, pollMs: 50, overallMs: 20_000 },
    });

    expect(result.ok, log.join("\n")).toBe(true);
    const method = (pid: number | undefined) => result.stopped.find((p) => p.pid === pid)?.method;
    expect(method(polite.pid)).toBe("SIGTERM");
    expect(method(stubborn.pid)).toBe("SIGKILL");
    expect(processAlive(polite.pid!)).toBe(false);
    expect(processAlive(stubborn.pid!)).toBe(false);
    expect(result.stopped.some((p) => p.pid === unrelated.pid)).toBe(false);
    expect(processAlive(unrelated.pid!)).toBe(true);
  }, 30_000);
});

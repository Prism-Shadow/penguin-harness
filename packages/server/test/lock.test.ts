/**
 * Server instance lock: read/acquire/release round-trip, stale detection (dead pid,
 * dead port), and the live path against a real loopback listener.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  acquireServerLock,
  activeRootLock,
  claimServerLock,
  isServerLockAlive,
  liveServerLock,
  readServerLock,
  releaseServerLock,
  serverLockPath,
} from "../src/lock.js";
import { parseStartProgressLine } from "../src/start-progress.js";
import { makeTempRoot } from "./helpers.js";

/** A pid that is guaranteed dead: a just-exited child of ours. */
function deadPid(): number {
  const child = spawnSync(process.execPath, ["-e", ""]);
  return child.pid ?? 2 ** 21;
}

function listen(host = "127.0.0.1"): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, host, () => {
      const port = (srv.address() as net.AddressInfo).port;
      resolve({
        port,
        close: () => new Promise((r) => srv.close(() => r())),
      });
    });
  });
}

async function ipv6LoopbackAvailable(): Promise<boolean> {
  try {
    const { close } = await listen("::1");
    await close();
    return true;
  } catch {
    return false;
  }
}

const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));

function spawnServerProcess(root: string, host: string, portFile: string) {
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PENGUIN_HOME: root,
      PENGUIN_WEB_DB: path.join(root, "web.db"),
      HOST: host,
      PORT: "0",
      PENGUIN_PORT_FILE: portFile,
      PENGUIN_SEED_ADMIN_PASSWORD: "lock-test-password-1234",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const exit = new Promise<number | null>((resolve) => {
    child.once("exit", (code) => resolve(code));
  });
  return { child, exit, stdout: () => stdout, stderr: () => stderr };
}

async function waitForStartOrExit(
  proc: ReturnType<typeof spawnServerProcess>,
  portFile: string,
  timeoutMs = 15_000,
): Promise<{ status: "started"; port: number } | { status: "exited"; code: number | null }> {
  let exited = false;
  let code: number | null = null;
  void proc.exit.then((c) => {
    exited = true;
    code = c;
  });
  const deadline = Date.now() + timeoutMs;
  while (!exited && !fs.existsSync(portFile) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  if (fs.existsSync(portFile)) {
    return { status: "started", port: Number(fs.readFileSync(portFile, "utf8").trim()) };
  }
  if (exited) return { status: "exited", code };
  throw new Error(
    `server did not announce port or exit within ${timeoutMs}ms\nstdout=${proc.stdout()}\nstderr=${proc.stderr()}`,
  );
}

describe("server lock", () => {
  const roots: string[] = [];
  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  async function tempRoot(): Promise<string> {
    const root = await makeTempRoot();
    roots.push(root);
    return root;
  }

  it("reads null on a missing or malformed file, and round-trips acquire/read", async () => {
    const root = await tempRoot();
    expect(readServerLock(root)).toBeNull();
    fs.writeFileSync(serverLockPath(root), "not json");
    expect(readServerLock(root)).toBeNull();
    fs.writeFileSync(serverLockPath(root), JSON.stringify({ pid: "x", port: 1 }));
    expect(readServerLock(root)).toBeNull();

    acquireServerLock(root, { pid: process.pid, port: 12345, startedAt: "2026-01-01T00:00:00Z" });
    expect(readServerLock(root)).toEqual({
      pid: process.pid,
      port: 12345,
      startedAt: "2026-01-01T00:00:00Z",
    });
  });

  it("treats a dead pid as stale even if the port is live", async () => {
    const { port, close } = await listen();
    try {
      expect(await isServerLockAlive({ pid: deadPid(), port, startedAt: "" })).toBe(false);
    } finally {
      await close();
    }
  });

  it("treats a dead port as stale even if the pid is live", async () => {
    const { port, close } = await listen();
    await close(); // the port is now free — nothing accepts connections
    expect(await isServerLockAlive({ pid: process.pid, port, startedAt: "" })).toBe(false);
  });

  it("reports alive when pid and port both check out, and liveServerLock surfaces it", async () => {
    const root = await tempRoot();
    const { port, close } = await listen();
    try {
      const lock = { pid: process.pid, port, startedAt: "now" };
      expect(await isServerLockAlive(lock)).toBe(true);
      acquireServerLock(root, lock);
      expect(await liveServerLock(root)).toEqual(lock);
    } finally {
      await close();
    }
    expect(await liveServerLock(root)).toBeNull(); // stale once the listener is gone
  });

  it("release removes only a lock owned by this process", async () => {
    const root = await tempRoot();
    acquireServerLock(root, { pid: deadPid(), port: 1, startedAt: "" });
    releaseServerLock(root); // foreign pid: left in place
    expect(readServerLock(root)).not.toBeNull();

    acquireServerLock(root, { pid: process.pid, port: 1, startedAt: "" });
    releaseServerLock(root);
    expect(readServerLock(root)).toBeNull();

    // Expected-owner release refuses to clobber a successor lock even under the same pid.
    const successor = { pid: process.pid, port: 2222, startedAt: "2026-01-02T00:00:00Z" };
    acquireServerLock(root, successor);
    releaseServerLock(root, { pid: process.pid, port: 1111, startedAt: "2026-01-01T00:00:00Z" });
    expect(readServerLock(root)).toEqual(successor);
    releaseServerLock(root, successor);
    expect(readServerLock(root)).toBeNull();
  });

  it("claimServerLock protects a live foreign 127.0.0.2 owner without network probing and reclaims once dead", async () => {
    const root = await tempRoot();
    const child = spawn(
      process.execPath,
      [
        "-e",
        `const net = require("node:net");
         const srv = net.createServer();
         srv.listen(0, "127.0.0.2", () => console.log("PORT:" + srv.address().port));
         process.stdin.resume();`,
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    const lockB = { pid: process.pid, port: 42424, startedAt: "2026-01-01T00:00:02Z" };
    try {
      const portA = await new Promise<number>((resolve, reject) => {
        let out = "";
        child.stdout.on("data", (chunk: Buffer) => {
          out += chunk.toString();
          const m = out.match(/PORT:(\d+)/);
          if (m) resolve(Number(m[1]));
        });
        child.once("exit", (code) => reject(new Error(`child exited early: ${code}`)));
      });
      const lockA = { pid: child.pid!, port: portA, startedAt: "2026-01-01T00:00:00Z" };
      acquireServerLock(root, lockA);

      // Public CLI probe checks 127.0.0.1 only, while exclusive root ownership protects the live
      // foreign process regardless of its bind interface.
      expect(await isServerLockAlive(lockA)).toBe(false);
      expect(await activeRootLock(root)).toEqual(lockA);
      expect(await claimServerLock(root, lockB)).toEqual(lockA);
      expect(readServerLock(root)).toEqual(lockA);

      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      child.kill("SIGKILL");
      await exited;

      expect(await activeRootLock(root)).toBeNull();
      expect(await claimServerLock(root, lockB)).toBeNull();
      expect(readServerLock(root)).toEqual(lockB);
    } finally {
      releaseServerLock(root, lockB);
      child.kill("SIGKILL");
    }
  });

  it("serializes through .claim without fast-path bypass, never evicts an aged live .claim, and reclaims a dead .claim", async () => {
    const root = await tempRoot();
    const claim = `${serverLockPath(root)}.claim`;
    const { port: portA, close: closeA } = await listen();
    const lockA = { pid: process.pid, port: portA, startedAt: "2026-01-01T00:00:01Z" };
    const lockB = { pid: process.pid, port: 43434, startedAt: "2026-01-01T00:00:02Z" };
    try {
      // 1. Simulate holder A owning `.claim` after an old server released `server.lock` and before
      //    A writes `lockA`, with an aged mtime (>60s) to prove elapsed time never evicts a live PID.
      fs.writeFileSync(claim, `${process.pid}:deadbeef\n`, { flag: "wx" });
      const aged = new Date(Date.now() - 60_000);
      fs.utimesSync(claim, aged, aged);

      let bResolved = false;
      const claimB = claimServerLock(root, lockB).then((res) => {
        bResolved = true;
        return res;
      });
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(bResolved).toBe(false);
      expect(readServerLock(root)).toBeNull();

      // Holder A finishes writing its lock and releases `.claim`; B must observe A, not claim null.
      acquireServerLock(root, lockA);
      fs.rmSync(claim, { force: true });
      expect(await claimB).toEqual(lockA);
      expect(readServerLock(root)).toEqual(lockA);
      releaseServerLock(root, lockA);

      // 2. A `.claim` owned by a dead PID is reclaimed promptly without waiting on age.
      fs.writeFileSync(claim, `${deadPid()}:cafebabe\n`, { flag: "wx" });
      expect(await claimServerLock(root, lockB)).toBeNull();
      expect(readServerLock(root)).toEqual(lockB);
    } finally {
      releaseServerLock(root, lockB);
      await closeA();
    }
  });

  it("enforces one live server per root across loopbacks, IPv6, concurrent starts, and restart while preserving start-progress", async () => {
    const hasIpv6 = await ipv6LoopbackAvailable();
    const children: ReturnType<typeof spawnServerProcess>[] = [];
    try {
      // 1. Process A on 127.0.0.2 rejects same and different loopback contenders, emits
      //    desktop start-progress lines, and allows a clean restart after SIGTERM.
      const root = await tempRoot();
      const portFileA = path.join(root, "port-a");
      const procA = spawnServerProcess(root, "127.0.0.2", portFileA);
      children.push(procA);
      const startedA = await waitForStartOrExit(procA, portFileA);
      expect(startedA.status).toBe("started");
      const portA = startedA.status === "started" ? startedA.port : 0;
      expect(readServerLock(root)).toMatchObject({ pid: procA.child.pid, port: portA });

      const progressSteps = procA
        .stdout()
        .split(/\r?\n/)
        .map(parseStartProgressLine)
        .filter((s) => s !== null);
      expect(progressSteps).toContain("check-lock");
      expect(progressSteps).toContain("build-app");

      const contenders = hasIpv6
        ? (["127.0.0.2", "127.0.0.1", "::1"] as const)
        : (["127.0.0.2", "127.0.0.1"] as const);
      for (const hostB of contenders) {
        const portFileB = path.join(root, `port-b-${hostB.replaceAll(":", "_")}`);
        const procB = spawnServerProcess(root, hostB, portFileB);
        children.push(procB);
        const resB = await waitForStartOrExit(procB, portFileB);
        expect(resB).toEqual({ status: "exited", code: 3 });
        expect(procB.stderr()).toContain(`pid ${procA.child.pid}`);
        expect(readServerLock(root)).toMatchObject({ pid: procA.child.pid, port: portA });
      }

      // Normal stop frees the root for a valid restart.
      procA.child.kill("SIGTERM");
      expect(await procA.exit).toBe(0);
      expect(readServerLock(root)).toBeNull();
      expect(fs.existsSync(portFileA)).toBe(false);

      const portFileRestart = path.join(root, "port-restart");
      const procRestart = spawnServerProcess(root, "127.0.0.1", portFileRestart);
      children.push(procRestart);
      const startedRestart = await waitForStartOrExit(procRestart, portFileRestart);
      expect(startedRestart.status).toBe("started");
      expect(readServerLock(root)).toMatchObject({ pid: procRestart.child.pid });
      procRestart.child.kill("SIGTERM");
      expect(await procRestart.exit).toBe(0);
      expect(readServerLock(root)).toBeNull();

      // 2. IPv6 owner rejects competing starts when IPv6 loopback is available.
      if (hasIpv6) {
        const v6Root = await tempRoot();
        const pfV6A = path.join(v6Root, "port-v6-a");
        const v6A = spawnServerProcess(v6Root, "::1", pfV6A);
        children.push(v6A);
        const startedV6A = await waitForStartOrExit(v6A, pfV6A);
        expect(startedV6A.status).toBe("started");

        const pfV6B = path.join(v6Root, "port-v6-b");
        const v6B = spawnServerProcess(v6Root, "::1", pfV6B);
        children.push(v6B);
        expect(await waitForStartOrExit(v6B, pfV6B)).toEqual({ status: "exited", code: 3 });

        v6A.child.kill("SIGTERM");
        expect(await v6A.exit).toBe(0);
        expect(readServerLock(v6Root)).toBeNull();
      }

      // 3. Concurrent startup race across mixed loopbacks admits exactly one owner.
      const raceRoot = await tempRoot();
      const raceSpecs = ["127.0.0.2", "127.0.0.1", "127.0.0.2"] as const;
      const raceProcs = raceSpecs.map((host, i) => {
        const pf = path.join(raceRoot, `port-race-${i}`);
        const proc = spawnServerProcess(raceRoot, host, pf);
        children.push(proc);
        return { proc, pf };
      });
      const raceResults = await Promise.all(
        raceProcs.map(async ({ proc, pf }) => ({ proc, res: await waitForStartOrExit(proc, pf) })),
      );
      const winners = raceResults.filter((r) => r.res.status === "started");
      const losers = raceResults.filter((r) => r.res.status === "exited");
      expect(winners).toHaveLength(1);
      expect(losers).toHaveLength(2);
      for (const loser of losers) {
        expect(loser.res).toEqual({ status: "exited", code: 3 });
      }
      const winner = winners[0]!;
      expect(readServerLock(raceRoot)?.pid).toBe(winner.proc.child.pid);
      winner.proc.child.kill("SIGTERM");
      expect(await winner.proc.exit).toBe(0);
      expect(readServerLock(raceRoot)).toBeNull();
    } finally {
      for (const proc of children) {
        if (proc.child.exitCode === null) proc.child.kill("SIGKILL");
      }
      await Promise.all(children.map((p) => p.exit));
    }
  }, 45_000);
});

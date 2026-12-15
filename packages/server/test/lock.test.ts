/**
 * Server instance lock: discovery metadata round-trip, stale detection, lifetime OS root
 * ownership (`server.owner`), legacy bridge, and real multi-process contention/recovery.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  acquireRootOwner,
  acquireServerLock,
  isServerLockAlive,
  liveServerLock,
  readServerLock,
  releaseServerLock,
  serverLockPath,
} from "../src/lock.js";
import { parseStartProgressLine } from "../src/start-progress.js";
import { makeTempRoot } from "./helpers.js";

const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));

function deadPid(): number {
  return spawnSync(process.execPath, ["-e", ""]).pid ?? 2 ** 21;
}

function listen(host = "127.0.0.1"): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, host, () =>
      resolve({
        port: (srv.address() as net.AddressInfo).port,
        close: () => new Promise((r) => srv.close(() => r())),
      }),
    );
  });
}

function spawnServer(root: string, host: string, portFile: string) {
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
  child.stdout.on("data", (c: Buffer) => (stdout += c.toString()));
  child.stderr.on("data", (c: Buffer) => (stderr += c.toString()));
  const exit = new Promise<number | null>((resolve) => child.once("exit", resolve));
  return { child, exit, stdout: () => stdout, stderr: () => stderr };
}

async function waitForStartOrExit(
  proc: ReturnType<typeof spawnServer>,
  portFile: string,
  timeoutMs = 15_000,
): Promise<{ status: "started"; port: number } | { status: "exited"; code: number | null }> {
  let done: { code: number | null } | null = null;
  void proc.exit.then((code) => (done = { code }));
  const deadline = Date.now() + timeoutMs;
  while (!done && !fs.existsSync(portFile) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 40));
  }
  if (fs.existsSync(portFile)) {
    return { status: "started", port: Number(fs.readFileSync(portFile, "utf8").trim()) };
  }
  if (done) return { status: "exited", code: (done as { code: number | null }).code };
  throw new Error(`timeout\nstdout=${proc.stdout()}\nstderr=${proc.stderr()}`);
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
    await close();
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
    expect(await liveServerLock(root)).toBeNull();
  });

  it("release removes only a lock owned by this process", async () => {
    const root = await tempRoot();
    acquireServerLock(root, { pid: deadPid(), port: 1, startedAt: "" });
    releaseServerLock(root);
    expect(readServerLock(root)).not.toBeNull();

    acquireServerLock(root, { pid: process.pid, port: 1, startedAt: "" });
    releaseServerLock(root);
    expect(readServerLock(root)).toBeNull();

    const successor = { pid: process.pid, port: 2222, startedAt: "2026-01-02T00:00:00Z" };
    acquireServerLock(root, successor);
    releaseServerLock(root, { pid: process.pid, port: 1111, startedAt: "2026-01-01T00:00:00Z" });
    expect(readServerLock(root)).toEqual(successor);
    releaseServerLock(root, successor);
    expect(readServerLock(root)).toBeNull();
  });

  it("enforces OS ownership before metadata exists, respects legacy liveServerLock, releases on SIGKILL, and preserves successor discovery", async () => {
    const root = await tempRoot();
    // 1. Legacy pre-0.3.0 bridge: live server.lock without server.owner still refuses without leaking fd.
    const legacySrv = await listen();
    const legacyLock = { pid: process.pid, port: legacySrv.port, startedAt: "legacy" };
    acquireServerLock(root, legacyLock);
    try {
      expect(await acquireRootOwner(root)).toEqual({ ok: false, existing: legacyLock });
      expect(readServerLock(root)).toEqual(legacyLock);
    } finally {
      await legacySrv.close();
    }

    // 2. Child holds OS lock before metadata exists; contending server exits 3 without assuming owner info.
    const lockUrl = new URL("../src/lock.ts", import.meta.url).href;
    const child = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        "-e",
        `const { acquireRootOwner } = await import(${JSON.stringify(lockUrl)});
         const r = await acquireRootOwner(${JSON.stringify(root)});
         if (!r.ok) process.exit(2);
         console.log("LOCKED");
         process.stdin.resume();`,
      ],
      { cwd: SERVER_DIR, stdio: ["pipe", "pipe", "pipe"] },
    );
    try {
      await new Promise<void>((resolve, reject) => {
        let out = "";
        child.stdout.on("data", (c: Buffer) => {
          out += c.toString();
          if (out.includes("LOCKED")) resolve();
        });
        child.once("exit", (c) => reject(new Error(`child exited ${c}`)));
      });
      expect(readServerLock(root)).toBeNull();
      expect(await acquireRootOwner(root)).toEqual({ ok: false, existing: null });

      const pf = path.join(root, "port-busy");
      const busy = spawnServer(root, "127.0.0.1", pf);
      expect(await waitForStartOrExit(busy, pf)).toEqual({ status: "exited", code: 3 });
      expect(busy.stderr()).toContain("already running on this data root");
      expect(busy.stderr()).not.toContain("undefined");

      // 3. SIGKILL releases OS lock immediately; same-process re-acquire fails; successor discovery survives release.
      acquireServerLock(root, { pid: child.pid!, port: 1, startedAt: "stale" });
      const exited = new Promise<void>((r) => child.once("exit", () => r()));
      child.kill("SIGKILL");
      await exited;

      const claimA = await acquireRootOwner(root);
      expect(claimA.ok).toBe(true);
      if (!claimA.ok) throw new Error("unreachable");
      try {
        expect(readServerLock(root)).toBeNull();
        expect(await acquireRootOwner(root)).toEqual({ ok: false, existing: null });
        const lockA = { pid: process.pid, port: 42424, startedAt: "2026-01-01T00:00:01Z" };
        claimA.owner.publish(lockA);
        expect(readServerLock(root)).toEqual(lockA);
        const successor = { pid: process.pid, port: 42425, startedAt: "2026-01-01T00:00:02Z" };
        acquireServerLock(root, successor);
        claimA.owner.release();
        claimA.owner.release();
        expect(readServerLock(root)).toEqual(successor);
      } finally {
        claimA.owner.release();
      }
      const claimB = await acquireRootOwner(root);
      expect(claimB.ok).toBe(true);
      if (claimB.ok) claimB.owner.release();

      // 4. Stale cleanup failure (EISDIR on server.lock) closes fd and does not leak the lock.
      fs.rmSync(serverLockPath(root), { force: true });
      fs.mkdirSync(serverLockPath(root));
      await expect(acquireRootOwner(root)).rejects.toThrow();
      fs.rmdirSync(serverLockPath(root));
      const claimC = await acquireRootOwner(root);
      expect(claimC.ok).toBe(true);
      if (claimC.ok) claimC.owner.release();
    } finally {
      if (child.exitCode === null) child.kill("SIGKILL");
    }
  }, 20_000);

  it("enforces one live server per root across loopbacks, concurrent starts, SIGKILL crash, and restart", async () => {
    const hasIpv6 = await listen("::1").then(
      async ({ close }) => (await close(), true),
      () => false,
    );
    const children: ReturnType<typeof spawnServer>[] = [];
    const launch = (root: string, host: string, name: string) => {
      const pf = path.join(root, name);
      const proc = spawnServer(root, host, pf);
      children.push(proc);
      return { proc, pf };
    };
    try {
      const root = await tempRoot();
      const a = launch(root, "127.0.0.2", "port-a");
      const resA = await waitForStartOrExit(a.proc, a.pf);
      expect(resA.status).toBe("started");
      const portA = resA.status === "started" ? resA.port : 0;
      expect(readServerLock(root)).toMatchObject({ pid: a.proc.child.pid, port: portA });
      const steps = a.proc.stdout().split(/\r?\n/).map(parseStartProgressLine);
      expect(steps).toEqual(expect.arrayContaining(["check-lock", "build-app"]));

      for (const host of hasIpv6 ? ["127.0.0.2", "127.0.0.1", "::1"] : ["127.0.0.2", "127.0.0.1"]) {
        const b = launch(root, host, `port-b-${host.replaceAll(":", "_")}`);
        expect(await waitForStartOrExit(b.proc, b.pf)).toEqual({ status: "exited", code: 3 });
        expect(b.proc.stderr()).toContain(`pid ${a.proc.child.pid}`);
      }

      a.proc.child.kill("SIGTERM");
      expect(await a.proc.exit).toBe(0);
      expect(readServerLock(root)).toBeNull();
      expect(fs.existsSync(a.pf)).toBe(false);

      // SIGKILL leaves stale discovery file; immediate restart succeeds.
      const crash = launch(root, "127.0.0.1", "port-crash");
      expect((await waitForStartOrExit(crash.proc, crash.pf)).status).toBe("started");
      crash.proc.child.kill("SIGKILL");
      await crash.proc.exit;
      expect(readServerLock(root)).not.toBeNull();

      const after = launch(root, "127.0.0.1", "port-after");
      expect((await waitForStartOrExit(after.proc, after.pf)).status).toBe("started");
      after.proc.child.kill("SIGTERM");
      expect(await after.proc.exit).toBe(0);
      expect(readServerLock(root)).toBeNull();

      // Concurrent race across mixed loopbacks admits exactly one winner and two exit-3 losers.
      const raceRoot = await tempRoot();
      const racers = (["127.0.0.2", "127.0.0.1", "127.0.0.2"] as const).map((h, i) =>
        launch(raceRoot, h, `port-race-${i}`),
      );
      const settled = await Promise.all(
        racers.map(async (r) => ({ ...r, res: await waitForStartOrExit(r.proc, r.pf) })),
      );
      const winners = settled.filter((r) => r.res.status === "started");
      const losers = settled.filter((r) => r.res.status === "exited");
      expect(winners).toHaveLength(1);
      expect(losers).toHaveLength(2);
      for (const l of losers) expect(l.res).toEqual({ status: "exited", code: 3 });
      expect(readServerLock(raceRoot)?.pid).toBe(winners[0]!.proc.child.pid);
      winners[0]!.proc.child.kill("SIGTERM");
      expect(await winners[0]!.proc.exit).toBe(0);
      expect(readServerLock(raceRoot)).toBeNull();
    } finally {
      for (const p of children) if (p.child.exitCode === null) p.child.kill("SIGKILL");
      await Promise.all(children.map((p) => p.exit));
    }
  }, 45_000);
});

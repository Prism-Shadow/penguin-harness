/**
 * Server instance lock: CLI discovery contract (read/alive/release) and single-owner enforcement
 * across real server processes sharing a data root.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  acquireServerLock,
  isServerLockAlive,
  liveServerLock,
  readServerLock,
  releaseServerLock,
  serverLockPath,
} from "../src/lock.js";
import { makeTempRoot } from "./helpers.js";

const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));

/**
 * Windows has no SIGTERM: `kill()` ends the process at once, so the server's own shutdown never
 * runs there and Node reports no exit code. The root must come free either way.
 */
const STOPS_GRACEFULLY = process.platform !== "win32";
const STOPPED = STOPS_GRACEFULLY ? 0 : null;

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

type ChildHandle = { child: ReturnType<typeof spawn>; closed: Promise<number | null> };
type ServerOutcome =
  | { status: "started"; port: number; portFile: string; stop: () => Promise<number | null> }
  | { status: "exited"; code: number | null; stderr: string };

function runServer(
  root: string,
  host: string,
  name: string,
  children: ChildHandle[],
): Promise<ServerOutcome & { pid: number | undefined }> {
  const portFile = path.join(root, name);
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
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (c: Buffer) => (stderr += c.toString()));
  const closed = new Promise<number | null>((r) => child.once("close", r));
  children.push({ child, closed });

  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      watcher.close();
      clearTimeout(timer);
      fn();
    };
    const check = () => {
      if (!fs.existsSync(portFile)) return;
      const port = Number(fs.readFileSync(portFile, "utf8").trim());
      if (port > 0) {
        const stop = () => (child.kill("SIGTERM"), closed);
        done(() => resolve({ status: "started", pid: child.pid, port, portFile, stop }));
      }
    };
    const watcher = fs.watch(root, check).on("error", () => {});
    const timer = setTimeout(() => done(() => reject(new Error(`timeout\n${stderr}`))), 15_000);
    void closed.then((code) => {
      check();
      done(() => resolve({ status: "exited", pid: child.pid, code, stderr }));
    });
    check();
  });
}

describe("server lock", () => {
  it("reads null on a missing or malformed file, and round-trips acquire/read", async () => {
    const root = await makeTempRoot();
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
    const root = await makeTempRoot();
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
    const root = await makeTempRoot();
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

  it("refuses a second server on the same root across addresses or missing discovery, then allows reuse after stop", async () => {
    const root = await makeTempRoot();
    const children: ChildHandle[] = [];
    try {
      const a = await runServer(root, "127.0.0.1", "port-a", children);
      expect(a.status).toBe("started");
      if (a.status !== "started") return;
      const lockA = readServerLock(root);
      expect(lockA).toMatchObject({ pid: a.pid, port: a.port });

      // Another server on a different address must exit 3 without overwriting A's discovery. It is
      // refused before it binds, so the address need not exist here (macOS has only 127.0.0.1).
      const b = await runServer(root, "127.0.0.2", "port-b", children);
      expect(b).toMatchObject({ status: "exited", code: 3 });
      if (b.status === "exited") expect(b.stderr).toContain(`pid ${a.pid}`);
      expect(readServerLock(root)).toEqual(lockA);

      // Even if discovery metadata is missing while A is serving, a contender still exits 3.
      fs.rmSync(serverLockPath(root), { force: true });
      const c = await runServer(root, "127.0.0.1", "port-c", children);
      expect(c).toMatchObject({ status: "exited", code: 3 });
      if (c.status === "exited") expect(c.stderr).not.toContain("undefined");
      expect(readServerLock(root)).toBeNull();

      // Stopping releases the root so another server can start and stop in turn.
      expect(await a.stop()).toBe(STOPPED);
      if (STOPS_GRACEFULLY) expect(fs.existsSync(a.portFile)).toBe(false);

      const d = await runServer(root, "127.0.0.1", "port-d", children);
      expect(d.status).toBe("started");
      if (d.status === "started") expect(await d.stop()).toBe(STOPPED);
      if (STOPS_GRACEFULLY) expect(readServerLock(root)).toBeNull();
      expect(await liveServerLock(root)).toBeNull();
    } finally {
      for (const p of children) {
        if (p.child.exitCode === null && p.child.signalCode === null) p.child.kill("SIGKILL");
      }
      await Promise.all(children.map((p) => p.closed));
    }
  }, 30_000);
});

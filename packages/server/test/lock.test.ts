/**
 * Server instance lock: CLI discovery contract (read/alive/release) and single-owner enforcement
 * across real server processes sharing a data root.
 * - A launch probe leaves a new root untouched and never owns a released root.
 * - A server racing a short shared probe can claim the root when the probe closes.
 * - A third party holding a shared lock must not let a server claim the root.
 * - While one server runs, a second on the same root exits 3, whatever address it was given and
 *   whether or not the discovery file is there; once the first has stopped, by signal or by the
 *   desktop app's request, the next one starts.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tryLock } from "fs-native-extensions";
import { describe, expect, it } from "vitest";
import { mintApiToken } from "@prismshadow/penguin-library-auth/auth-token";
import { SESSION_COOKIE } from "@prismshadow/penguin-library-auth/middleware";
import {
  acquireRootOwner,
  acquireServerLock,
  isRootOwned,
  isServerLockAlive,
  liveServerLock,
  readServerLock,
  releaseServerLock,
  serverLockPath,
} from "../src/lock.js";
import { makeTempRoot } from "./helpers.js";

const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));

/**
 * A loopback address besides 127.0.0.1. macOS gives its loopback interface no other IPv4 address,
 * so a server cannot listen on 127.0.0.2 there.
 */
const OTHER_LOOPBACK = process.platform === "darwin" ? "::1" : "127.0.0.2";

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
  | {
      status: "started";
      port: number;
      portFile: string;
      /** Asks the server to stop as the desktop app does, and waits for its exit code. */
      requestStop: () => Promise<number | null>;
      /** SIGTERM. Windows cannot deliver one (Node ends the process instead): it asks there. */
      stop: () => Promise<number | null>;
    }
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
      clearInterval(poll);
      clearTimeout(timer);
      fn();
    };
    const check = () => {
      if (!fs.existsSync(portFile)) return;
      const port = Number(fs.readFileSync(portFile, "utf8").trim());
      if (port > 0) {
        const requestStop = async () => {
          const minted = mintApiToken(root, { via: "desktop" });
          if (minted.outcome !== "minted") throw new Error(`no credential: ${minted.outcome}`);
          // The App is at localhost; 127.0.0.1 is the address of previews, and has no API.
          const at = host === "127.0.0.1" ? "localhost" : host;
          const origin = `http://${at.includes(":") ? `[${at}]` : at}:${port}`;
          const res = await fetch(`${origin}/api/desktop/shutdown`, {
            method: "POST",
            headers: { cookie: `${SESSION_COOKIE}=${minted.token}`, origin },
          });
          if (res.status !== 202) throw new Error(`shutdown: ${res.status} ${await res.text()}`);
          return closed;
        };
        const stop = () =>
          process.platform === "win32" ? requestStop() : (child.kill("SIGTERM"), closed);
        const pid = child.pid;
        done(() => resolve({ status: "started", pid, port, portFile, requestStop, stop }));
      }
    };
    // Looked for as the desktop app does: on macOS an event of fs.watch can fail to come.
    const poll = setInterval(check, 50);
    const timer = setTimeout(() => done(() => reject(new Error(`timeout\n${stderr}`))), 15_000);
    void closed.then((code) => {
      check();
      done(() => resolve({ status: "exited", pid: child.pid, code, stderr }));
    });
    check();
  });
}

describe("server lock", () => {
  it("probes a root without creating files or blocking a future owner", async () => {
    const root = await makeTempRoot();
    expect(isRootOwned(root)).toBe(false);
    expect(fs.existsSync(path.join(root, "server.owner"))).toBe(false);
    const claim = await acquireRootOwner(root);
    if (!claim.ok) throw new Error("Could not take the test root");
    try {
      expect(isRootOwned(root)).toBe(true);
      expect(isRootOwned(await makeTempRoot())).toBe(false);
    } finally {
      claim.owner.release();
    }
    expect(isRootOwned(root)).toBe(false);
  });

  it("claims the root when a concurrent shared probe closes", async () => {
    const root = await makeTempRoot();
    const reader = fs.openSync(path.join(root, "server.owner"), "a+");
    let pending: ReturnType<typeof acquireRootOwner>;
    try {
      expect(tryLock(reader, { shared: true })).toBe(true);
      pending = acquireRootOwner(root);
    } finally {
      fs.closeSync(reader);
    }
    const claim = await pending;
    if (!claim.ok) throw new Error("A probe prevented server startup");
    claim.owner.release();
  });

  it("refuses to start if a shared lock stays held", async () => {
    const root = await makeTempRoot();
    const reader = fs.openSync(path.join(root, "server.owner"), "a+");
    try {
      expect(tryLock(reader, { shared: true })).toBe(true);
      expect(isRootOwned(root)).toBe(false);
      expect(await acquireRootOwner(root)).toEqual({ ok: false, existing: null });
    } finally {
      fs.closeSync(reader);
    }
  });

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
      const a = await runServer(root, OTHER_LOOPBACK, "port-a", children);
      expect(a.status, a.status === "exited" ? a.stderr : "").toBe("started");
      if (a.status !== "started") return;
      const lockA = readServerLock(root);
      expect(lockA).toMatchObject({ pid: a.pid, port: a.port });

      // Another server on a different address must exit 3 without overwriting A's discovery.
      const b = await runServer(root, "127.0.0.1", "port-b", children);
      expect(b).toMatchObject({ status: "exited", code: 3 });
      if (b.status === "exited") expect(b.stderr).toContain(`pid ${a.pid}`);
      expect(readServerLock(root)).toEqual(lockA);

      // Even if discovery metadata is missing while A is serving, a contender still exits 3.
      fs.rmSync(serverLockPath(root), { force: true });
      const c = await runServer(root, "127.0.0.1", "port-c", children);
      expect(c).toMatchObject({ status: "exited", code: 3 });
      if (c.status === "exited") expect(c.stderr).not.toContain("undefined");
      expect(readServerLock(root)).toBeNull();

      // Normal stop releases the root so another server can start and shut down cleanly.
      expect(await a.stop()).toBe(0);
      expect(fs.existsSync(a.portFile)).toBe(false);

      const d = await runServer(root, "127.0.0.1", "port-d", children);
      expect(d.status, d.status === "exited" ? d.stderr : "").toBe("started");
      if (d.status === "started") expect(await d.requestStop()).toBe(0);
      expect(readServerLock(root)).toBeNull();
    } finally {
      for (const p of children) {
        if (p.child.exitCode === null && p.child.signalCode === null) p.child.kill("SIGKILL");
      }
      await Promise.all(children.map((p) => p.closed));
    }
  }, 30_000);
});

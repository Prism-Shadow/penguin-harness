/**
 * Serve CLI smoke:
 * - Given a fresh data directory, `serve` creates rsi.db, blobs/, admin-token, and server.lock,
 *   answers /healthz, and releases the lock on SIGTERM.
 * - POSIX spawns the built binary and sends a real SIGTERM; Windows drives `runCli` in-process
 *   because its process signals are not delivered as catchable events.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "../src/bin.js";
import { readServerLock } from "../src/lock.js";

const DIST_BIN = path.resolve(process.cwd(), "dist", "bin.js");

function waitForUrl(child: ReturnType<typeof spawn>): Promise<string> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
      const match = /listening (http:\/\/\S+)/.exec(stdout);
      if (match !== null) resolve(match[1]!);
    });
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code !== 0) reject(new Error(`serve exited with ${code}: ${stdout}`));
    });
  });
}

async function assertDataFiles(dataDir: string, pid: number | undefined): Promise<void> {
  expect(existsSync(path.join(dataDir, "rsi.db"))).toBe(true);
  expect(existsSync(path.join(dataDir, "blobs"))).toBe(true);
  expect(existsSync(path.join(dataDir, "admin-token"))).toBe(true);
  expect(readServerLock(dataDir)?.pid).toBe(pid);
}

describe("serve CLI smoke", () => {
  const dirs: string[] = [];

  beforeAll(() => {
    if (process.platform !== "win32" && !existsSync(DIST_BIN)) {
      execFileSync("pnpm", ["--filter", "@prismshadow/rsi-server", "build"], {
        cwd: path.resolve(process.cwd(), "../.."),
        stdio: "ignore",
        timeout: 120_000,
      });
    }
  }, 120_000);

  afterEach(async () => {
    while (dirs.length > 0) {
      await rm(dirs.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it("creates the data files, answers healthz, and releases the lock on SIGTERM", async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), "rsi-bin-serve-"));
    dirs.push(dataDir);

    if (process.platform === "win32") {
      const lines: string[] = [];
      let resolveListening!: (url: string) => void;
      const listening = new Promise<string>((resolve) => {
        resolveListening = resolve;
      });
      const running = runCli(
        ["serve", "--host", "127.0.0.1", "--port", "0", "--data-dir", dataDir],
        {
          stdout: (line) => {
            lines.push(line);
            const match = /^listening (http:\/\/\S+)/.exec(line);
            if (match !== null) resolveListening(match[1]!);
          },
          stderr: () => undefined,
        },
      );
      const url = await listening;
      let stopped = false;
      try {
        await assertDataFiles(dataDir, process.pid);
        const health = await fetch(`${url}/healthz`);
        expect(health.status).toBe(200);
        expect(await health.json()).toMatchObject({ ok: true });

        expect(process.emit("SIGTERM")).toBe(true);
        await expect(running).resolves.toBe(0);
        stopped = true;
      } finally {
        if (!stopped) {
          process.emit("SIGTERM");
          await running.catch(() => undefined);
        }
      }
      expect(readServerLock(dataDir)).toBeNull();
      return;
    }

    const child = spawn(
      process.execPath,
      [DIST_BIN, "serve", "--host", "127.0.0.1", "--port", "0", "--data-dir", dataDir],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    const url = await waitForUrl(child);
    let exited = false;
    try {
      await assertDataFiles(dataDir, child.pid);
      const health = await fetch(`${url}/healthz`);
      expect(health.status).toBe(200);
      expect(await health.json()).toMatchObject({ ok: true });

      child.kill("SIGTERM");
      const code = await new Promise<number | null>((resolve) => {
        child.once("exit", (exitCode) => resolve(exitCode));
      });
      exited = true;
      expect(code).toBe(0);
    } finally {
      if (!exited) {
        child.kill("SIGTERM");
        await new Promise<void>((resolve) => {
          child.once("exit", () => resolve());
        });
      }
    }
    expect(readServerLock(dataDir)).toBeNull();
  }, 30_000);
});

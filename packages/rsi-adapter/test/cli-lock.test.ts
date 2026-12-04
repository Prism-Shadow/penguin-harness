/**
 * One-shot CLI writers share the daemon's state-directory lock:
 * - While a live process holds adapter.lock, `spool-once` refuses with exit 1 and the
 *   "already running" error before it opens state.db.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { acquireAdapterLock } from "../src/lock.js";

const BIN = fileURLToPath(new URL("../src/bin.ts", import.meta.url));
const TSX_CLI = createRequire(import.meta.url).resolve("tsx/cli");

function runCli(args: string[]): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TSX_CLI, BIN, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, RSI_ADAPTER_PROFILE: "" },
      windowsHide: true,
    });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stderr }));
  });
}

describe("CLI state lock", () => {
  const stateDir = mkdtempSync(path.join(os.tmpdir(), "rsi-cli-lock-"));
  const release = acquireAdapterLock(stateDir);

  afterAll(() => {
    release();
    rmSync(stateDir, { recursive: true, force: true });
  });

  it("refuses spool-once while a process holds the state directory", async () => {
    const { code, stderr } = await runCli(["spool-once", "--state-dir", stateDir]);
    expect(code).toBe(1);
    expect(stderr).toContain("already running");
    expect(existsSync(path.join(stateDir, "state.db"))).toBe(false);
  }, 30_000);
});

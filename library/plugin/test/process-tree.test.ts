/**
 * The child processes an install runs, stopped as a whole tree when the install is cancelled
 * (process-tree.ts), on every OS — the Windows runner of `ci:full` included:
 *
 * - Given a child that has started a process of its own, when the install it runs for is
 *   cancelled, the child and the process it started have both exited by the time the run
 *   settles, and the run settles as cancelled — not as a failure.
 * - Given the install's own signal (the ambient one the route sets), a run started without a
 *   signal of its own is stopped by it the same way.
 * - Given no cancel, a child's output is answered whole, and a failing exit rejects with its
 *   code and what it said on stderr.
 */
import { existsSync, readFileSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { InstallCancelled, withInstallSignal } from "../src/install-cancel.js";
import { runChild } from "../src/process-tree.js";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

/** Whether a process still runs; a zombie (exited, not yet reaped) counts as gone. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  if (process.platform === "linux") {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      return stat.slice(stat.lastIndexOf(")") + 2)[0] !== "Z";
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * A script that starts a grandchild — as npm starts an install script — writes both pids to
 * `pids`, then waits for ever, as does the grandchild.
 */
async function parentScript(): Promise<{ script: string; pids: string }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-process-tree-"));
  dirs.push(dir);
  const pids = path.join(dir, "pids");
  const script = path.join(dir, "parent.cjs");
  await fs.writeFile(
    script,
    [
      'const { spawn } = require("node:child_process");',
      'const fs = require("node:fs");',
      'const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });',
      `fs.writeFileSync(${JSON.stringify(pids)}, process.pid + " " + child.pid);`,
      "setInterval(() => {}, 1000);",
    ].join("\n"),
  );
  return { script, pids };
}

const readPids = (file: string) =>
  readFileSync(file, "utf8")
    .trim()
    .split(" ")
    .map((n) => Number(n));

describe("a cancelled install's child process", () => {
  it("is stopped with the process it started, and the run settles as cancelled", async () => {
    const { script, pids } = await parentScript();
    const cancel = new AbortController();
    const run = runChild(process.execPath, [script], { signal: cancel.signal });
    const settled = run.then(
      () => "resolved",
      (err: unknown) => err,
    );
    await expect.poll(() => existsSync(pids), { timeout: 10_000 }).toBe(true);
    const [parent, grandchild] = readPids(pids);
    expect(alive(parent!)).toBe(true);
    expect(alive(grandchild!)).toBe(true);

    cancel.abort();
    expect(await settled).toBeInstanceOf(InstallCancelled);
    // The parent has exited by the time the run settles; the grandchild follows its tree.
    expect(alive(parent!)).toBe(false);
    await expect.poll(() => alive(grandchild!), { timeout: 10_000 }).toBe(false);
  }, 30_000);

  it("is stopped by the install's own signal when the run names none", async () => {
    const { script, pids } = await parentScript();
    const cancel = new AbortController();
    const settled = withInstallSignal(cancel.signal, () =>
      runChild(process.execPath, [script]),
    ).then(
      () => "resolved",
      (err: unknown) => err,
    );
    await expect.poll(() => existsSync(pids), { timeout: 10_000 }).toBe(true);
    const [parent, grandchild] = readPids(pids);
    cancel.abort();
    expect(await settled).toBeInstanceOf(InstallCancelled);
    expect(alive(parent!)).toBe(false);
    await expect.poll(() => alive(grandchild!), { timeout: 10_000 }).toBe(false);
  }, 30_000);
});

describe("a child process nobody cancels", () => {
  it("answers its output whole, and a failing exit rejects with its code and stderr", async () => {
    const ok = await runChild(process.execPath, ["-e", 'process.stdout.write("done")'], {
      signal: new AbortController().signal,
    });
    expect(ok.stdout).toBe("done");
    const failed = await runChild(process.execPath, [
      "-e",
      'process.stderr.write("npm error code E404"); process.exit(3)',
    ]).then(
      () => null,
      (err: unknown) => err as { code?: number; stderr: string; killed: boolean },
    );
    expect(failed).toMatchObject({ code: 3, stderr: "npm error code E404", killed: false });
  });
});

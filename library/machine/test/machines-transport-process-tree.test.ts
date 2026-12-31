/**
 * Process-tree cleanup for machine transport children (`ssh` and `scp`), cross-platform.
 *
 * On Windows, `child.kill()` terminates only the direct child PID; nested `ssh -W` processes
 * spawned by `ProxyJump` keep running as orphans unless the whole process tree is stopped.
 * These scenarios use `process.execPath` to build real multi-level process trees so they run
 * identically on Windows and POSIX without requiring a network or a POSIX `/bin/sh`.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stopProcessTree, stopTreeOnExit } from "../src/process-tree.js";
import { run, runWithInput } from "@prismshadow/penguin-library-machine/transport/exec";
import { waitFor } from "./helpers/wait-for.js";

const temps: string[] = [];
const strays: number[] = [];

const makeTemp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-proc-tree-"));
  temps.push(dir);
  return dir;
};

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

afterEach(() => {
  for (const pid of strays.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // Already gone.
    }
  }
  for (const dir of temps.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Writes a script that spawns a child -> grandchild chain (matching a two-hop ssh ProxyJump),
 * records both descendant PIDs as JSON in `pidsFile`, and stays alive until terminated.
 */
function writeTreeScript(dir: string, pidsFile: string): string {
  const script = path.join(dir, "tree.mjs");
  const childScript = path.join(dir, "middle.mjs");
  fs.writeFileSync(
    childScript,
    [
      'import { spawn } from "node:child_process";',
      'import fs from "node:fs";',
      "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {",
      "  stdio: 'ignore',",
      "  windowsHide: true,",
      "});",
      `fs.writeFileSync(${JSON.stringify(pidsFile)}, JSON.stringify({ middle: process.pid, grandchild: grandchild.pid }));`,
      "setInterval(() => {}, 1000);",
    ].join("\n"),
  );
  fs.writeFileSync(
    script,
    [
      'import { spawn } from "node:child_process";',
      `spawn(process.execPath, [${JSON.stringify(childScript)}], { stdio: 'ignore', windowsHide: true });`,
      "setInterval(() => {}, 1000);",
    ].join("\n"),
  );
  return script;
}

async function readPids(pidsFile: string): Promise<{ middle: number; grandchild: number }> {
  await waitFor(
    () => fs.existsSync(pidsFile) && fs.readFileSync(pidsFile, "utf8").includes("}"),
    5000,
  );
  const pids = JSON.parse(fs.readFileSync(pidsFile, "utf8")) as {
    middle: number;
    grandchild: number;
  };
  strays.push(pids.middle, pids.grandchild);
  return pids;
}

describe("process-tree cleanup", () => {
  it.each([false, true])("stopProcessTree stops a three-level tree (sync=%s)", async (sync) => {
    const dir = makeTemp();
    const pidsFile = path.join(dir, "pids.json");
    const script = writeTreeScript(dir, pidsFile);
    const detached = process.platform !== "win32";
    const root = spawn(process.execPath, [script], {
      stdio: "ignore",
      windowsHide: true,
      detached,
    });
    if (root.pid !== undefined) strays.push(root.pid);

    const { middle, grandchild } = await readPids(pidsFile);
    expect(isRunning(middle)).toBe(true);
    expect(isRunning(grandchild)).toBe(true);

    stopProcessTree(root, { group: detached, sync });

    await waitFor(
      () =>
        (root.pid === undefined || !isRunning(root.pid)) &&
        !isRunning(middle) &&
        !isRunning(grandchild),
      5000,
    );
  });

  it("stopTreeOnExit shares one process exit listener and removes it once all children finish", () => {
    const before = process.listenerCount("exit");
    const fakeChild = { pid: undefined, exitCode: 0, signalCode: null } as unknown as ReturnType<
      typeof spawn
    >;
    const disarms = Array.from({ length: 15 }, () => stopTreeOnExit(fakeChild));
    expect(process.listenerCount("exit")).toBe(before + 1);
    for (const disarm of disarms) disarm();
    expect(process.listenerCount("exit")).toBe(before);
  });

  it("runWithInput stops the entire descendant tree on timeout", async () => {
    const dir = makeTemp();
    const pidsFile = path.join(dir, "pids.json");
    const script = writeTreeScript(dir, pidsFile);
    const detached = process.platform !== "win32";

    const pending = runWithInput(process.execPath, [script], {
      input: Buffer.from("payload"),
      timeoutMs: 1_500,
      detached,
    });
    const { middle, grandchild } = await readPids(pidsFile);

    const result = await pending;
    expect(result.timedOut).toBe(true);
    await waitFor(() => !isRunning(middle) && !isRunning(grandchild), 5000);
  });

  it("run stops the entire descendant tree on timeout", async () => {
    const dir = makeTemp();
    const pidsFile = path.join(dir, "pids.json");
    const script = writeTreeScript(dir, pidsFile);
    const detached = process.platform !== "win32";

    const pending = run(process.execPath, [script], {
      timeoutMs: 1_500,
      detached,
    });
    const { middle, grandchild } = await readPids(pidsFile);

    const result = await pending;
    expect(result.timedOut).toBe(true);
    await waitFor(() => !isRunning(middle) && !isRunning(grandchild), 5000);
  });
});

/**
 * Finding and spawning the `codex` executable.
 *
 * - An explicit path wins; otherwise `CODEX_BIN`; otherwise a PATH lookup; otherwise a clear
 *   error that names both ways to configure it.
 * - On Windows an npm-style `codex.cmd` shim cannot be spawned directly. When its source
 *   `codex.js` sits beside it (the usual npm layout) the plan runs that script with the current
 *   Node binary — the one form with no batch quoting to get wrong; otherwise it falls back to
 *   `cmd.exe /d /c <shim>`, letting Node quote a path that contains spaces.
 * - A resolved plan really spawns the shim and gets its output back.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  findCodexExecutable,
  resolveCodexCommand,
  spawnCodex,
  type ResolveCodexCommandOptions,
} from "../src/drivers/codex/executable.js";

const isWindows = process.platform === "win32";

/** Tests name the platform on the options channel, exactly as production names it. */
function resolveFor(
  executable: string,
  options: ResolveCodexCommandOptions,
  platform: NodeJS.Platform,
) {
  return resolveCodexCommand(executable, { ...options, platform });
}
const dirs: string[] = [];

function scratch(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "rsi-exec-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The npm layout: `node_modules/@openai/codex/bin/codex.js` beside the `.cmd` shim directory. */
function npmLayout(prefix: string): { shim: string; source: string } {
  const binDir = path.join(prefix, "node_modules", ".bin");
  mkdirSync(binDir, { recursive: true });
  const shim = path.join(binDir, "codex.cmd");
  writeFileSync(shim, "@echo off\r\necho shim-ran %*\r\n");
  const source = path.join(prefix, "node_modules", "@openai", "codex", "bin", "codex.js");
  mkdirSync(path.dirname(source), { recursive: true });
  writeFileSync(source, "console.log('source-ran ' + process.argv.slice(2).join(' '));\n");
  return { shim, source };
}

/** A shim with no sibling script: the `cmd.exe` fallback is the only way to run it. */
function bareShim(dir: string): string {
  const shim = path.join(dir, "codex.cmd");
  writeFileSync(shim, "@echo off\r\necho shim-ran %*\r\n");
  return shim;
}

function runPlan(
  plan: ReturnType<typeof resolveCodexCommand>,
  args: readonly string[],
): Promise<{ stdout: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(plan.command, [...plan.argsPrefix, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout, code }));
  });
}

describe("findCodexExecutable", () => {
  it("returns an explicit path without consulting the PATH", () => {
    const lookup = (): string[] => {
      throw new Error("the PATH must not be consulted");
    };
    const explicit = isWindows ? "C:\\tools\\codex.exe" : "/tools/codex";
    expect(findCodexExecutable(explicit, { PATH: "" }, lookup)).toBe(explicit);
  });

  it("prefers CODEX_BIN over the PATH", () => {
    const explicit = isWindows ? "C:\\tools\\codex.cmd" : "/tools/codex";
    const lookup = (): string[] => {
      throw new Error("the PATH must not be consulted");
    };
    expect(findCodexExecutable(undefined, { CODEX_BIN: explicit }, lookup)).toBe(explicit);
  });

  it("uses the first PATH hit", () => {
    expect(findCodexExecutable(undefined, {}, () => ["C:\\b\\codex.cmd"])).toBe("C:\\b\\codex.cmd");
  });

  it("names both configuration paths when nothing is found", () => {
    expect(() => findCodexExecutable(undefined, {}, () => [])).toThrow(/codexCommand|CODEX_BIN/);
  });
});

describe("resolveCodexCommand", () => {
  it("spawns a POSIX-style executable directly", () => {
    const plan = resolveFor("/usr/local/bin/codex", { exists: () => true }, "linux");
    expect(plan).toMatchObject({ command: "/usr/local/bin/codex", argsPrefix: [], batch: false });
  });

  it("spawns a Windows .exe directly", () => {
    const plan = resolveFor("C:\\tools\\codex.exe", { exists: () => true }, "win32");
    expect(plan).toMatchObject({ command: "C:\\tools\\codex.exe", argsPrefix: [], batch: false });
  });

  // The npm layout is built on the real filesystem, so it only means anything on Windows.
  it.skipIf(!isWindows)(
    "runs the npm shim's own codex.js with the current Node when it exists",
    () => {
      const { shim, source } = npmLayout(scratch());
      const plan = resolveFor(shim, {}, "win32");
      expect(plan).toMatchObject({
        command: process.execPath,
        argsPrefix: [source],
        batch: false,
        source,
      });
    },
  );

  it("falls back to cmd.exe for a Windows .cmd with no sibling script", () => {
    const shim = path.join("C:\\Users\\Jane Doe\\AppData\\Roaming\\npm", "codex.cmd");
    const plan = resolveFor(shim, { exists: (file) => file === shim, env: {} }, "win32");
    expect(plan.command.toLowerCase()).toMatch(/cmd(\.exe)?$/);
    expect(plan.argsPrefix).toEqual(["/d", "/c", shim]);
    expect(plan.batch).toBe(true);
    expect(plan.source).toBeUndefined();
  });

  it("keeps the .cmd treatment on Windows only", () => {
    const plan = resolveFor("/tmp/codex.cmd", { exists: () => true }, "linux");
    expect(plan.batch).toBe(false);
    expect(plan.argsPrefix).toEqual([]);
  });

  it("rewrites the extensionless npm wrapper that `where codex` returns to its .cmd sibling", () => {
    const dir = "C:\\Users\\Jane Doe\\AppData\\Roaming\\npm";
    const wrapper = path.win32.normalize(`${dir}\\codex`);
    const shim = path.win32.normalize(`${dir}\\codex.cmd`);
    const source = path.win32.join(dir, "node_modules", "@openai", "codex", "bin", "codex.js");
    const plan = resolveFor(
      wrapper,
      { exists: (file) => file === shim || file === source, env: {} },
      "win32",
    );
    expect(plan).toMatchObject({
      command: process.execPath,
      argsPrefix: [source],
      batch: false,
      source,
    });
  });

  it("spawns an extensionless Windows file with no launcher sibling directly", () => {
    const plan = resolveFor(
      "C:\\tools\\codex",
      { exists: (file) => file === "C:\\tools\\codex" },
      "win32",
    );
    expect(plan).toMatchObject({ command: "C:\\tools\\codex", argsPrefix: [], batch: false });
  });

  it("refuses a Windows path with no runnable launcher", () => {
    expect(() => resolveFor("C:\\tools\\codex.ps1", { exists: () => true }, "win32")).toThrow(
      /no runnable Windows launcher/,
    );
  });

  it("refuses a path that does not exist", () => {
    expect(() =>
      resolveFor(
        "C:\\missing\\codex.exe",
        { exists: (file) => file !== "C:\\missing\\codex.exe" },
        "win32",
      ),
    ).toThrow(/does not exist/);
  });
});

describe.skipIf(!isWindows)("a resolved Windows plan really runs", () => {
  it("runs the npm shim through its sibling codex.js and returns the script's output", async () => {
    const { shim } = npmLayout(scratch());
    const plan = resolveFor(shim, {}, "win32");
    const { stdout, code } = await runPlan(plan, ["--version"]);
    expect(code).toBe(0);
    expect(stdout).toContain("source-ran --version");
  });

  it("runs a bare .cmd shim through cmd.exe and returns its output", async () => {
    const plan = resolveFor(bareShim(scratch()), {}, "win32");
    const { stdout, code } = await runPlan(plan, ["--version"]);
    expect(code).toBe(0);
    expect(stdout).toContain("shim-ran");
    expect(stdout).toContain("--version");
  });
});

describe("spawnCodex", () => {
  it("spawns through the plan with the caller's cwd and env", async () => {
    if (!isWindows) return;
    const { shim } = npmLayout(scratch());
    const plan = resolveFor(shim, {}, "win32");
    const child = spawnCodex(
      plan,
      { stdio: ["ignore", "pipe", "pipe"], cwd: os.tmpdir(), env: { ...process.env } },
      ["hello"],
    );
    let stdout = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    await new Promise<void>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", () => resolve());
    });
    expect(stdout).toContain("source-ran hello");
  });
});

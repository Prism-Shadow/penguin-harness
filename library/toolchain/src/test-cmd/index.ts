/**
 * `pek test`: unified host test entrypoint for `packages/server` and `packages/web`.
 *
 * - Library packages do not define standalone `pek test` hosts; invoking `pek test` with no
 *   targets inside `library/*` fails with usage error (exit code 2).
 * - Invoking `pek test [vitestFlags...]` inside a host package (`packages/server` or
 *   `packages/web`) prepares its interface tables (unless `--no-gen` or `--shard` is passed)
 *   and runs Vitest with all forwarded flags.
 * - Invoking `pek test library/<name> [library/<name>...] [vitestFlags...]` from the repo root
 *   or a host package discovers and runs the library's Node slice, server-side tests importing
 *   that library, and web-side tests (its `src/web/test/**` plus `packages/web/test/**` files
 *   importing that library).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { Command } from "commander";
import { UsageError, type PenguinKitIo } from "../kit-context.js";

/** One runnable test invocation planned by {@link planTestRun}. */
export interface PlannedTestStep {
  readonly label: string;
  readonly cwd: string;
  readonly command: string;
  readonly args: readonly string[];
}

export interface TestCommandOptions {
  readonly cwd?: string;
  readonly runStep?: (step: PlannedTestStep) => number;
}

/** Find the monorepo root by walking upward until `pnpm-workspace.yaml` is found. */
export function findWorkspaceRoot(startDir: string): string {
  let cur = resolve(startDir);
  for (;;) {
    if (existsSync(join(cur, "pnpm-workspace.yaml"))) return cur;
    const parent = resolve(cur, "..");
    if (parent === cur) return resolve(startDir);
    cur = parent;
  }
}

function walkTestFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === "node_modules" || ent.name === "dist" || ent.name === ".git") continue;
    const full = join(dir, ent.name);
    if (ent.isDirectory()) walkTestFiles(full, out);
    else if (/\.(test|spec)\.(ts|tsx|mts|cts)$/.test(ent.name)) out.push(full);
  }
  return out.sort();
}

function filesImportingPackage(testDir: string, pkgName: string): string[] {
  const escaped = pkgName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`["']${escaped}(?:/[^"']*)?["']`);
  return walkTestFiles(testDir).filter((file) => re.test(readFileSync(file, "utf8")));
}

function hasFlag(flags: readonly string[], name: string): boolean {
  return flags.some((f) => f === name || f.startsWith(`${name}=`));
}

/** Parse raw `pek test` arguments into target paths vs Vitest passthrough flags. */
export function splitTestArgs(rawArgs: readonly string[]): {
  targets: string[];
  vitestFlags: string[];
  noGen: boolean;
} {
  const targets: string[] = [];
  const vitestFlags: string[] = [];
  let noGen = false;
  let afterDoubleDash = false;

  for (const arg of rawArgs) {
    if (afterDoubleDash) {
      vitestFlags.push(arg);
      continue;
    }
    if (arg === "--") {
      afterDoubleDash = true;
      continue;
    }
    if (arg === "--no-gen") {
      noGen = true;
      continue;
    }
    if (arg.startsWith("-")) {
      vitestFlags.push(arg);
      continue;
    }
    // Positional args that look like library/package paths are targets; test file filters
    // stay forwarded to Vitest when invoked inside a host package without library paths.
    if (
      /^(?:\.\.?\/)*library\/[^/]+/.test(arg) ||
      /^(?:\.\.?\/)*packages\/(?:server|web)\/?$/.test(arg)
    ) {
      targets.push(arg);
    } else {
      vitestFlags.push(arg);
    }
  }
  return { targets, vitestFlags, noGen };
}

function resolveLibraryName(absPath: string, root: string): string {
  const rel = relative(root, absPath).replace(/\\/g, "/");
  const match = /^library\/([^/]+)/.exec(rel);
  if (!match) {
    throw new UsageError(`Unsupported pek test target '${rel}' (expected library/<name>)`);
  }
  const domain = match[1]!;
  const pkgPath = join(root, "library", domain, "package.json");
  if (!existsSync(pkgPath)) {
    throw new UsageError(`Library target '${rel}' does not exist or has no package.json`);
  }
  return domain;
}

/**
 * Pure planner returning the exact ordered command steps for a `pek test` invocation.
 * Throws {@link UsageError} when called bare inside a `library/*` package or given invalid targets.
 */
export function planTestRun(
  rawArgs: readonly string[],
  cwdInput = process.cwd(),
): PlannedTestStep[] {
  const cwd = resolve(cwdInput);
  const root = findWorkspaceRoot(cwd);
  const relCwd = relative(root, cwd).replace(/\\/g, "/");
  const { targets, vitestFlags, noGen } = splitTestArgs(rawArgs);
  const skipGen = noGen || hasFlag(vitestFlags, "--shard");
  const steps: PlannedTestStep[] = [];

  const addServerGen = (): void => {
    const serverDir = join(root, "packages/server");
    const ifacesPath = join(serverDir, "src/ifaces.json");
    if (!skipGen || !existsSync(ifacesPath)) {
      steps.push({
        label: "server:gen:ifaces",
        cwd: serverDir,
        command: "pnpm",
        args: ["run", "gen:ifaces"],
      });
    }
  };

  const addWebGen = (): void => {
    const webDir = join(root, "packages/web");
    const hasAll =
      existsSync(join(webDir, "test/ifaces.json")) &&
      existsSync(join(webDir, "src/ifaces.json")) &&
      existsSync(join(webDir, "src/plugin-web.gen.ts"));
    if (!skipGen || !hasAll) {
      steps.push({
        label: "web:gen:ifaces",
        cwd: webDir,
        command: "node",
        args: ["scripts/gen-web-table.mjs", "--tests"],
      });
    }
  };

  // Case 1: no library targets -> run host suite for cwd.
  if (targets.length === 0) {
    if (relCwd.startsWith("library/")) {
      throw new UsageError(
        "Library packages do not have a standalone 'pek test' host. Run 'pek test library/<name>' from the repo root or a host package (packages/server or packages/web).",
      );
    }
    if (relCwd === "packages/server") {
      addServerGen();
      steps.push({
        label: "server:vitest",
        cwd,
        command: "pnpm",
        args: ["exec", "vitest", "run", "--passWithNoTests", ...vitestFlags],
      });
      return steps;
    }
    if (relCwd === "packages/web") {
      addWebGen();
      steps.push({
        label: "web:vitest",
        cwd,
        command: "pnpm",
        args: ["exec", "vitest", "run", "--passWithNoTests", ...vitestFlags],
      });
      return steps;
    }
    throw new UsageError(
      "Specify a library path ('pek test library/<name>') or run 'pek test' from packages/server or packages/web.",
    );
  }

  // Case 2: explicit host target (packages/server or packages/web)
  const hostTargets = targets.filter((t) => /^(?:\.\.?\/)*packages\/(?:server|web)\/?$/.test(t));
  const libTargets = targets.filter((t) => !hostTargets.includes(t));

  const resolveTargetPath = (target: string): string =>
    /^\.\.?\//.test(target) ? resolve(cwd, target) : resolve(root, target);

  for (const t of hostTargets) {
    const abs = resolveTargetPath(t);
    const rel = relative(root, abs).replace(/\\/g, "/");
    if (rel === "packages/server") {
      addServerGen();
      steps.push({
        label: "server:vitest",
        cwd: abs,
        command: "pnpm",
        args: ["exec", "vitest", "run", "--passWithNoTests", ...vitestFlags],
      });
    } else if (rel === "packages/web") {
      addWebGen();
      steps.push({
        label: "web:vitest",
        cwd: abs,
        command: "pnpm",
        args: ["exec", "vitest", "run", "--passWithNoTests", ...vitestFlags],
      });
    }
  }

  if (libTargets.length === 0) return steps;

  const domains = [
    ...new Set(libTargets.map((t) => resolveLibraryName(resolveTargetPath(t), root))),
  ];
  const runLibSlice = true;
  const runServerSlice = true;
  const runWebSlice = true;

  const serverDir = join(root, "packages/server");
  const webDir = join(root, "packages/web");

  if (runLibSlice) {
    for (const domain of domains) {
      const libDir = join(root, "library", domain);
      const nodeFiles = walkTestFiles(join(libDir, "test"));
      if (nodeFiles.length === 0) continue;
      steps.push({
        label: `library/${domain}:vitest`,
        cwd: libDir,
        command: "pnpm",
        args: [
          "exec",
          "vitest",
          "run",
          "--passWithNoTests",
          ...vitestFlags,
          ...nodeFiles.map((f) => relative(libDir, f).replace(/\\/g, "/")),
        ],
      });
    }
  }

  if (runServerSlice) {
    const serverFiles = new Set<string>();
    for (const domain of domains) {
      const pkg = JSON.parse(
        readFileSync(join(root, "library", domain, "package.json"), "utf8"),
      ) as {
        name: string;
      };
      for (const file of filesImportingPackage(join(serverDir, "test"), pkg.name)) {
        serverFiles.add(relative(serverDir, file).replace(/\\/g, "/"));
      }
    }
    if (serverFiles.size > 0) {
      addServerGen();
      steps.push({
        label: "server:related",
        cwd: serverDir,
        command: "pnpm",
        args: [
          "exec",
          "vitest",
          "run",
          "--passWithNoTests",
          ...vitestFlags,
          ...[...serverFiles].sort(),
        ],
      });
    }
  }

  if (runWebSlice) {
    const webFiles = new Set<string>();
    for (const domain of domains) {
      const libWebTestDir = join(root, "library", domain, "src/web/test");
      for (const file of walkTestFiles(libWebTestDir)) {
        webFiles.add(relative(webDir, file).replace(/\\/g, "/"));
      }
      const pkg = JSON.parse(
        readFileSync(join(root, "library", domain, "package.json"), "utf8"),
      ) as {
        name: string;
      };
      for (const file of filesImportingPackage(join(webDir, "test"), pkg.name)) {
        webFiles.add(relative(webDir, file).replace(/\\/g, "/"));
      }
    }
    if (webFiles.size > 0) {
      addWebGen();
      steps.push({
        label: "web:related",
        cwd: webDir,
        command: "pnpm",
        args: [
          "exec",
          "vitest",
          "run",
          "--passWithNoTests",
          ...vitestFlags,
          ...[...webFiles].sort(),
        ],
      });
    }
  }

  return steps;
}

function defaultRunStep(step: PlannedTestStep): number {
  const spawn = (command: string, args: readonly string[]): number => {
    const res = spawnSync(command, [...args], {
      cwd: step.cwd,
      stdio: "inherit",
    });
    if (res.error) {
      throw new Error(`Failed to run '${command}': ${res.error.message}`);
    }
    return res.status ?? 1;
  };
  if (step.command !== "pnpm") return spawn(step.command, step.args);

  const npmExec = process.env.npm_execpath;
  if (npmExec !== undefined && /\.[cm]?js$/i.test(npmExec)) {
    return spawn(process.execPath, [npmExec, ...step.args]);
  }
  if (process.platform === "win32") {
    const pathDirs = (process.env.PATH ?? "").split(";").filter(Boolean);
    for (const dir of pathDirs) {
      const exe = join(dir, "pnpm.exe");
      if (existsSync(exe)) return spawn(exe, step.args);
      const cjs = join(dir, "node_modules", "pnpm", "bin", "pnpm.cjs");
      if (existsSync(cjs)) return spawn(process.execPath, [cjs, ...step.args]);
    }
    throw new Error(
      "Cannot locate pnpm executable or bin/pnpm.cjs without a shell. Invoke 'pek test' via pnpm.",
    );
  }
  return spawn(step.command, step.args);
}

/** Register the `test` subcommand on a `penguin-kit` (`pek`) Commander program. */
export function registerTestCommand(
  program: Command,
  io: PenguinKitIo,
  opts: TestCommandOptions = {},
): void {
  const runStep = opts.runStep ?? defaultRunStep;
  program
    .command("test")
    .description(
      "Run host tests (packages/server, packages/web) or all tests related to library/<name>",
    )
    .allowUnknownOption(true)
    .allowExcessArguments(true)
    .argument("[args...]", "Optional library/<name> paths and Vitest flags")
    .action((args: string[]) => {
      const steps = planTestRun(args, opts.cwd ?? process.cwd());
      if (steps.length === 0) {
        io.stdout("pek test: no matching tests found.\n");
        return;
      }
      for (const step of steps) {
        const status = runStep(step);
        if (status !== 0) {
          throw Object.assign(
            new Error(`pek test step '${step.label}' exited with code ${status}`),
            {
              exitCode: status,
            },
          );
        }
      }
    });
}

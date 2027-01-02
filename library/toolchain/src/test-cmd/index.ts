/**
 * `pek test`: unified host test entrypoint for `packages/server` and `packages/web`.
 *
 * - Library packages do not define standalone `pek test` hosts; invoking `pek test` with no
 *   targets inside `library/*` fails with usage error (exit code 2).
 * - Invoking `pek test [vitestFlags...]` inside a host package (`packages/server` or
 *   `packages/web`) prepares its interface tables (unless `--no-gen` or `--shard` is passed
 *   with generated tables already present) and launches Vitest directly via Node.
 * - Invoking `pek test library/<name> [library/<name>...] [vitestFlags...]` runs that
 *   library's own Node test slice (`library/<name>/test/**`) and Web test slice
 *   (`library/<name>/src/web/test/**` under `packages/web`), with zero regex source scanning
 *   and zero `pnpm` subprocess indirection.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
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

function resolveVitestEntry(root: string): string {
  try {
    const req = createRequire(join(root, "package.json"));
    return req.resolve("vitest/vitest.mjs");
  } catch {
    return join(root, "node_modules", "vitest", "vitest.mjs");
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
  if (!existsSync(join(root, "library", domain, "package.json"))) {
    throw new UsageError(`Library target '${rel}' does not exist or has no package.json`);
  }
  return domain;
}

const SERVER_GEN_IFACES_ARGS = [
  "../../scripts/gen-ifaces.mjs",
  "--project",
  "tsconfig.ifaces.json",
  "--project",
  "../../tsconfig.ifaces.json",
  "--sources",
  "src",
  "--sources",
  "test",
  "--sources",
  "../../library",
  "--exclude",
  "../../library/*/src/web/**",
  "--exclude",
  "../../library/*/src/plugin.ts",
  "--exclude",
  "../../plugins/*/src/web/**",
  "--out",
  "src/ifaces.json",
] as const;

/**
 * Pure planner returning the exact ordered Node command steps for a `pek test` invocation.
 * Throws {@link UsageError} when called bare inside a `library/*` package or given invalid targets.
 */
export function planTestRun(
  rawArgs: readonly string[],
  cwdInput = process.cwd(),
): PlannedTestStep[] {
  const cwd = resolve(cwdInput);
  const root = findWorkspaceRoot(cwd);
  const relCwd = relative(root, cwd).replace(/\\/g, "/");
  const vitestEntry = resolveVitestEntry(root);
  const { targets, vitestFlags, noGen } = splitTestArgs(rawArgs);
  const skipGen = noGen || hasFlag(vitestFlags, "--shard");
  const steps: PlannedTestStep[] = [];

  const addServerGen = (): void => {
    const serverDir = join(root, "packages/server");
    if (!skipGen || !existsSync(join(serverDir, "src/ifaces.json"))) {
      steps.push({
        label: "server:gen:ifaces",
        cwd: serverDir,
        command: process.execPath,
        args: [...SERVER_GEN_IFACES_ARGS],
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
        command: process.execPath,
        args: ["scripts/gen-web-table.mjs", "--tests"],
      });
    }
  };

  const vitestStep = (
    label: string,
    stepCwd: string,
    extraArgs: readonly string[] = [],
  ): PlannedTestStep => ({
    label,
    cwd: stepCwd,
    command: process.execPath,
    args: [vitestEntry, "run", "--passWithNoTests", ...vitestFlags, ...extraArgs],
  });

  // Case 1: no library targets -> run host suite for cwd.
  if (targets.length === 0) {
    if (relCwd.startsWith("library/")) {
      throw new UsageError(
        "Library packages do not have a standalone 'pek test' host. Run 'pek test library/<name>' from the repo root or a host package (packages/server or packages/web).",
      );
    }
    if (relCwd === "packages/server") {
      addServerGen();
      steps.push(vitestStep("server:vitest", cwd));
      return steps;
    }
    if (relCwd === "packages/web") {
      addWebGen();
      steps.push(vitestStep("web:vitest", cwd));
      return steps;
    }
    throw new UsageError(
      "Specify a library path ('pek test library/<name>') or run 'pek test' from packages/server or packages/web.",
    );
  }

  // Case 2: explicit host targets (packages/server or packages/web)
  const hostTargets = targets.filter((t) => /^(?:\.\.?\/)*packages\/(?:server|web)\/?$/.test(t));
  const libTargets = targets.filter((t) => !hostTargets.includes(t));
  const resolveTargetPath = (target: string): string =>
    /^\.\.?\//.test(target) ? resolve(cwd, target) : resolve(root, target);

  for (const t of hostTargets) {
    const abs = resolveTargetPath(t);
    const rel = relative(root, abs).replace(/\\/g, "/");
    if (rel === "packages/server") {
      addServerGen();
      steps.push(vitestStep("server:vitest", abs));
    } else if (rel === "packages/web") {
      addWebGen();
      steps.push(vitestStep("web:vitest", abs));
    }
  }

  if (libTargets.length === 0) return steps;

  const domains = [
    ...new Set(libTargets.map((t) => resolveLibraryName(resolveTargetPath(t), root))),
  ];
  const webDir = join(root, "packages/web");

  for (const domain of domains) {
    const libDir = join(root, "library", domain);
    const nodeFiles = walkTestFiles(join(libDir, "test"));
    if (nodeFiles.length > 0) {
      steps.push(
        vitestStep(
          `library/${domain}:vitest`,
          libDir,
          nodeFiles.map((f) => relative(libDir, f).replace(/\\/g, "/")),
        ),
      );
    }
  }

  const webFiles = new Set<string>();
  for (const domain of domains) {
    for (const file of walkTestFiles(join(root, "library", domain, "src/web/test"))) {
      webFiles.add(relative(webDir, file).replace(/\\/g, "/"));
    }
  }
  if (webFiles.size > 0) {
    addWebGen();
    steps.push(vitestStep("web:library", webDir, [...webFiles].sort()));
  }

  return steps;
}

function defaultRunStep(step: PlannedTestStep): number {
  const res = spawnSync(step.command, [...step.args], {
    cwd: step.cwd,
    stdio: "inherit",
  });
  if (res.error) {
    throw new Error(`Failed to run '${step.command}': ${res.error.message}`);
  }
  return res.status ?? 1;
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
      "Run host tests (packages/server, packages/web) or library/<name> Node and Web test slices",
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

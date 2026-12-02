/**
 * Finding and spawning the `codex` executable.
 *
 * `spawn("codex", …, { shell: false })` fails with ENOENT wherever the CLI is an npm shim
 * (`codex` shell script plus `codex.cmd` on Windows) rather than a native `codex.exe`. This
 * module resolves the real entry point once — explicit configuration, then `CODEX_BIN`, then the
 * PATH — and returns a spawn plan that works on every layout:
 *
 * - a native executable is spawned directly;
 * - an npm `.cmd`/`.bat` shim runs its sibling `codex.js` through the current Node binary when
 *   that script exists (no batch quoting to get wrong), and otherwise through `cmd.exe /d /c`,
 *   with Node quoting a path that contains spaces.
 */
import {
  spawn,
  spawnSync,
  type ChildProcess,
  type ChildProcessWithoutNullStreams,
  type SpawnOptions,
} from "node:child_process";
import { statSync } from "node:fs";
import path, { type PlatformPath } from "node:path";

export interface CodexExecutablePlan {
  /** The program to spawn: the executable itself, `node`, or `cmd.exe`. */
  command: string;
  /** Arguments prepended to every invocation. */
  argsPrefix: string[];
  /** True when the plan is a batch shim run through `cmd.exe`. */
  batch: boolean;
  /** The `codex.js` entry point used instead of a batch shim, when one was found. */
  source?: string;
}

export interface FindCodexExecutableOptions {
  /** Injected for tests: replaces the `where codex` / `which codex` probe. */
  lookup?: (env: NodeJS.ProcessEnv) => readonly string[];
}

export interface ResolveCodexCommandOptions {
  env?: NodeJS.ProcessEnv;
  exists?: (file: string) => boolean;
  platform?: NodeJS.Platform;
  /** The Node binary used to run a sibling `codex.js`. Defaults to `process.execPath`. */
  nodeExecutable?: string;
}

function defaultExists(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function defaultLookup(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, name: string): string[] {
  const probe = spawnSync(platform === "win32" ? "where" : "which", [name], {
    env,
    encoding: "utf8",
    windowsHide: true,
  });
  if (probe.status !== 0 || typeof probe.stdout !== "string") return [];
  return probe.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/**
 * An explicit path, else `CODEX_BIN`, else the first PATH hit. A configured value without a path
 * separator is a PATH request (so `codexCommand: "codex"` still finds the npm shim). Throws when
 * nothing is found; the message names `codexCommand` and `CODEX_BIN` because those are the two
 * ways to fix it.
 */
export function findCodexExecutable(
  explicit: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  lookup?: (env: NodeJS.ProcessEnv) => readonly string[],
): string {
  const probe = lookup ?? ((e: NodeJS.ProcessEnv) => defaultLookup(process.platform, e, "codex"));
  const configured = explicit ?? env.CODEX_BIN;
  if (configured !== undefined && configured.trim() !== "" && /[/\\]/.test(configured)) {
    return configured;
  }
  const found = probe(env)[0];
  if (found !== undefined) return found;
  throw new Error(
    "Could not find the codex executable. Set codexCommand (adapter option) or the CODEX_BIN environment variable to the codex binary.",
  );
}

/**
 * npm's `@openai/codex` package ships `@openai/codex/bin/codex.js` beside its shims. From a shim
 * at `<prefix>/node_modules/.bin/codex.cmd` the script is at `<prefix>/node_modules/@openai/...`;
 * from one beside `<prefix>/node_modules` it is `<prefix>/node_modules/@openai/...` too.
 */
function npmCodexSource(
  shimPath: string,
  exists: (file: string) => boolean,
  p: PlatformPath,
): string | undefined {
  const script = p.join("@openai", "codex", "bin", "codex.js");
  const shimDir = p.dirname(shimPath);
  const candidates =
    p.basename(shimDir).toLowerCase() === ".bin"
      ? [p.join(shimDir, "..", script), p.join(shimDir, "..", "..", script)]
      : [p.join(shimDir, "node_modules", script)];
  return candidates.map(p.normalize).find((candidate) => exists(candidate));
}

/**
 * `where codex` on Windows returns the extensionless npm shell wrapper (`npm\codex`), which
 * Windows cannot execute. The real launcher is a sibling `codex.cmd` (or a native `.exe`), so an
 * extensionless path is rewritten to that sibling; an extensionless file with no sibling is
 * kept as a native binary.
 */
function windowsLauncher(
  candidate: string,
  exists: (file: string) => boolean,
  p: PlatformPath,
): string | undefined {
  const extension = p.extname(candidate).toLowerCase();
  if (extension === ".exe" || extension === ".cmd" || extension === ".bat") return candidate;
  if (extension !== "") return undefined;
  for (const suffix of [".cmd", ".bat", ".exe"]) {
    const sibling = `${candidate}${suffix}`;
    if (exists(sibling)) return sibling;
  }
  return exists(candidate) ? candidate : undefined;
}

/**
 * The spawn plan for a resolved path. `platform` and `exists` are options so the decision can be
 * tested off Windows and without touching the disk.
 */
export function resolveCodexCommand(
  executable: string,
  options: ResolveCodexCommandOptions = {},
): CodexExecutablePlan {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const exists = options.exists ?? defaultExists;
  // The path module follows the target platform, not the host: a Windows executable string must
  // be parsed with Windows rules even when the decision is made (and tested) on POSIX.
  const p = platform === "win32" ? path.win32 : path.posix;
  const candidate = platform === "win32" ? windowsLauncher(executable, exists, p) : executable;
  if (candidate === undefined) {
    // `where codex` found only the extensionless POSIX wrapper, with no Windows launcher beside
    // it: a name is still executable if it resolves on the PATH now, so keep it only then.
    if (p.extname(executable) === "" && !p.isAbsolute(executable)) {
      return { command: executable, argsPrefix: [], batch: false };
    }
    throw new Error(
      `The codex executable ${executable} has no runnable Windows launcher (.exe or .cmd).`,
    );
  }
  if (!exists(candidate)) {
    throw new Error(`The codex executable ${candidate} does not exist.`);
  }
  const extension = p.extname(candidate).toLowerCase();
  const batch = platform === "win32" && (extension === ".cmd" || extension === ".bat");
  if (!batch) return { command: candidate, argsPrefix: [], batch: false };
  const source = npmCodexSource(candidate, exists, p);
  if (source !== undefined) {
    return {
      command: options.nodeExecutable ?? process.execPath,
      argsPrefix: [source],
      batch: false,
      source,
    };
  }
  const comspec = env.ComSpec ?? "cmd.exe";
  return { command: comspec, argsPrefix: ["/d", "/c", candidate], batch: true };
}

/** Spawns the plan with three pipes: the app-server client needs all three streams. */
export function spawnCodex(
  plan: CodexExecutablePlan,
  options: SpawnOptions & { stdio: ["pipe", "pipe", "pipe"] },
  args: readonly string[],
): ChildProcessWithoutNullStreams;
export function spawnCodex(
  plan: CodexExecutablePlan,
  options: SpawnOptions,
  args: readonly string[],
): ChildProcess;
export function spawnCodex(
  plan: CodexExecutablePlan,
  options: SpawnOptions,
  args: readonly string[],
): ChildProcess {
  return spawn(plan.command, [...plan.argsPrefix, ...args], options);
}

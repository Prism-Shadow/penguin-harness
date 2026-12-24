import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface GitProgram {
  program: string;
}

export interface FoundGit {
  git: GitProgram;
  version: string;
}

/** What the probe reads of its host, so that a test can stand another one in. */
export interface GitHost {
  platform: NodeJS.Platform;
  path: string;
  run(program: string, args: string[]): Promise<{ stdout: string }>;
}

const PROBE_TIMEOUT_MS = 5_000;

/** On macOS `git` here is a stand-in: without the command line tools, running it opens Apple's installer. */
const APPLE_STAND_IN = "/usr/bin/git";
const XCODE_SELECT = "/usr/bin/xcode-select";

let remembered: Promise<FoundGit | null> | undefined;
let lastProbeError: string | null = null;

const thisHost = (): GitHost => ({
  platform: process.platform,
  path: process.env.PATH ?? "",
  run: (program, args) =>
    execFileAsync(program, args, {
      encoding: "utf8",
      timeout: PROBE_TIMEOUT_MS,
      windowsHide: true,
    }),
});

/** The first `git` on the path, as a shell would pick it. */
async function firstGitOn(hostPath: string): Promise<string | null> {
  for (const dir of hostPath.split(path.delimiter)) {
    if (dir === "") continue;
    const file = path.join(dir, "git");
    const found = await access(file, constants.X_OK).then(
      () => true,
      () => false,
    );
    if (found) return file;
  }
  return null;
}

/** Asks nobody to install anything: the engine starts by itself, with no one waiting for it. */
async function refuseAppleStandIn(host: GitHost): Promise<void> {
  if (host.platform !== "darwin" || (await firstGitOn(host.path)) !== APPLE_STAND_IN) return;
  try {
    await host.run(XCODE_SELECT, ["-p"]);
  } catch {
    throw new Error("this Mac has no Git: Apple's command line tools are not installed");
  }
}

export async function runVersion(host: GitHost = thisHost(), program = "git"): Promise<FoundGit> {
  await refuseAppleStandIn(host);
  const { stdout } = await host.run(program, ["version"]);
  const match = /^git version ((\d+)\.(\d+)\S*)/.exec(stdout);
  if (!match) throw new Error(`unexpected git version output: ${stdout.trim()}`);
  const version = match[1]!;
  const major = Number(match[2]);
  const minor = Number(match[3]);
  if (major < 2 || (major === 2 && minor < 32)) {
    throw new Error(`git ${version} is older than required 2.32`);
  }
  lastProbeError = null;
  return { git: { program }, version };
}

export function lastGitProbeError(): string | null {
  return lastProbeError;
}

export function probeGit(): Promise<FoundGit | null> {
  if (remembered === undefined) {
    const p = runVersion().catch((err) => {
      lastProbeError = err instanceof Error ? err.message : String(err);
      if (remembered === p) remembered = undefined;
      return null;
    });
    remembered = p;
  }
  return remembered;
}

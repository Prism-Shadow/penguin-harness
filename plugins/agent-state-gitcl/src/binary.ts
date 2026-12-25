import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface GitProgram {
  program: string;
}

export interface FoundGit {
  git: GitProgram;
  version: string;
}

const PROBE_TIMEOUT_MS = 5_000;

let remembered: Promise<FoundGit | null> | undefined;
let lastProbeError: string | null = null;

async function runVersion(program = "git"): Promise<FoundGit> {
  const { stdout } = await execFileAsync(program, ["version"], {
    encoding: "utf8",
    timeout: PROBE_TIMEOUT_MS,
    windowsHide: true,
  });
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

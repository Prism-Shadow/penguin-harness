import { spawn } from "node:child_process";

export interface GitProgram {
  program: string;
}

export interface FoundGit {
  git: GitProgram;
  version: string;
}

let remembered: Promise<FoundGit | null> | undefined;

function runVersion(program = "git"): Promise<FoundGit> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };
    const child = spawn(program, ["version"], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    child.on("error", (err) => done(() => reject(err)));
    if (!child.stdout) {
      done(() => reject(new Error("failed to open stdout pipe")));
      return;
    }
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
    child.on("close", (code, signal) => {
      const match = /^git version ((\d+)\.(\d+)\S*)/.exec(out);
      const version = match?.[1];
      const major = Number(match?.[2]);
      const minor = Number(match?.[3]);
      if (code === 0 && version !== undefined && (major > 2 || (major === 2 && minor >= 32))) {
        done(() => resolve({ git: { program }, version }));
      } else {
        done(() =>
          reject(
            new Error(
              version !== undefined
                ? `git ${version} is older than required 2.32`
                : signal !== null
                  ? `killed by ${signal}`
                  : `exit ${code}`,
            ),
          ),
        );
      }
    });
  });
}

export function probeGit(): Promise<FoundGit | null> {
  if (remembered === undefined) {
    const p = runVersion().catch(() => {
      if (remembered === p) remembered = undefined;
      return null;
    });
    remembered = p;
  }
  return remembered;
}

import fs from "node:fs";
import path from "node:path";

/** Output streams injected into `penguin-kit` commands (defaults to process stdout/stderr). */
export interface PenguinKitIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/** Thrown by a command for CLI usage errors (maps to POSIX exit code 2). */
export class UsageError extends Error {}

/** Commander option parser rejecting empty values or flag-like tokens (e.g. `--out --check`). */
export function nonEmptyOptionValue(flag: string): (value: string) => string {
  return (value: string): string => {
    if (!value || value.startsWith("-")) {
      throw new UsageError(`missing value for ${flag}`);
    }
    return value;
  };
}

/** Commander repeatable-option collector using `nonEmptyOptionValue`. */
export function collectOptionValue(flag: string): (value: string, prev: string[]) => string[] {
  const parse = nonEmptyOptionValue(flag);
  return (value: string, prev: string[]): string[] => [...prev, parse(value)];
}

export function findPackageRoot(startDir: string): string {
  for (let dir = startDir; ;) {
    if (fs.existsSync(path.join(dir, "package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return startDir;
    dir = parent;
  }
}

import fs from "node:fs";
import path from "node:path";
import { BUILD_DIR } from "@prismshadow/penguin-library-toolchain/workbench-source";

/** What the last load came to, beside the emitted code: see {@link writeLoadStatus}. */
export const STATUS_FILE = "status.json";

/**
 * Writes `.build/status.json` after every load, good or bad. The Agent that wrote the
 * workbench has its files and nothing else — no session with the HTTP API — so this is how
 * it learns whether the edit it just made loaded, and what the compiler said if it did not:
 * edit, wait a moment, read this file.
 */
export function writeLoadStatus(
  dir: string,
  status: {
    revision: string;
    checkedAt: string;
    error: string | null;
    tabs: string[];
    hints: string[];
  },
): void {
  try {
    fs.mkdirSync(path.join(dir, BUILD_DIR), { recursive: true });
    const file = path.join(dir, BUILD_DIR, STATUS_FILE);
    fs.writeFileSync(
      `${file}.tmp`,
      `${JSON.stringify({ ok: status.error === null, ...status }, null, 1)}\n`,
    );
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    // The folder may have just been removed; the status of a workbench that is gone is moot.
  }
}

/** What `.build/status.json` records of the last load of a folder. */
export interface LoadStatus {
  /** The revision that load read; null when the file does not say. */
  revision: string | null;
  failed: boolean;
  /** The load error, when the file records one. */
  error: string | null;
}

/** The last load's status as {@link writeLoadStatus} left it; null when there is none to read. */
export async function readLoadStatus(dir: string): Promise<LoadStatus | null> {
  const file = path.join(dir, BUILD_DIR, STATUS_FILE);
  let status: unknown;
  try {
    status = JSON.parse(await fs.promises.readFile(file, "utf8"));
  } catch {
    // Never loaded here, or the file was cut short: it says nothing.
    return null;
  }
  // Whatever else the file holds, a field it lacks reads as unsaid.
  const { revision, ok, error } = (status ?? {}) as Record<string, unknown>;
  return {
    revision: typeof revision === "string" ? revision : null,
    failed: ok === false,
    error: typeof error === "string" ? error : null,
  };
}

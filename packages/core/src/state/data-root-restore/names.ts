/**
 * Which of a backup's names the target disk can hold. A data root made on Linux may hold a file
 * named `a:b`, `CON` or `notes?` that Windows refuses, or two names that differ only in letter
 * case, which macOS and Windows take for one. Such a file is not written at its place: it is kept
 * under `restored-conflicts/` and listed in the restore report, and everything else restores.
 *
 * A name that could step outside the folder (`..`, an absolute path) or that holds a control
 * character is refused outright, as the Agent zip import refuses one: the backup writer never
 * writes such a name, so its presence means the file was not made by it.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { BackupFormatError } from "../backup/format.js";

const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f]/;
const WINDOWS_FORBIDDEN = /[<>:"|?*\\]/;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** The segments of an entry name below its prefix, refusing one that could leave the folder. */
export function entrySegments(rest: string): string[] {
  if (CONTROL_CHARACTER.test(rest)) {
    throw new BackupFormatError(`An entry name holds a control character: ${JSON.stringify(rest)}`);
  }
  const segments = rest.split("/");
  if (rest.startsWith("/") || segments.some((s) => s === "" || s === "." || s === "..")) {
    throw new BackupFormatError(`An entry name leaves its folder: ${JSON.stringify(rest)}`);
  }
  return segments;
}

/** Whether Windows can hold a file or folder named `segment`. */
function windowsAccepts(segment: string): boolean {
  return (
    !WINDOWS_FORBIDDEN.test(segment) && !WINDOWS_RESERVED.test(segment) && !/[. ]$/.test(segment)
  );
}

/** Whether `dir` (which exists) is on a disk that ignores letter case. */
export async function ignoresCase(dir: string): Promise<boolean> {
  const probe = path.join(dir, `.case-probe-${process.pid}-A`);
  await fs.writeFile(probe, "");
  try {
    await fs.access(path.join(dir, `.case-probe-${process.pid}-a`));
    return true;
  } catch {
    return false;
  } finally {
    await fs.rm(probe, { force: true });
  }
}

/**
 * Tracks the names placed so far and answers whether the next one fits the target disk: its
 * segments are names the system accepts, and none of its folders or itself takes the place of an
 * earlier name that differs only in letter case.
 */
export class NamePlacer {
  private readonly claimed = new Map<string, string>();

  constructor(
    private readonly platform: NodeJS.Platform,
    private readonly caseless: boolean,
  ) {}

  /** Whether `segments` can be written as they are; claims them when they can. */
  place(segments: readonly string[]): boolean {
    if (this.platform === "win32" && !segments.every(windowsAccepts)) return false;
    if (!this.caseless) return true;
    const pending: Array<[string, string]> = [];
    for (let i = 1; i <= segments.length; i++) {
      const p = segments.slice(0, i).join("/");
      const key = p.normalize("NFC").toLowerCase();
      const prior = this.claimed.get(key);
      if (prior !== undefined && prior !== p) return false;
      if (prior === undefined) pending.push([key, p]);
    }
    for (const [key, p] of pending) this.claimed.set(key, p);
    return true;
  }
}

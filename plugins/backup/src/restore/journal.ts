/**
 * Where a restore works and what it has done: the staging folder `<root>.restoring/` beside the
 * data root (the same filesystem, so the last step is two renames), its journal
 * `<root>.restoring/restore.json`, and a lock `<root>.restoring.lock` naming the process at work.
 *
 * A step is recorded as done after its last change to disk. A restore of the same backup that
 * finds the journal goes on after the last finished step — a wrong passphrase, a closed window or
 * a full disk costs the steps not yet done, not the unpacking again. A journal for another backup
 * is the remains of an abandoned restore: the staging folder is cleared and the restore begins
 * afresh. Nothing here touches the data root itself until the replacing step.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { RestoreError } from "./error.js";

export type RestoreStepId = "unpack" | "secrets" | "paths" | "external" | "report" | "replace";

export interface RestoreJournal {
  /** Identifies the backup being restored: its creation time, source install and size. */
  archive: string;
  done: RestoreStepId[];
  /** Set by the replacing step before its first rename: where the old data root goes. */
  aside?: string | null;
}

export function stagingDir(root: string): string {
  return `${path.resolve(root)}.restoring`;
}

function journalFile(root: string): string {
  return path.join(stagingDir(root), "restore.json");
}

export async function readRestoreJournal(root: string): Promise<RestoreJournal | null> {
  try {
    const doc = JSON.parse(await fs.readFile(journalFile(root), "utf8")) as RestoreJournal;
    if (typeof doc.archive !== "string" || !Array.isArray(doc.done)) return null;
    return doc;
  } catch {
    return null;
  }
}

export async function writeRestoreJournal(root: string, journal: RestoreJournal): Promise<void> {
  const file = journalFile(root);
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(journal, null, 2)}\n`);
  await fs.rename(tmp, file);
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Runs `fn` holding the restore lock of `root`; another live process holding it refuses. */
export async function withRestoreLock<T>(root: string, fn: () => Promise<T>): Promise<T> {
  const file = `${stagingDir(root)}.lock`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  for (;;) {
    try {
      await fs.writeFile(file, `${process.pid}\n`, { flag: "wx", mode: 0o600 });
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
    const holder = Number.parseInt(await fs.readFile(file, "utf8").catch(() => ""), 10);
    if (!Number.isInteger(holder) || holder === process.pid || !pidAlive(holder)) {
      await fs.rm(file, { force: true });
      continue;
    }
    throw new RestoreError(
      "restore_busy",
      `Another process (pid ${holder}) is restoring this data root. Nothing was changed; ` +
        `wait for it to finish.`,
    );
  }
  try {
    return await fn();
  } finally {
    await fs.rm(file, { force: true });
  }
}

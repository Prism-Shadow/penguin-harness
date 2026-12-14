/**
 * Steps 1 and 2, and what the person confirms before anything is written: whether a server holds
 * the data root, whether this build can read the backup (its format, its database's migrations),
 * what the data root holds now and where it would go, and where each Workspace outside the data
 * root would be found — suggested by home folder (`C:\Users\alice\code\app` →
 * `/Users/bob/code/app`), changed or left out by the person.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { BACKUP_FORMAT, type BackupManifest } from "../backup/format.js";
import { serverHoldingRoot } from "../layout-migration/server-lock.js";
import { listProjectDirs } from "../project-dirs.js";
import { flavorOf, movedPathAcross, type PathFlavor } from "../root-paths/path-flavor.js";
import { RestoreError } from "./error.js";

/** What the data root holds now: nothing, only what a first start creates, or conversations. */
export type ExistingRoot = "none" | "fresh" | "in_use";

/** One Workspace outside the data root the backup's data names. */
export interface RestoreWorkspace {
  /** Its path on the source computer. */
  from: string;
  /** The place suggested on this computer; null when none can be guessed. */
  suggested: string | null;
  /** The backup carries its files (`external/<n>/`). */
  packed: boolean;
}

export interface RestorePlan {
  manifest: BackupManifest;
  existing: ExistingRoot;
  /** Where the current data root is moved, when it holds anything. */
  aside: string | null;
  workspaces: RestoreWorkspace[];
  /** The backup was made by another version of the app (it is restored all the same). */
  versionDiffers: boolean;
  source: PathFlavor;
  target: PathFlavor;
}

/** Refuses a backup this build cannot read: a newer format, or a database a newer build migrated. */
export function checkVersion(
  manifest: BackupManifest,
  knownMigrations: readonly string[],
  appVersion: string,
): void {
  const newer = (what: string) =>
    `This backup was made by PenguinHarness ${manifest.app.version}, whose ${what} this ` +
    `version (${appVersion}) cannot read. Update this computer to ${manifest.app.version} or ` +
    `later, then restore again. Nothing was changed.`;
  if (manifest.format > BACKUP_FORMAT) {
    throw new RestoreError("format_too_new", newer("backup format"));
  }
  const known = new Set(knownMigrations);
  if (manifest.app.webDbMigrations.some((name) => !known.has(name))) {
    throw new RestoreError("database_too_new", newer("database"));
  }
}

/**
 * A live server holding `root` refuses the restore. `stopping` is the process of a server its
 * caller stops before restoring (the desktop app's own): a preview shown while it still runs
 * passes over it.
 */
export async function checkNoServer(root: string, stopping?: number): Promise<void> {
  const pid = await serverHoldingRoot(root);
  if (pid !== null && pid !== stopping) {
    throw new RestoreError(
      "server_holds_root",
      `A PenguinHarness server is running on ${root} (pid ${pid}). Quit PenguinHarness or stop ` +
        `the server first, then restore again. Nothing was changed.`,
    );
  }
}

async function hasEntries(dir: string): Promise<boolean> {
  try {
    return (await fs.readdir(dir)).length > 0;
  } catch {
    return false;
  }
}

/** Whether any Agent of the data root at `root` holds a Trace: a conversation happened there. */
async function hasConversations(root: string): Promise<boolean> {
  for (const { dir } of await listProjectDirs(root)) {
    let agents: string[];
    try {
      agents = await fs.readdir(path.join(dir, "agents"));
    } catch {
      continue;
    }
    for (const agent of agents) {
      if (await hasEntries(path.join(dir, "agents", agent, "traces"))) return true;
    }
  }
  return false;
}

export async function existingRoot(root: string): Promise<ExistingRoot> {
  if (!(await hasEntries(root))) return "none";
  return (await hasConversations(root)) ? "in_use" : "fresh";
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `<root>.before-restore-<yyyymmdd-hhmmss>`, beside the data root. */
export function asidePath(root: string, at: Date): string {
  const stamp =
    `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-` +
    `${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
  return `${path.resolve(root)}.before-restore-${stamp}`;
}

/** The suggested place of `from` on this computer: the same place under this home folder. */
export function suggestPlace(
  from: string,
  sourceHome: string,
  source: PathFlavor,
  target: PathFlavor,
  home: string = os.homedir(),
): string | null {
  const moved = movedPathAcross(from, [{ from: sourceHome, to: home }], source, target);
  if (moved !== null) return moved;
  return source === target ? from : null;
}

export async function planRestore(opts: {
  root: string;
  manifest: BackupManifest;
  appVersion: string;
  now?: Date;
  home?: string;
}): Promise<RestorePlan> {
  const { root, manifest } = opts;
  const source = flavorOf(manifest.source.os);
  const target = flavorOf(process.platform);
  const existing = await existingRoot(root);
  const packed = new Set(manifest.contents.external.map((e) => e.path));
  const all = [...new Set([...manifest.contents.workspaces, ...packed])];
  return {
    manifest,
    existing,
    aside: existing === "none" ? null : asidePath(root, opts.now ?? new Date()),
    workspaces: all.map((from) => ({
      from,
      suggested: suggestPlace(from, manifest.source.home, source, target, opts.home),
      packed: packed.has(from),
    })),
    versionDiffers: manifest.app.version !== opts.appVersion,
    source,
    target,
  };
}

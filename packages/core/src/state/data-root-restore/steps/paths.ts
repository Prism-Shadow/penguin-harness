/**
 * Step 5 (with 6 and 7, which happen in the same database pass): giving every recorded path its
 * new place, in the staged data root.
 *
 * The moves are the old data root to the new one, then each Workspace outside it that the user
 * mapped (or that the backup carried and the restore placed). They are applied, in the source
 * system's spelling and written in the target's (root-paths/path-flavor.ts), to:
 *
 * - web.db, through the host's store: the same table of columns the layout migration rewrites.
 *   The store also puts back the database's secrets, clears every sign-in session and browser
 *   extension pairing (they belong to the old computer), and marks schedules and messaging bots
 *   as waiting to be enabled.
 * - the files that record paths (root-paths/path-files.ts): Project defaults, organizations,
 *   schedules;
 * - Workspace Memory, which is keyed by a Workspace's real path (rekey-memory);
 * - the links of the data root (`links.json`), rebuilt the way the target system makes them;
 * - `restored-from.json`, through which a path a Trace recorded is found at its new place.
 *
 * Traces are not rewritten.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { BackupLink } from "../../backup/format.js";
import type { DbSecretRecord } from "../../backup/secrets.js";
import { rekeyWorkspaceMemory } from "../../layout-migration/rekey-memory.js";
import { listProjectDirs } from "../../project-dirs.js";
import { projectPathFiles } from "../../root-paths/path-files.js";
import {
  movedPathAcross,
  pathOf,
  rewriteFilePathsAcross,
  type FlavoredMove,
  type PathFlavor,
} from "../../root-paths/path-flavor.js";
import { entrySegments } from "../names.js";
import { appendRestoredFrom } from "../restored-from.js";

/** What the restore asks of the host's database (the server implements it over web.db). */
export interface RestoreStore {
  /** The web.db migrations this build declares, by name. */
  knownMigrations(): readonly string[];
  /**
   * Finishes the staged database at `dbPath` in one pass: every stored path through `mapPath`,
   * the secrets put back, sign-in sessions and extension pairings cleared, schedules and bots
   * marked as waiting. Answers the machines whose SSH setup stays on the old computer.
   */
  finishDatabase(dbPath: string, work: RestoreDatabaseWork): Promise<RestoreDatabaseResult>;
}

export interface RestoreDatabaseWork {
  mapPath(recorded: string): string | null;
  secrets: readonly DbSecretRecord[];
  /** When the restore ran (ISO): the waiting mark records it. */
  restoredAt: string;
}

export interface RestoreDatabaseResult {
  /** The connected machines (their names), which reach their hosts over SSH from this computer. */
  machines: string[];
}

/** A link of the backup that could not be made again. */
export interface UnrestoredLink {
  at: string;
  target: string;
}

export interface PathsInput {
  staging: string;
  root: string;
  source: PathFlavor;
  target: PathFlavor;
  /** The old data root to the new one first, then the Workspaces. */
  moves: FlavoredMove[];
  links: readonly BackupLink[];
  dbSecrets: readonly DbSecretRecord[];
  store: RestoreStore;
  restoredAt: string;
  sourceRoot: string;
  log: (line: string) => void;
}

export interface PathsResult {
  machines: string[];
  unrestoredLinks: UnrestoredLink[];
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.lstat(p);
    return true;
  } catch {
    return false;
  }
}

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** Makes the backup's links again inside the staged root, pointing where their targets are now. */
async function rebuildLinks(input: PathsInput): Promise<UnrestoredLink[]> {
  const { staging, root, source, target, moves } = input;
  const src = pathOf(source);
  const lost: UnrestoredLink[] = [];
  for (const link of input.links) {
    const segments = entrySegments(link.at);
    const at = path.join(staging, ...segments);
    if (await exists(at)) continue;
    const dirAtSource = src.join(input.sourceRoot, ...segments.slice(0, -1));
    const absolute = src.isAbsolute(link.target) ? link.target : src.join(dirAtSource, link.target);
    const now =
      movedPathAcross(absolute, moves, source, target) ?? (source === target ? absolute : null);
    if (now === null) {
      lost.push({ at: link.at, target: link.target });
      continue;
    }
    await fs.mkdir(path.dirname(at), { recursive: true });
    const inside = isInside(root, now);
    try {
      if (process.platform === "win32") {
        if (link.kind === "dir") {
          await fs.symlink(now, at, "junction");
        } else if (inside) {
          // A file link on Windows needs Developer Mode or an administrator: a copy stands in.
          await fs.copyFile(path.join(staging, path.relative(root, now)), at);
        } else {
          lost.push({ at: link.at, target: link.target });
        }
      } else {
        const finalAt = path.join(root, ...segments);
        const to = inside ? path.relative(path.dirname(finalAt), now) : now;
        await fs.symlink(to, at, link.kind === "dir" ? "dir" : "file");
      }
    } catch {
      lost.push({ at: link.at, target: link.target });
    }
  }
  return lost;
}

export async function rewriteRestoredPaths(input: PathsInput): Promise<PathsResult> {
  const { staging, source, target, store } = input;
  const moves = input.moves.filter((m) => source !== target || m.from !== m.to);
  const mapPath = (recorded: string) =>
    moves.length === 0 ? null : movedPathAcross(recorded, moves, source, target);

  let machines: string[] = [];
  const db = path.join(staging, "web.db");
  if (await exists(db)) {
    ({ machines } = await store.finishDatabase(db, {
      mapPath,
      secrets: input.dbSecrets,
      restoredAt: input.restoredAt,
    }));
  }
  if (moves.length > 0) {
    for (const { dir } of await listProjectDirs(staging)) {
      for (const file of await projectPathFiles(dir)) {
        await rewriteFilePathsAcross(file, moves, source, target);
      }
    }
    await rekeyWorkspaceMemory(staging, moves, input.log, undefined, mapPath);
    await appendRestoredFrom(staging, {
      at: input.restoredAt,
      from: source,
      to: target,
      root: input.moves[0] ?? { from: input.sourceRoot, to: input.root },
      moves,
    });
  }
  const unrestoredLinks = await rebuildLinks(input);
  return { machines, unrestoredLinks };
}

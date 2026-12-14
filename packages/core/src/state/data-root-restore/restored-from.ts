/**
 * Where a restored data root came from (`<root>/restored-from.json`), and the one function that
 * takes a path a Trace recorded there to where it is now.
 *
 * A restore rewrites every path the data root's files and web.db record, but never a Trace:
 * Traces are immutable. A Trace written before the restore keeps naming the old data root and the
 * old Workspaces — `C:\Users\alice\.penguin\data\projects\…`, `/Users/bob/code/app` — and every
 * place that opens a path a Trace recorded (a picture or attachment in the chat, a file link, the
 * fallback that finds a Session's Workspace from its Trace, the Trace viewer) asks
 * {@link restoredPath} first. Each restore of the same root appends its moves, and they are
 * applied in order, so a path from before two restores reaches its place after both.
 *
 * This is part of the restore, not compatibility code: it has no removal date.
 */
import fs from "node:fs";
import path from "node:path";
import {
  movedPathAcross,
  segmentsUnder,
  type FlavoredMove,
  type PathFlavor,
} from "../root-paths/path-flavor.js";

export const RESTORED_FROM_FILE = "restored-from.json";

/** One restore of this data root. */
export interface RestoredFrom {
  /** When it ran (ISO). */
  at: string;
  /** The backup's source system's spelling, and the target's. */
  from: PathFlavor;
  to: PathFlavor;
  /** The data root's old path and its new one, recorded even when it did not change. */
  root: FlavoredMove;
  /** Every place that moved: the data root (when it did), then each Workspace mapped to a new place. */
  moves: FlavoredMove[];
}

export interface RestoredFromFile {
  restores: RestoredFrom[];
}

export function restoredFromPath(root: string): string {
  return path.join(root, RESTORED_FROM_FILE);
}

/** The restores recorded in `root` (none when the file is missing or unreadable). */
export function readRestoredFrom(root: string): RestoredFrom[] {
  try {
    const doc = JSON.parse(
      fs.readFileSync(restoredFromPath(root), "utf8"),
    ) as Partial<RestoredFromFile>;
    return Array.isArray(doc.restores) ? doc.restores : [];
  } catch {
    return [];
  }
}

/** Appends a restore to the record of the data root being built at `dir`. */
export async function appendRestoredFrom(dir: string, entry: RestoredFrom): Promise<void> {
  const restores = [...readRestoredFrom(dir), entry];
  const file = restoredFromPath(dir);
  await fs.promises.writeFile(`${file}.tmp`, `${JSON.stringify({ restores }, null, 2)}\n`);
  await fs.promises.rename(`${file}.tmp`, file);
}

const cache = new Map<string, { mtimeMs: number; restores: RestoredFrom[] }>();

function restoresOf(root: string): RestoredFrom[] {
  let mtimeMs: number;
  try {
    mtimeMs = fs.statSync(restoredFromPath(root)).mtimeMs;
  } catch {
    cache.delete(root);
    return [];
  }
  const known = cache.get(root);
  if (known !== undefined && known.mtimeMs === mtimeMs) return known.restores;
  const restores = readRestoredFrom(root);
  cache.set(root, { mtimeMs, restores });
  return restores;
}

/**
 * Where the path `recorded` — written into a Trace of the data root at `root`, possibly before
 * one or more restores — is now; `recorded` itself when no restore moved it.
 */
export function restoredPath(root: string, recorded: string): string {
  let at = recorded;
  for (const r of restoresOf(path.resolve(root))) {
    at = movedPathAcross(at, r.moves, r.from, r.to) ?? at;
  }
  return at;
}

/**
 * Whether the data root at `root` was restored from a data root that was at `oldRoot`, somewhere
 * else: a model context begun there still names the old place in its system prompt. A restore
 * into the same path (same system, same user) answers false.
 */
export function wasRestoredFrom(root: string, oldRoot: string): boolean {
  return restoresOf(path.resolve(root)).some((r) => {
    const move = r.root;
    if (move === undefined) return false;
    const moved = r.from !== r.to || segmentsUnder(move.to, move.from, r.from)?.length !== 0;
    return moved && segmentsUnder(oldRoot, move.from, r.from)?.length === 0;
  });
}

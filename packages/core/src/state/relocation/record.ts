/**
 * The data root's relocation record (`<root>/relocations.json`): the places this data root's
 * recorded paths moved to, and the functions that take a recorded path, or text naming one, to
 * where it is now.
 *
 * Traces are immutable. When the folders a data root records — the data root itself, the
 * Workspaces outside it — come to be somewhere else, possibly on another system under another
 * user name, the Traces written before keep naming the old places
 * (`C:\Users\alice\.penguin\data\projects\…`, `/Users/bob/code/app`). Whatever moved them
 * appends one entry here; every reader of a recorded path applies the entries in order, so a path
 * from before two moves reaches its place after both. Each entry carries the spelling of the
 * system the paths were recorded on and of the one they moved to (path-flavor.ts).
 *
 * The record is read where no server or plugin is loaded (core's resume, CLI direct mode), so it
 * lives in the data root, beside what it describes. It is read again when its mtime changes.
 */
import fs from "node:fs";
import path from "node:path";
import {
  movedPathAcross,
  rewriteTextPathsAcross,
  TEXT_VALUE_END,
  type FlavoredMove,
  type PathFlavor,
} from "./path-flavor.js";

export const RELOCATIONS_FILE = "relocations.json";

/** One relocation of this data root's recorded places. */
export interface Relocation {
  /** When it happened (ISO). */
  at: string;
  /** How the system the paths were recorded on spells them, and how the one they moved to does. */
  from: PathFlavor;
  to: PathFlavor;
  /** Every place that moved, its old path in `from`'s spelling and its new one in `to`'s. */
  moves: FlavoredMove[];
}

interface RelocationsFile {
  relocations: Relocation[];
}

function recordPath(root: string): string {
  return path.join(root, RELOCATIONS_FILE);
}

function isRelocation(value: unknown): value is Relocation {
  const r = value as Partial<Relocation> | null;
  return (
    r !== null &&
    typeof r === "object" &&
    (r.from === "win32" || r.from === "posix") &&
    (r.to === "win32" || r.to === "posix") &&
    Array.isArray(r.moves) &&
    r.moves.every((m) => typeof m?.from === "string" && typeof m?.to === "string")
  );
}

/** The relocations recorded in `root`, oldest first (none when the file is missing or unreadable). */
export function readRelocations(root: string): Relocation[] {
  try {
    const doc = JSON.parse(
      fs.readFileSync(recordPath(root), "utf8"),
    ) as Partial<RelocationsFile> | null;
    return Array.isArray(doc?.relocations) ? doc.relocations.filter(isRelocation) : [];
  } catch {
    return [];
  }
}

/** Appends a relocation to the record of the data root at `dir` (written beside it, then renamed). */
export async function appendRelocation(dir: string, entry: Relocation): Promise<void> {
  const relocations = [...readRelocations(dir), entry];
  const file = recordPath(dir);
  await fs.promises.writeFile(`${file}.tmp`, `${JSON.stringify({ relocations }, null, 2)}\n`);
  await fs.promises.rename(`${file}.tmp`, file);
}

const cache = new Map<string, { mtimeMs: number; relocations: Relocation[] }>();

/** The record of `root`, re-read only when its file changed. */
function relocationsOf(root: string): Relocation[] {
  const at = path.resolve(root);
  let mtimeMs: number;
  try {
    mtimeMs = fs.statSync(recordPath(at)).mtimeMs;
  } catch {
    cache.delete(at);
    return [];
  }
  const known = cache.get(at);
  if (known !== undefined && known.mtimeMs === mtimeMs) return known.relocations;
  const relocations = readRelocations(at);
  cache.set(at, { mtimeMs, relocations });
  return relocations;
}

/**
 * Where the path `recorded`, written by the data root at `root` before any of its relocations, is
 * now by the record; `recorded` itself when no entry moved it.
 */
export function recordedPathNow(root: string, recorded: string): string {
  let at = recorded;
  for (const r of relocationsOf(root)) at = movedPathAcross(at, r.moves, r.from, r.to) ?? at;
  return at;
}

/** `text` — free text, such as a message — with every recorded path in it moved by the record. */
export function recordedTextNow(root: string, text: string): string {
  let out = text;
  for (const r of relocationsOf(root)) {
    out = rewriteTextPathsAcross(out, r.moves, r.from, r.to, TEXT_VALUE_END);
  }
  return out;
}

/** Whether the record moved `recorded` somewhere else. */
export function isRelocated(root: string, recorded: string): boolean {
  return recordedPathNow(root, recorded) !== recorded;
}

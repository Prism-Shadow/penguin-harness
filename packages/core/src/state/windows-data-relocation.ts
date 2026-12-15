import fs from "node:fs";
import path from "node:path";
import { legacyProjectDir } from "./paths.js";
import { listProjectDirs } from "./project-dirs.js";
import { rekeyWorkspaceMemory } from "./layout-migration/rekey-memory.js";
import { legacyProjects } from "./layout-migration/steps/2026-11-projects-level.js";
import type { PathMove } from "./layout-migration/journal.js";
import { recordedPathNow, recordedTextNow } from "./relocation/record.js";
import {
  movedPath,
  projectPathFiles,
  rewriteFilePaths,
  rewriteTextPaths,
} from "./layout-migration/rewrite.js";

const cache = new Map<string, readonly PathMove[]>();

/** Setup installs this history alongside the verified copy before switching its user pointer.
 * Historic Trace files remain byte-for-byte evidence, including their original drive letters. */
export function windowsDataMoves(root: string): readonly PathMove[] {
  if (process.platform !== "win32" || path.basename(root).toLowerCase() !== "data") return [];
  const known = cache.get(root);
  if (known) return known;
  const file = path.join(path.dirname(root), "windows-data-roots.json");
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    cache.set(root, []);
    return [];
  }
  const { to, from } = JSON.parse(text);
  if (
    typeof to !== "string" ||
    path.relative(to, root) !== "" ||
    !Array.isArray(from) ||
    !from.every(
      (p: unknown) =>
        typeof p === "string" &&
        /^[A-Za-z]:[\\/].+/.test(p) &&
        path.parse(p).root !== p &&
        path.relative(p, root) !== "",
    )
  ) {
    throw new Error(`Invalid data relocation history in ${file}.`);
  }
  const moves = from.map((previous: string) => ({ from: previous, to: root }));
  cache.set(root, moves);
  return moves;
}

/**
 * Where a path the data root at `root` recorded is now: moved by this computer's Windows data
 * relocation history, then by the data root's own relocation record (relocation/record.ts).
 * Every reader of a recorded path — a Trace's Workspace, an attachment line, a cited file — asks
 * here, since Traces are never rewritten.
 */
export function relocatedPath(root: string, recorded: string): string {
  return recordedPathNow(root, movedPath(recorded, windowsDataMoves(root)) ?? recorded);
}

/** `text` with every recorded path in it moved as {@link relocatedPath} moves one. */
export function relocatedText(root: string, text: string): string {
  return recordedTextNow(root, rewriteTextPaths(text, windowsDataMoves(root)));
}

/** A Session's recorded Workspace, where it is now ({@link relocatedPath}). */
export const relocatedWorkspace = relocatedPath;

/** A context's recorded system prompt with the paths it names moved ({@link relocatedText}). */
export const relocatedSystemPrompt = relocatedText;

/** Rewrite only the active copies of the known Project configuration and memory records. */
export async function relocateProjectWorkspacePaths(
  root: string,
  moves: readonly PathMove[],
  log: (line: string) => void,
): Promise<void> {
  // Include top-level pre-`projects/` folders too: `migrateDataRoot` rewrites relocated
  // Windows paths before the layout migration moves legacy Projects under `projects/`.
  const projects = [
    ...(await listProjectDirs(root)),
    ...(await legacyProjects(root)).map((id) => ({ id, dir: legacyProjectDir(root, id) })),
  ];
  for (const { dir } of projects) {
    for (const file of await projectPathFiles(dir)) await rewriteFilePaths(file, moves);
  }
  await rekeyWorkspaceMemory(root, moves, log, projects);
}

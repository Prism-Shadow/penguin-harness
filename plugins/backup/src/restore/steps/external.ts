/**
 * Step 8: the Workspaces outside the data root that the backup carried (`external/<n>/`). Each
 * goes to the place the person confirmed when nothing is there yet, or an empty folder is: an
 * existing folder with files in it is never written over. A Workspace that cannot go to its
 * place — none was given, or something is there — is kept inside the data root, under
 * `restored-external/<n>/<its folder's name>/` (the name is what the sidebar shows for it), and
 * its Sessions point there. The report lists both.
 *
 * Where each one goes is decided before the paths are rewritten (planExternal), so the recorded
 * paths name the place the files end up in; they are moved after (placeExternal).
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { BackupManifest } from "../../backup/format.js";
import { EXTERNAL_STAGING_DIR } from "./unpack.js";

export const RESTORED_EXTERNAL_DIR = "restored-external";

export interface ExternalPlacement {
  n: number;
  /** Its path on the source computer. */
  from: string;
  /** Where its files go: the confirmed place, or `<root>/restored-external/<n>/<name>`. */
  to: string;
  keptInside: boolean;
}

/**
 * The folder name a kept Workspace takes: the last segment of its path on the source computer,
 * read in that computer's spelling, made safe on every file system; `workspace` when nothing is
 * left of it (a drive's root, `/`).
 */
export function keptFolderName(from: string, sourceOs: string): string {
  const base = (sourceOs === "win32" ? path.win32 : path.posix).basename(from);
  const safe = base
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, "_")
    .replace(/[. ]+$/, "")
    .trim();
  return safe === "" || safe === "." || safe === ".." ? "workspace" : safe;
}

async function emptyOrMissing(dir: string): Promise<boolean> {
  try {
    return (await fs.readdir(dir)).length === 0;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT";
  }
}

export async function planExternal(
  manifest: BackupManifest,
  map: ReadonlyMap<string, string | null>,
  root: string,
): Promise<ExternalPlacement[]> {
  const out: ExternalPlacement[] = [];
  for (const { n, path: from } of manifest.contents.external) {
    const wanted = map.get(from) ?? null;
    if (wanted !== null && path.isAbsolute(wanted) && (await emptyOrMissing(wanted))) {
      out.push({ n, from, to: wanted, keptInside: false });
    } else {
      out.push({
        n,
        from,
        to: path.join(
          root,
          RESTORED_EXTERNAL_DIR,
          String(n),
          keptFolderName(from, manifest.source.os),
        ),
        keptInside: true,
      });
    }
  }
  return out;
}

/** Moves a folder, across disks by copying when a rename cannot. */
async function moveAcross(from: string, to: string): Promise<void> {
  await fs.mkdir(path.dirname(to), { recursive: true });
  try {
    await fs.rmdir(to);
  } catch {
    // Not there, which is the usual case.
  }
  try {
    await fs.rename(from, to);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EXDEV") throw err;
    await fs.cp(from, to, { recursive: true, preserveTimestamps: true, errorOnExist: true });
    await fs.rm(from, { recursive: true, force: true });
  }
}

export async function placeExternal(
  staging: string,
  placements: readonly ExternalPlacement[],
): Promise<void> {
  for (const p of placements) {
    const from = path.join(staging, EXTERNAL_STAGING_DIR, String(p.n));
    try {
      await fs.access(from);
    } catch {
      continue;
    }
    const to = p.keptInside
      ? path.join(staging, RESTORED_EXTERNAL_DIR, String(p.n), path.basename(p.to))
      : p.to;
    await moveAcross(from, to);
  }
}

/**
 * The data roots a restore moved aside (PRFC-0049 step 9): `<root-name>.before-restore-<stamp>`,
 * beside the data root, on the same disk (core's data-root-restore `asidePath`). They are never
 * removed on their own; the Settings page lists them with their size, and removes one when the
 * person asks.
 *
 * A folder's size is measured lazily: a listing answers `null` for one not measured yet and
 * starts measuring it in the background, so a later listing has the figure. A folder can hold a
 * whole data root, and the listing must not wait on walking it.
 */
import fs from "node:fs/promises";
import path from "node:path";

export interface AsideFolder {
  name: string;
  path: string;
  /** Bytes of the regular files in it (links not followed); null until measured. */
  bytes: number | null;
  /** When the folder itself last changed (ISO): about when the restore moved it aside. */
  modifiedAt: string;
}

const STAMP = String.raw`\d{8}-\d{6}`;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whether `name` is a folder a restore of the data root at `root` moved aside. */
export function isAsideName(root: string, name: string): boolean {
  const base = path.basename(path.resolve(root));
  return new RegExp(`^${escapeRegExp(base)}\\.before-restore-${STAMP}$`).test(name);
}

/** The bytes of the regular files under `dir`, links not followed. */
async function measure(dir: string): Promise<number> {
  let bytes = 0;
  const pending = [dir];
  while (pending.length > 0) {
    const current = pending.pop()!;
    const entries = await fs.readdir(current, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(full);
      else if (entry.isFile()) bytes += (await fs.lstat(full).catch(() => null))?.size ?? 0;
    }
  }
  return bytes;
}

/** Measured sizes, by folder and its change time; one measure at a time per folder. */
export class AsideSizes {
  private readonly known = new Map<string, { mtimeMs: number; bytes: number }>();
  private readonly running = new Map<string, Promise<void>>();

  /** The size measured for `dir` as it is now; null (and a measure started) when there is none. */
  sizeOf(dir: string, mtimeMs: number): number | null {
    const known = this.known.get(dir);
    if (known !== undefined && known.mtimeMs === mtimeMs) return known.bytes;
    if (!this.running.has(dir)) {
      const run = measure(dir)
        .then((bytes) => {
          this.known.set(dir, { mtimeMs, bytes });
        })
        .catch(() => {})
        .finally(() => this.running.delete(dir));
      this.running.set(dir, run);
    }
    return null;
  }

  /** Waits for every measure in flight (a test, before its next listing). */
  async settled(): Promise<void> {
    await Promise.all([...this.running.values()]);
  }

  forget(dir: string): void {
    this.known.delete(dir);
  }
}

/** The folders beside the data root at `root` that restores moved aside, oldest first. */
export async function listAsideFolders(root: string, sizes: AsideSizes): Promise<AsideFolder[]> {
  const parent = path.dirname(path.resolve(root));
  const names = (await fs.readdir(parent).catch(() => [] as string[]))
    .filter((name) => isAsideName(root, name))
    .sort();
  const out: AsideFolder[] = [];
  for (const name of names) {
    const full = path.join(parent, name);
    const stat = await fs.lstat(full).catch(() => null);
    if (stat === null || !stat.isDirectory()) continue;
    out.push({
      name,
      path: full,
      bytes: sizes.sizeOf(full, stat.mtimeMs),
      modifiedAt: stat.mtime.toISOString(),
    });
  }
  return out;
}

/** Why a removal was refused. */
export class AsideFolderError extends Error {
  constructor(
    readonly reason: "bad_name" | "not_found",
    message: string,
  ) {
    super(message);
  }
}

/**
 * Removes one folder a restore moved aside. Only a real folder beside the data root whose name
 * is one a restore gives: any other name is refused before the disk is looked at, and a name
 * that is not such a folder there (missing, a file, a link) is not found.
 */
export async function removeAsideFolder(
  root: string,
  name: string,
  sizes: AsideSizes,
): Promise<void> {
  if (!isAsideName(root, name)) {
    throw new AsideFolderError("bad_name", "Not the name of a folder a restore moved aside.");
  }
  const full = path.join(path.dirname(path.resolve(root)), name);
  const stat = await fs.lstat(full).catch(() => null);
  if (stat === null || !stat.isDirectory()) {
    throw new AsideFolderError("not_found", "No such folder beside the data root.");
  }
  await fs.rm(full, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  sizes.forget(full);
}

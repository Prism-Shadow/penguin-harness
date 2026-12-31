import fs from "node:fs/promises";
import path from "node:path";

/** A relative path of plain segments: no leading slash, no backslash, no empty, `.` or `..` segment.
 * @helper
 */
export function isSafeRelPath(rel: string): boolean {
  if (rel === "" || rel.startsWith("/") || rel.includes("\\")) return false;
  return rel.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

/**
 * The file `rel` names under `dir`, or null: `rel` must be a safe relative path, and the file must
 * exist, be a regular file and be reached through no link — resolved, it is exactly `rel` under
 * the resolved `dir`, so neither a link out of the folder nor one inside it hands out a file.
 * @helper
 */
export async function containedFile(dir: string, rel: string): Promise<string | null> {
  if (!isSafeRelPath(rel)) return null;
  try {
    const root = await fs.realpath(dir);
    const file = await fs.realpath(path.join(dir, rel));
    if (file !== path.join(root, ...rel.split("/"))) return null;
    return (await fs.stat(file)).isFile() ? file : null;
  } catch {
    return null;
  }
}

export interface Fs {
  read(name: string): Promise<Uint8Array | null>;
}

export interface DirEntry {
  name: string;
  isDirectory(): boolean;
}

export interface DirFs extends Fs {
  /** Immediate children in name order. "." denotes the root. */
  readDir(dir: string): Promise<DirEntry[]>;
}

/** @helper */
export function entries(children: Map<string, boolean>): DirEntry[] {
  return [...children.keys()]
    .sort()
    .map((name) => ({ name, isDirectory: () => children.get(name)! }));
}

/** Yield file paths relative to the filesystem root, descending one directory at a time.
 * @helper
 */
export async function* walkDir(fs: DirFs, dir = "."): AsyncGenerator<string> {
  for (const entry of await fs.readDir(dir)) {
    const name = dir === "." ? entry.name : dir + "/" + entry.name;
    if (entry.isDirectory()) yield* walkDir(fs, name);
    else yield name;
  }
}

/** @helper */
export class PhysicalFs implements DirFs {
  constructor(private readonly root: string) {}

  async read(name: string) {
    const file = await containedFile(this.root, name);
    return file ? fs.readFile(file) : null;
  }

  async readDir(dir: string) {
    if (dir !== "." && !isSafeRelPath(dir)) return [];
    const root = await fs.realpath(this.root).catch(() => null);
    if (!root) return [];
    const base = path.join(root, dir);
    if ((await fs.realpath(base).catch(() => null)) !== base) return [];
    if (!(await fs.stat(base)).isDirectory()) return [];
    const items = await fs.readdir(base, { withFileTypes: true });
    return items
      .filter((e) => (e.isFile() || e.isDirectory()) && isSafeRelPath(e.name))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
}

/** @helper */
export class MemoryFs implements DirFs {
  constructor(private readonly files: ReadonlyMap<string, Uint8Array>) {}

  async read(name: string) {
    return isSafeRelPath(name) ? (this.files.get(name) ?? null) : null;
  }

  async readDir(dir: string) {
    const prefix = dir === "." ? "" : dir + "/";
    const children = new Map<string, boolean>();
    for (const key of this.files.keys()) {
      if (!key.startsWith(prefix) || !isSafeRelPath(key)) continue;
      const rel = key.slice(prefix.length);
      const slash = rel.indexOf("/");
      children.set(slash < 0 ? rel : rel.slice(0, slash), slash >= 0);
    }
    return entries(children);
  }
}

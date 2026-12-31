import fs from "node:fs/promises";
import path from "node:path";
import { containedFile, isSafeRelPath } from "@prismshadow/penguin-library-http/contained-file";

export interface Fs {
  read(name: string): Promise<{ body: Uint8Array; etag?: string } | null>;
}

export interface DirFs extends Fs {
  /** Files below a directory, relative to that directory. */
  paths(dir: string): Promise<string[]>;
}

export class PhysicalFs implements DirFs {
  constructor(private readonly root: string) {}

  async read(name: string) {
    const file = await containedFile(this.root, name);
    return file ? { body: await fs.readFile(file) } : null;
  }

  async paths(dir: string) {
    if (!isSafeRelPath(dir)) return [];
    const root = await fs.realpath(this.root).catch(() => null);
    if (!root) return [];
    const base = path.join(root, dir);
    if ((await fs.realpath(base).catch(() => null)) !== base) return [];
    if (!(await fs.stat(base)).isDirectory()) return [];
    const entries = await fs.readdir(base, { recursive: true, withFileTypes: true });
    return entries
      .filter((e) => e.isFile())
      .map((e) => path.relative(base, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
      .filter(isSafeRelPath);
  }
}

export class MemoryFs implements DirFs {
  constructor(private readonly files: ReadonlyMap<string, Uint8Array>) {}

  async read(name: string) {
    const body = isSafeRelPath(name) && this.files.get(name);
    return body ? { body } : null;
  }

  async paths(dir: string) {
    const prefix = dir + "/";
    return [...this.files.keys()]
      .filter((name) => name.startsWith(prefix) && isSafeRelPath(name))
      .map((name) => name.slice(prefix.length));
  }
}

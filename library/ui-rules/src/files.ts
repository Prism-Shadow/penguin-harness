/** Finds the page sources under a path, for a caller that has a folder. The scan itself touches no file. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { readable } from "./read/source.js";
import type { ScanFile } from "./types.js";

const SKIPPED = new Set(["node_modules", "dist", "build", "coverage", "out"]);

/** Every readable file under `path` (or `path` itself), named relative to `from`. Links are not followed. */
export function readFiles(path: string, from: string = process.cwd()): ScanFile[] {
  const found: string[] = [];
  const named = (file: string) => relative(from, file).split(sep).join("/");
  const walk = (at: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || SKIPPED.has(entry.name)) continue;
      const child = join(at, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile() && readable(named(child))) found.push(child);
    }
  };
  const start = resolve(from, path);
  if (statSync(start).isDirectory()) walk(start);
  else found.push(start);
  return found.sort().map((file) => ({
    path: named(file),
    text: readFileSync(file, "utf8"),
  }));
}

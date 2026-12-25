import fs from "node:fs/promises";
import path from "node:path";

/**
 * Project directories from the nearest Git root (`.git` directory or file, covering normal
 * checkouts, worktrees and submodules) down to `cwd` inclusive. Outside Git, returns `[cwd]`.
 */
export async function projectDirectories(cwd: string): Promise<string[]> {
  const start = path.resolve(cwd);
  const dirs: string[] = [];
  for (let dir = start; ;) {
    dirs.push(dir);
    try {
      const stat = await fs.stat(path.join(dir, ".git"));
      if (stat.isDirectory() || stat.isFile()) return dirs.reverse();
    } catch {
      // Missing or unreadable `.git`; keep walking upward.
    }
    const parent = path.dirname(dir);
    if (parent === dir) return [start];
    dir = parent;
  }
}

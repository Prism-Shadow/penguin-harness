import fs from "node:fs/promises";
import path from "node:path";

/** Map a linked checkout (including a subdirectory) to its counterpart in the main checkout.
 * Stop at the first repository boundary, including submodules and broken Git metadata. */
export async function mainWorktreePath(realPath: string): Promise<string> {
  for (let dir = realPath; ; dir = path.dirname(dir)) {
    const marker = path.join(dir, ".git");
    try {
      if (!(await fs.lstat(marker)).isFile()) return realPath;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT" && dir !== path.dirname(dir)) continue;
      return realPath;
    }
    try {
      const match = /^gitdir: (.+)$/.exec((await fs.readFile(marker, "utf8")).trim());
      if (!match) return realPath;
      const admin = await fs.realpath(path.resolve(dir, match[1]!));
      const readPath = async (name: string) =>
        fs.realpath(
          path.resolve(admin, (await fs.readFile(path.join(admin, name), "utf8")).trim()),
        );
      const common = await readPath("commondir");
      if (
        path.basename(common) !== ".git" ||
        path.dirname(admin) !== path.join(common, "worktrees") ||
        (await readPath("gitdir")) !== marker
      )
        return realPath;
      return path.join(path.dirname(common), path.relative(dir, realPath));
    } catch {
      return realPath;
    }
  }
}

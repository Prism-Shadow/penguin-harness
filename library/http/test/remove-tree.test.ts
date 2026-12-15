/**
 * Removing a tree the server does not wholly own (remove-tree.ts).
 *
 * - Given a tree of the server's own, it is removed whole and nothing is reported.
 * - Given a folder the server may not write (another user's, as `chmod 0555` stands in for), the
 *   removal does not throw: every other entry goes, the folder and what it holds stay, and each
 *   entry it holds is reported with EACCES.
 *   A link inside the tree goes as a link; what it points at stays.
 * - Given nothing at the path, there is nothing to report.
 *
 * The refusal is the OS's: these run where permissions are enforced (not on Windows, not as root).
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { removeTree } from "../src/remove-tree.js";

const enforced = process.platform !== "win32" && process.getuid?.() !== 0;

async function exists(p: string): Promise<boolean> {
  return fs.lstat(p).then(
    () => true,
    () => false,
  );
}

describe("removeTree", () => {
  let base: string;
  const locked: string[] = [];

  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-remove-tree-"));
  });
  afterEach(async () => {
    for (const dir of locked.splice(0)) await fs.chmod(dir, 0o755).catch(() => undefined);
    await fs.rm(base, { recursive: true, force: true });
  });

  it("removes a tree of the server's own whole, reporting nothing", async () => {
    const tree = path.join(base, "tree");
    await fs.mkdir(path.join(tree, "a", "b"), { recursive: true });
    await fs.writeFile(path.join(tree, "a", "b", "f.txt"), "x");
    await fs.writeFile(path.join(tree, "top.txt"), "x");

    expect(await removeTree(tree)).toEqual([]);
    expect(await exists(tree)).toBe(false);
  });

  it.skipIf(!enforced)(
    "leaves a folder it may not write, reports what it holds, and removes everything else",
    async () => {
      const tree = path.join(base, "session-1");
      const out = path.join(tree, "ab", "out1");
      await fs.mkdir(out, { recursive: true });
      await fs.writeFile(path.join(out, "KV12.pdf"), "x");
      await fs.writeFile(path.join(out, "KV13.pdf"), "x");
      await fs.mkdir(path.join(tree, "ab", "mine"), { recursive: true });
      await fs.writeFile(path.join(tree, "ab", "mine", "note.txt"), "x");
      await fs.writeFile(path.join(tree, "upload.png"), "x");
      const outside = path.join(base, "outside");
      await fs.mkdir(outside);
      await fs.writeFile(path.join(outside, "keep.txt"), "x");
      await fs.symlink(outside, path.join(tree, "ab", "link"));
      await fs.chmod(out, 0o555);
      locked.push(out);

      const skipped = await removeTree(tree);

      expect(skipped.sort((a, b) => a.path.localeCompare(b.path))).toEqual([
        { path: path.join(out, "KV12.pdf"), code: "EACCES" },
        { path: path.join(out, "KV13.pdf"), code: "EACCES" },
      ]);
      expect(await exists(path.join(out, "KV12.pdf"))).toBe(true);
      expect(await exists(path.join(tree, "ab", "mine"))).toBe(false);
      expect(await exists(path.join(tree, "upload.png"))).toBe(false);
      expect(await exists(path.join(tree, "ab", "link"))).toBe(false);
      expect(await exists(path.join(outside, "keep.txt"))).toBe(true);
    },
  );

  it("reports nothing for a path with nothing at it", async () => {
    expect(await removeTree(path.join(base, "never-made"))).toEqual([]);
  });
});

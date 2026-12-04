/**
 * Behavior tests for atomicWriteFile — the writer behind every Harness state file: the
 * replacement leaves no temp file behind on either path, `mode` lands exactly (the umask does
 * not mask it), and the symlink question is answered both ways, since the state files follow a
 * link into a dotfiles repository while the model-writable Memory directory deliberately does
 * not.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { atomicWriteFile, atomicWriteStream } from "../src/internal/atomic-write.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "penguin-atomic-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("atomicWriteFile", () => {
  it("creates a file and replaces its content, leaving no temp file behind", async () => {
    const file = path.join(dir, "system_config.yaml");
    await atomicWriteFile(file, "first\n");
    expect(await readFile(file, "utf8")).toBe("first\n");

    await atomicWriteFile(file, "second\n");
    expect(await readFile(file, "utf8")).toBe("second\n");
    expect(await readdir(dir)).toEqual(["system_config.yaml"]);
  });

  it("writes bytes as given when the content is not a string", async () => {
    const file = path.join(dir, "bundle.webz");
    await atomicWriteFile(file, new Uint8Array([0x1f, 0x8b, 0x00, 0xff]));
    expect([...(await readFile(file))]).toEqual([0x1f, 0x8b, 0x00, 0xff]);
  });

  it("leaves the previous content and no temp file when the write fails", async () => {
    const file = path.join(dir, "keep.toml");
    await atomicWriteFile(file, "kept\n");
    const aborted = AbortSignal.abort();
    await expect(atomicWriteFile(file, "lost\n", { signal: aborted })).rejects.toThrow();
    expect(await readFile(file, "utf8")).toBe("kept\n");
    expect(await readdir(dir)).toEqual(["keep.toml"]);
  });

  it.skipIf(process.platform === "win32")(
    "applies mode to a new and to an existing file, unmasked by the umask",
    async () => {
      const file = path.join(dir, ".vault.toml");
      await atomicWriteFile(file, "A = 'x'\n", { mode: 0o600 });
      expect((await lstat(file)).mode & 0o777).toBe(0o600);

      // Rename replaces the inode, so a file that was world-readable before converges to 0600.
      await chmod(file, 0o644);
      await atomicWriteFile(file, "A = 'y'\n", { mode: 0o600 });
      expect((await lstat(file)).mode & 0o777).toBe(0o600);
    },
  );

  it.skipIf(process.platform === "win32")(
    "replaces a symlink standing at the target by default",
    async () => {
      const outside = path.join(dir, "outside.md");
      const link = path.join(dir, "MEMORY.md");
      await writeFile(outside, "untouched\n", "utf8");
      await symlink(outside, link);

      await atomicWriteFile(link, "index\n");
      expect((await lstat(link)).isSymbolicLink()).toBe(false);
      expect(await readFile(link, "utf8")).toBe("index\n");
      expect(await readFile(outside, "utf8")).toBe("untouched\n");
    },
  );

  it.skipIf(process.platform === "win32")(
    "writes through a symlink when asked, keeping the link",
    async () => {
      const real = path.join(dir, "dotfiles", "zshrc");
      const link = path.join(dir, ".zshrc");
      await mkdir(path.dirname(real), { recursive: true });
      await writeFile(real, "old\n", "utf8");
      await symlink(real, link);

      await atomicWriteFile(link, "new\n", { followSymlinks: true });
      expect((await lstat(link)).isSymbolicLink()).toBe(true);
      expect(await readFile(real, "utf8")).toBe("new\n");
    },
  );

  it.skipIf(process.platform === "win32")(
    "follows a symlink chain that ends at a file which does not exist yet",
    async () => {
      const target = path.join(dir, "absent.yaml");
      const middle = path.join(dir, "middle.yaml");
      const link = path.join(dir, "GOAL.yaml");
      await symlink(target, middle);
      await symlink("middle.yaml", link);

      await atomicWriteFile(link, "objective: x\n", { followSymlinks: true });
      expect(await readFile(target, "utf8")).toBe("objective: x\n");
      expect((await lstat(link)).isSymbolicLink()).toBe(true);
      expect((await lstat(middle)).isSymbolicLink()).toBe(true);
    },
  );

  it.skipIf(process.platform === "win32")(
    "preserves leading `..` on relative targets, keeps POSIX backslashes literal, and rejects invalid `..` ancestors",
    async () => {
      const childCwd = path.join(dir, "subcwd");
      await mkdir(childCwd);
      await writeFile(path.join(childCwd, "regular.txt"), "file\n");
      const prevCwd = process.cwd();
      process.chdir(childCwd);
      try {
        await atomicWriteFile("../review-example.txt", "parent-target\n", {
          followSymlinks: true,
        });
        expect(await readFile(path.join(dir, "review-example.txt"), "utf8")).toBe(
          "parent-target\n",
        );
        expect(await readdir(childCwd)).not.toContain("review-example.txt");

        await atomicWriteFile("literal\\name.txt", "backslash-file\n", {
          followSymlinks: true,
        });
        expect(await readdir(childCwd)).toContain("literal\\name.txt");
        expect(await readFile(path.join(childCwd, "literal\\name.txt"), "utf8")).toBe(
          "backslash-file\n",
        );

        await expect(
          atomicWriteFile("missing_dir/../escaped.txt", "no\n", { followSymlinks: true }),
        ).rejects.toMatchObject({ code: "ENOENT" });
        await expect(
          atomicWriteFile("regular.txt/../escaped.txt", "no\n", { followSymlinks: true }),
        ).rejects.toMatchObject({ code: "ENOTDIR" });
        expect(await readdir(childCwd)).not.toContain("escaped.txt");
      } finally {
        process.chdir(prevCwd);
      }
    },
  );

  it("preserves pre-existing entries on EEXIST, cleans up relocated staging files, and rejects stale expectedParentRealPath", async () => {
    const realDir = await realpath(dir);
    const keep = path.join(realDir, "archive.bin");
    await writeFile(keep, "original\n");

    // 1. Pre-existing entry at the staging path (`EEXIST`) must NOT be removed by either writer.
    const plantedStage = path.join(realDir, ".archive.bin.tmp-planted");
    await writeFile(plantedStage, "bystander\n");
    await expect(
      atomicWriteFile(keep, "discarded\n", { stagingSuffix: "planted" }),
    ).rejects.toMatchObject({ code: "EEXIST" });
    expect(await readFile(plantedStage, "utf8")).toBe("bystander\n");

    await expect(
      atomicWriteStream(
        keep,
        async (writer) => {
          await writer.write(Buffer.from("discarded\n"));
        },
        { stagingSuffix: "planted" },
      ),
    ).rejects.toMatchObject({ code: "EEXIST" });
    expect(await readFile(plantedStage, "utf8")).toBe("bystander\n");
    await unlink(plantedStage);

    // 2. Deterministic mid-stream abort cleans up the live staging file.
    const ac = new AbortController();
    let observedStaging = "";
    await expect(
      atomicWriteStream(
        keep,
        async (writer) => {
          observedStaging = writer.tempPath;
          await writer.write(Buffer.from("partial-stream\n"));
          expect((await lstat(writer.tempPath)).isFile()).toBe(true);
        },
        {
          signal: ac.signal,
          expectedParentRealPath: realDir,
          verify: async (tempPath) => {
            expect((await lstat(tempPath)).isFile()).toBe(true);
            ac.abort();
          },
        },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(observedStaging).not.toBe("");
    expect(await readFile(keep, "utf8")).toBe("original\n");
    expect((await readdir(realDir)).filter((n) => n.includes(".tmp-"))).toEqual([]);

    // 3. Stale `expectedParentRealPath` pointing at an existing sibling directory is rejected
    //    before staging or promoting into that wrong directory.
    const actualDir = path.join(realDir, "actual-dir");
    const staleDir = path.join(realDir, "stale-dir");
    await mkdir(actualDir);
    await mkdir(staleDir);
    await expect(
      atomicWriteStream(
        path.join(actualDir, "pkg.tgz"),
        async (writer) => {
          await writer.write(Buffer.from("wrong-dir\n"));
        },
        { expectedParentRealPath: staleDir },
      ),
    ).rejects.toMatchObject({ code: "ELOOP" });
    expect(await readdir(staleDir)).toEqual([]);
    expect(await readdir(actualDir)).toEqual([]);

    // 4. Parent rename + symlink swap during `verify` rejects with `ELOOP` AND removes the
    //    staging file from `backupDir` without touching `swappedDir`. Windows refuses to rename
    //    a directory while the staging file under it is still open (`EPERM`), so there the swap
    //    itself fails and the write must still leave both directories clean.
    const workDir = path.join(realDir, "stream-work");
    const swappedDir = path.join(realDir, "stream-elsewhere");
    const backupDir = path.join(realDir, "stream-backup");
    const swapBlockedByOs = process.platform === "win32";
    await mkdir(workDir);
    await mkdir(swappedDir);
    await writeFile(path.join(swappedDir, "pkg.tgz"), "untouched\n");
    try {
      await expect(
        atomicWriteStream(
          path.join(workDir, "pkg.tgz"),
          async (writer) => {
            await writer.write(Buffer.from("new-bytes\n"));
          },
          {
            expectedParentRealPath: workDir,
            verify: async () => {
              await rename(workDir, backupDir);
              await symlink(swappedDir, workDir);
            },
          },
        ),
      ).rejects.toMatchObject({ code: swapBlockedByOs ? "EPERM" : "ELOOP" });
      expect(await readFile(path.join(swappedDir, "pkg.tgz"), "utf8")).toBe("untouched\n");
      expect(await readdir(swappedDir)).toEqual(["pkg.tgz"]);
      expect(await readdir(swapBlockedByOs ? workDir : backupDir)).toEqual([]);
    } finally {
      await unlink(workDir).catch(() => undefined);
      await rename(backupDir, workDir).catch(() => undefined);
    }

    // 5. Replaced stage before promotion: neither promoted nor unlinked if swapped at `onStageReady`.
    const stageGuardDir = path.join(realDir, "stage-guard");
    await mkdir(stageGuardDir);
    const guardedTarget = path.join(stageGuardDir, "config.toml");
    await writeFile(guardedTarget, "original\n");
    const expectedStageDir = path.join(stageGuardDir, ".config.toml.tmp-owned");
    const expectedStagePath = path.join(expectedStageDir, "stage");
    await expect(
      atomicWriteFile(guardedTarget, "legit\n", {
        expectedParentRealPath: stageGuardDir,
        stagingSuffix: "owned",
        onStageReady: async () => {
          await unlink(expectedStagePath);
          await writeFile(expectedStagePath, "bystander-replacement\n");
        },
      }),
    ).rejects.toMatchObject({ code: "ELOOP" });
    expect(await readFile(guardedTarget, "utf8")).toBe("original\n");
    expect(await readFile(expectedStagePath, "utf8")).toBe("bystander-replacement\n");
    await unlink(expectedStagePath);
    await rm(expectedStageDir, { recursive: true, force: true });

    // 6. Write+search-only (`0o300`) directory on POSIX still allows atomic write of a known entry.
    if (process.platform !== "win32" && process.getuid?.() !== 0) {
      const wxOnlyDir = path.join(realDir, "wx-only-dir");
      await mkdir(wxOnlyDir);
      await chmod(wxOnlyDir, 0o300);
      try {
        await atomicWriteFile(path.join(wxOnlyDir, "known.txt"), "wx-ok\n", {
          expectedParentRealPath: wxOnlyDir,
        });
      } finally {
        await chmod(wxOnlyDir, 0o755);
      }
      expect(await readFile(path.join(wxOnlyDir, "known.txt"), "utf8")).toBe("wx-ok\n");
    }

    // 7. `atomicWriteStream` exposes an ordinary filesystem `tempPath` (never `/proc/self/fd/...`
    //    or `/.vol/...`) to `writer.tempPath` and `verify(tempPath)` so subprocess validators work.
    let seenWriterTempPath = "";
    let seenVerifyTempPath = "";
    const streamOutPath = path.join(realDir, "stream-external-validator.txt");
    await atomicWriteStream(
      streamOutPath,
      async (writer) => {
        seenWriterTempPath = writer.tempPath;
        await writer.write(Buffer.from("verified-by-external-path\n"));
      },
      {
        expectedParentRealPath: realDir,
        verify: async (tempPath) => {
          seenVerifyTempPath = tempPath;
          expect(await readFile(tempPath, "utf8")).toBe("verified-by-external-path\n");
        },
      },
    );
    expect(seenWriterTempPath).toBe(seenVerifyTempPath);
    expect(seenWriterTempPath.startsWith(realDir)).toBe(true);
    expect(seenWriterTempPath).not.toContain("/proc/self/fd/");
    expect(seenWriterTempPath).not.toContain("/.vol/");
    expect(await readFile(streamOutPath, "utf8")).toBe("verified-by-external-path\n");
  });
});

/**
 * Differential Testing Gate: `gixGitEngine` (Rust gitoxide AsyncTask) vs `gitclGitEngine`
 * (pure-plumbing host Git CLI) under the unified `GitEngine` / `GitRepo` contract.
 *
 * Four layers:
 * 1. Deterministic edge-case & structured GitError.code parity (file streaming, patch, modes,
 *    timezones, empty trees, no-op commits, beforeMoveRef abort, subset extractTree, walkHistory).
 * 2. Twin-repo lockstep seeded fuzzing (configurable via DIFF_SEED / DIFF_STEPS).
 * 3. Single-repo random interleaving (mixed gix <-> gitcl + pack-refs / repack) vs shadow oracle.
 * 4. Hostile host `.gitconfig` matrix (autocrlf, gpgsign, commitEncoding, failing hooks).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  GitCommitFile,
  GitCommitInput,
  GitEngine,
  GitError,
  GitFileMode,
  GitRepo,
} from "@prismshadow/penguin-core/plugin";
import { tryLoadNative } from "../src/binary.js";
import { gixGitEngine } from "../src/git-engine.js";
import { gitclGitEngine } from "@penguinharness/agent-state-gitcl";

const GIT = "git";

function runGitSync(
  gitdir: string,
  args: string[],
): { status: number; stdout: string; stderr: string } {
  const r = spawnSync(GIT, ["--git-dir", gitdir, ...args], {
    windowsHide: true,
    encoding: "utf8",
  });
  return { status: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

async function initBare(gitdir: string): Promise<void> {
  const r = spawnSync(GIT, ["init", "--bare", "--initial-branch=main", gitdir], {
    windowsHide: true,
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`git init failed: ${r.stderr}`);
}

async function readExtractedTree(
  destDir: string,
  files: readonly string[],
): Promise<Record<string, Buffer>> {
  const out: Record<string, Buffer> = {};
  for (const rel of files) {
    out[rel] = await fs.readFile(path.join(destDir, rel));
  }
  return out;
}

/** Deterministic Mulberry32 PRNG for reproducible differential fuzzing. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function expectGitErrorCode(promise: Promise<unknown>, code: string): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught, `expected GitError(${code})`).toBeDefined();
  expect((caught as GitError).code, (caught as Error)?.message).toBe(code);
}

const native = tryLoadNative();

describe("agent-state-gix module exports", () => {
  it("exports gixGitEngine", () => {
    expect(typeof gixGitEngine).toBe("function");
  });
});

describe.skipIf(native === null)("GitEngine differential testing: gix <-> gitcl", () => {
  let gix: GitEngine;
  const gitVer =
    /^git version (\S+)/.exec(
      spawnSync(GIT, ["version"], { encoding: "utf8" }).stdout ?? "",
    )?.[1] ?? "git";
  const gitcl: GitEngine = gitclGitEngine({ program: GIT }, gitVer);

  let root: string;
  let diskFilesDir: string;

  beforeAll(async () => {
    gix = gixGitEngine(native!, native!.engineVersion());
    root = await fs.mkdtemp(path.join(os.tmpdir(), "git-engine-diff-"));
    diskFilesDir = path.join(root, "disk-sources");
    await fs.mkdir(diskFilesDir, { recursive: true });
  });

  afterAll(async () => {
    await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
  });

  async function writeDiskSource(name: string, body: Buffer | string): Promise<string> {
    const abs = path.join(diskFilesDir, name);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, body);
    return abs;
  }

  describe("L1: deterministic parity & structured GitError codes", () => {
    it("direct-to-FS file streaming, bytes, patch, modes, negative timezones, and verbatim messages produce identical SHAs", async () => {
      const gixDir = path.join(root, "l1-gix.git");
      const gitclDir = path.join(root, "l1-gitcl.git");
      await Promise.all([initBare(gixDir), initBare(gitclDir)]);

      const rGix = await gix.open(gixDir);
      const rGitcl = await gitcl.open(gitclDir);
      try {
        expect(await rGix.resolveHead()).toEqual({ ref: "refs/heads/main", commit: null });
        expect(await rGitcl.resolveHead()).toEqual({ ref: "refs/heads/main", commit: null });

        const fAlpha = await writeDiskSource("alpha.txt", "line1\r\nline2\n");
        const fBin = await writeDiskSource("bin.dat", Buffer.from([0x00, 0xff, 0x0d, 0x0a, 0x7f]));
        const fScript = await writeDiskSource("run.sh", "#!/bin/sh\necho ok\n");
        const fEmpty = await writeDiskSource("empty.txt", Buffer.alloc(0));

        // Commit 1: first commit with direct-from-FS files + bytes + 100755 mode + negative half-hour timezone + # comment message
        const c1: GitCommitInput = {
          ref: "refs/heads/main",
          parent: null,
          prefix: "workbenches/demo",
          change: {
            kind: "replace",
            files: [
              { rel: "alpha.txt", source: { kind: "file", path: fAlpha } },
              { rel: "nested/bin.dat", source: { kind: "file", path: fBin } },
              { rel: "bin/run.sh", source: { kind: "file", path: fScript }, mode: "100755" },
              { rel: "empty.txt", source: { kind: "file", path: fEmpty } },
              { rel: "ui.css", source: { kind: "bytes", body: Buffer.from("body{}\n") } },
              {
                rel: "ui/index.html",
                source: { kind: "bytes", body: Buffer.from("<h1>v1</h1>\n") },
              },
              { rel: "ａ.txt", source: { kind: "bytes", body: Buffer.from("fullwidth") } },
              { rel: "\u{1F600}.txt", source: { kind: "bytes", body: Buffer.from("astral") } },
            ],
          },
          message: "initial commit\n\n# keep comment line verbatim\n  indented  \n",
          author: { name: "Ada Lovelace", email: "ada@example.com" },
          committer: { name: "Penguin Server", email: "server@example.com" },
          when: { seconds: 1_700_000_000, offset: -330 }, // -0530
        };

        const [sha1Gix, sha1Gitcl] = await Promise.all([rGix.commit(c1), rGitcl.commit(c1)]);
        expect(sha1Gix).toBe(sha1Gitcl);
        expect(sha1Gix).toMatch(/^[0-9a-f]{40}$/);

        // listTree parity without and with size
        expect(await rGix.listTree(sha1Gix, "workbenches/demo")).toEqual(
          await rGitcl.listTree(sha1Gitcl, "workbenches/demo"),
        );
        const listWithSizeGix = await rGix.listTree(sha1Gix, "workbenches/demo", {
          withSize: true,
        });
        const listWithSizeGitcl = await rGitcl.listTree(sha1Gitcl, "workbenches/demo", {
          withSize: true,
        });
        expect(listWithSizeGix).toEqual(listWithSizeGitcl);
        expect(listWithSizeGix!.find((e) => e.rel === "bin/run.sh")?.mode).toBe("100755");
        expect(listWithSizeGix!.find((e) => e.rel === "empty.txt")?.size).toBe(0);

        // Commit 2: patch mode (remove nested/bin.dat -> prunes empty nested/, update alpha.txt)
        const fAlpha2 = await writeDiskSource("alpha2.txt", "updated\r\n");
        const c2: GitCommitInput = {
          ref: "refs/heads/main",
          parent: sha1Gix,
          prefix: "workbenches/demo",
          change: {
            kind: "patch",
            upsert: [{ rel: "alpha.txt", source: { kind: "file", path: fAlpha2 } }],
            remove: ["nested/bin.dat"],
          },
          message: "patch commit\n",
          author: { name: "Grace Hopper", email: "grace@example.com" },
          committer: { name: "Penguin Server", email: "server@example.com" },
          when: { seconds: 1_700_000_120, offset: 0 },
        };
        const [sha2Gix, sha2Gitcl] = await Promise.all([rGix.commit(c2), rGitcl.commit(c2)]);
        expect(sha2Gix).toBe(sha2Gitcl);

        // Commit 3: no-op commit on existing parent must succeed identically on both
        const c3: GitCommitInput = {
          ref: "refs/heads/main",
          parent: sha2Gix,
          prefix: "workbenches/demo",
          change: { kind: "patch", upsert: [], remove: [] },
          message: "noop commit\n",
          author: { name: "Grace Hopper", email: "grace@example.com" },
          committer: { name: "Penguin Server", email: "server@example.com" },
          when: { seconds: 1_700_000_240, offset: 525 }, // +0845
        };
        const [sha3Gix, sha3Gitcl] = await Promise.all([rGix.commit(c3), rGitcl.commit(c3)]);
        expect(sha3Gix).toBe(sha3Gitcl);

        // walkHistory parity (should only list c2 and c1 because c3 didn't change workbenches/demo tree)
        const histGix = await rGix.walkHistory({
          fromCommit: sha3Gix,
          prefix: "workbenches/demo",
          limit: 50,
          maxWalk: 100,
        });
        const histGitcl = await rGitcl.walkHistory({
          fromCommit: sha3Gitcl,
          prefix: "workbenches/demo",
          limit: 50,
          maxWalk: 100,
        });
        expect(histGix).toEqual(histGitcl);
        expect(histGix.map((h) => h.commit)).toEqual([sha2Gix, sha1Gix]);

        // beforeMoveRef abort: must NOT move ref on either engine
        const abortErr = new Error("directory changed mid-flight");
        const cAbort: GitCommitInput = {
          ...c2,
          parent: sha3Gix,
          message: "aborted\n",
          beforeMoveRef: async () => {
            throw abortErr;
          },
        };
        await expect(rGix.commit(cAbort)).rejects.toThrow("directory changed mid-flight");
        await expect(rGitcl.commit(cAbort)).rejects.toThrow("directory changed mid-flight");
        expect((await rGix.resolveHead()).commit).toBe(sha3Gix);
        expect((await rGitcl.resolveHead()).commit).toBe(sha3Gitcl);

        // Subset extractTree parity (onlyPaths)
        const subGix = path.join(root, "sub-gix");
        const subGitcl = path.join(root, "sub-gitcl");
        const [exGix, exGitcl] = await Promise.all([
          rGix.extractTree({
            commitOid: sha1Gix,
            prefix: "workbenches/demo",
            destDir: subGix,
            onlyPaths: ["alpha.txt", "bin/run.sh", "nested/bin.dat"],
          }),
          rGitcl.extractTree({
            commitOid: sha1Gitcl,
            prefix: "workbenches/demo",
            destDir: subGitcl,
            onlyPaths: ["alpha.txt", "bin/run.sh", "nested/bin.dat"],
          }),
        ]);
        expect(exGix).toEqual(exGitcl);
        expect(await readExtractedTree(subGix, exGix.files)).toEqual(
          await readExtractedTree(subGitcl, exGitcl.files),
        );

        // Structured GitError.code parity
        await expectGitErrorCode(rGix.commit({ ...c1, parent: null }), "CAS_CONFLICT");
        await expectGitErrorCode(rGitcl.commit({ ...c1, parent: null }), "CAS_CONFLICT");
        await expectGitErrorCode(rGix.commit({ ...c2, parent: sha1Gix }), "CAS_CONFLICT");
        await expectGitErrorCode(rGitcl.commit({ ...c2, parent: sha1Gitcl }), "CAS_CONFLICT");
        await expectGitErrorCode(
          rGix.commit({ ...c2, parent: "1".repeat(40) }),
          "PARENT_NOT_FOUND",
        );
        await expectGitErrorCode(
          rGitcl.commit({ ...c2, parent: "1".repeat(40) }),
          "PARENT_NOT_FOUND",
        );
        await expectGitErrorCode(
          rGix.extractTree({ commitOid: sha1Gix, prefix: "workbenches/demo", destDir: subGix }),
          "DEST_NOT_EMPTY",
        );
        await expectGitErrorCode(
          rGitcl.extractTree({
            commitOid: sha1Gitcl,
            prefix: "workbenches/demo",
            destDir: subGitcl,
          }),
          "DEST_NOT_EMPTY",
        );
        await expectGitErrorCode(
          rGix.extractTree({
            commitOid: sha1Gix,
            prefix: "workbenches/demo",
            destDir: path.join(root, "bad-only-gix"),
            onlyPaths: ["../escape.txt"],
          }),
          "INVALID_PATH",
        );
        await expectGitErrorCode(
          rGitcl.extractTree({
            commitOid: sha1Gitcl,
            prefix: "workbenches/demo",
            destDir: path.join(root, "bad-only-gitcl"),
            onlyPaths: ["../escape.txt"],
          }),
          "INVALID_PATH",
        );

        expect(runGitSync(gixDir, ["fsck", "--strict", "--no-dangling"]).status).toBe(0);
        expect(runGitSync(gitclDir, ["fsck", "--strict", "--no-dangling"]).status).toBe(0);
      } finally {
        await Promise.all([rGix.close(), rGitcl.close()]);
      }
    });

    it("resolveHead throws INVALID_REF on detached/corrupt HEAD and empty ref identically on both", async () => {
      for (const [label, eng] of [
        ["gix", gix],
        ["gitcl", gitcl],
      ] as const) {
        const gd = path.join(root, `bad-head-${label}.git`);
        await initBare(gd);
        const repo = await eng.open(gd);
        try {
          await fs.writeFile(path.join(gd, "HEAD"), "0".repeat(40) + "\n");
          await expectGitErrorCode(repo.resolveHead(), "INVALID_REF");

          await fs.writeFile(path.join(gd, "HEAD"), "ref: refs/heads/main\n");
          await fs.writeFile(path.join(gd, "refs", "heads", "main"), "");
          await expectGitErrorCode(repo.resolveHead(), "INVALID_REF");
        } finally {
          await repo.close();
        }
      }
    });
  });

  describe("L2: twin-repo lockstep seeded fuzzing", () => {
    it("remains byte-identical across randomized commits, patches, removals, repacks, and extractions", async () => {
      const seed = Number(process.env.DIFF_SEED ?? 20261128);
      const steps = Number(process.env.DIFF_STEPS ?? 45);
      const rand = mulberry32(seed);

      const gixDir = path.join(root, `fuzz-gix-${seed}.git`);
      const gitclDir = path.join(root, `fuzz-gitcl-${seed}.git`);
      await Promise.all([initBare(gixDir), initBare(gitclDir)]);

      const rGix = await gix.open(gixDir);
      const rGitcl = await gitcl.open(gitclDir);

      const prefixes = ["workbenches/w1", "workbenches/w2", "workbenches/nested/w3"];
      const poolPaths = [
        "package.json",
        "index.ts",
        "ui.css",
        "ui/app.tsx",
        "ui/sub/deep.txt",
        "scripts/run.sh",
        "a-b.txt",
        "a/b.txt",
        "empty.bin",
        "ａ.txt",
        "\u{1F600}.txt",
      ];
      const offsets = [-480, -330, 0, 330, 480];

      let tip: string | null = null;
      let ts = 1_710_000_000;

      try {
        for (let step = 0; step < steps; step++) {
          ts += 1 + Math.floor(rand() * 30);
          const prefix = prefixes[Math.floor(rand() * prefixes.length)]!;
          const offset = offsets[Math.floor(rand() * offsets.length)]!;
          const op = rand();

          if (op < 0.12 && tip !== null) {
            // Pack refs & repack objects on both repos to test packed-refs + packfile deltas
            expect(runGitSync(gixDir, ["pack-refs", "--all"]).status).toBe(0);
            expect(runGitSync(gitclDir, ["pack-refs", "--all"]).status).toBe(0);
            expect(runGitSync(gixDir, ["repack", "-adq"]).status).toBe(0);
            expect(runGitSync(gitclDir, ["repack", "-adq"]).status).toBe(0);
            expect(await rGix.resolveHead()).toEqual(await rGitcl.resolveHead());
            continue;
          }

          if (op < 0.2 && tip !== null) {
            // Stale CAS check
            const badParent = "a".repeat(40);
            const staleInput: GitCommitInput = {
              ref: "refs/heads/main",
              parent: badParent,
              prefix,
              change: { kind: "replace", files: null },
              message: `stale ${step}\n`,
              author: { name: "Fuzz", email: "fuzz@example.com" },
              committer: { name: "Fuzz", email: "fuzz@example.com" },
              when: { seconds: ts, offset },
            };
            await expectGitErrorCode(rGix.commit(staleInput), "PARENT_NOT_FOUND");
            await expectGitErrorCode(rGitcl.commit(staleInput), "PARENT_NOT_FOUND");
            continue;
          }

          let change: GitCommitInput["change"];
          if (op < 0.35) {
            // Subtree removal
            change = { kind: "replace", files: null };
          } else if (op < 0.65 && tip !== null) {
            // Patch mode
            const upsertCount = Math.floor(rand() * 4);
            const removeCount = Math.floor(rand() * 3);
            const upsert: GitCommitFile[] = [];
            const chosen = new Set<string>();
            for (let i = 0; i < upsertCount; i++) {
              const rel = poolPaths[Math.floor(rand() * poolPaths.length)]!;
              if (chosen.has(rel)) continue;
              chosen.add(rel);
              const mode: GitFileMode = rel.endsWith(".sh") ? "100755" : "100644";
              const payload =
                rel === "empty.bin"
                  ? Buffer.alloc(0)
                  : Buffer.from(`step=${step}\r\nrel=${rel}\nrand=${rand()}\n`);
              if (rand() < 0.5) {
                const filePath = await writeDiskSource(`fuzz-${seed}-${step}-${i}.dat`, payload);
                upsert.push({ rel, source: { kind: "file", path: filePath }, mode });
              } else {
                upsert.push({ rel, source: { kind: "bytes", body: payload }, mode });
              }
            }
            const remove: string[] = [];
            for (let i = 0; i < removeCount; i++) {
              const rel = poolPaths[Math.floor(rand() * poolPaths.length)]!;
              if (!chosen.has(rel) && !remove.includes(rel)) remove.push(rel);
            }
            change = { kind: "patch", upsert, remove };
          } else {
            // Replace mode
            const count = 1 + Math.floor(rand() * 5);
            const files: GitCommitFile[] = [];
            const seen = new Set<string>();
            for (let i = 0; i < count; i++) {
              const rel = poolPaths[Math.floor(rand() * poolPaths.length)]!;
              if (seen.has(rel)) continue;
              seen.add(rel);
              const mode: GitFileMode = rel.endsWith(".sh") ? "100755" : "100644";
              const payload =
                rel === "empty.bin"
                  ? Buffer.alloc(0)
                  : Buffer.from([0x00, step & 0xff, 0x0d, 0x0a, ...Buffer.from(`s${step}:${rel}`)]);
              if (rand() < 0.6) {
                const filePath = await writeDiskSource(`rep-${seed}-${step}-${i}.dat`, payload);
                files.push({ rel, source: { kind: "file", path: filePath }, mode });
              } else {
                files.push({ rel, source: { kind: "bytes", body: payload }, mode });
              }
            }
            change = { kind: "replace", files };
          }

          const input: GitCommitInput = {
            ref: "refs/heads/main",
            parent: tip,
            prefix,
            change,
            message: `fuzz step ${step} (seed ${seed})\n# verbatim\n`,
            author: { name: "Fuzzer", email: "fuzz@example.com" },
            committer: { name: "Penguin", email: "penguin@example.com" },
            when: { seconds: ts, offset },
          };

          const [shaGix, shaGitcl] = await Promise.all([rGix.commit(input), rGitcl.commit(input)]);
          expect(shaGix, `SHA mismatch at seed=${seed} step=${step}`).toBe(shaGitcl);
          tip = shaGix;

          // Verify listTree & walkHistory parity
          const [ltGix, ltGitcl] = await Promise.all([
            rGix.listTree(tip, prefix, { withSize: step % 2 === 0 }),
            rGitcl.listTree(tip, prefix, { withSize: step % 2 === 0 }),
          ]);
          expect(ltGix, `listTree mismatch at seed=${seed} step=${step}`).toEqual(ltGitcl);

          const [whGix, whGitcl] = await Promise.all([
            rGix.walkHistory({ fromCommit: tip, prefix, limit: 10, maxWalk: 50 }),
            rGitcl.walkHistory({ fromCommit: tip, prefix, limit: 10, maxWalk: 50 }),
          ]);
          expect(whGix, `walkHistory mismatch at seed=${seed} step=${step}`).toEqual(whGitcl);

          // Periodically verify extractTree byte-for-byte parity
          if (step % 7 === 0 && ltGix !== null && ltGix.length > 0) {
            const exDirGix = path.join(root, `ex-gix-${seed}-${step}`);
            const exDirGitcl = path.join(root, `ex-gitcl-${seed}-${step}`);
            const onlyPaths =
              ltGix.length > 2 ? [ltGix[0]!.rel, ltGix[ltGix.length - 1]!.rel] : undefined;
            const [resGix, resGitcl] = await Promise.all([
              rGix.extractTree({ commitOid: tip, prefix, destDir: exDirGix, onlyPaths }),
              rGitcl.extractTree({ commitOid: tip, prefix, destDir: exDirGitcl, onlyPaths }),
            ]);
            expect(resGix).toEqual(resGitcl);
            expect(await readExtractedTree(exDirGix, resGix.files)).toEqual(
              await readExtractedTree(exDirGitcl, resGitcl.files),
            );
          }
        }

        expect(runGitSync(gixDir, ["fsck", "--strict", "--no-dangling"]).status).toBe(0);
        expect(runGitSync(gitclDir, ["fsck", "--strict", "--no-dangling"]).status).toBe(0);
      } finally {
        await Promise.all([rGix.close(), rGitcl.close()]);
      }
    });
  });

  describe("L3: single-repo random interleaving vs shadow oracle", () => {
    it("mixed gix <-> gitcl writes on one repo produce the exact same HEAD SHA as a single-engine oracle", async () => {
      const rand = mulberry32(991122);
      const mixedDir = path.join(root, "mixed.git");
      const oracleDir = path.join(root, "oracle.git");
      await Promise.all([initBare(mixedDir), initBare(oracleDir)]);

      const mGix = await gix.open(mixedDir);
      const mGitcl = await gitcl.open(mixedDir);
      const oracle = await gix.open(oracleDir);

      let tip: string | null = null;
      let ts = 1_720_000_000;
      try {
        for (let step = 0; step < 30; step++) {
          ts += 5;
          const useGix = rand() < 0.5;
          const writer: GitRepo = useGix ? mGix : mGitcl;
          const reader: GitRepo = useGix ? mGitcl : mGix;
          const prefix = step % 2 === 0 ? "workbenches/a" : "workbenches/b";

          const fPath = await writeDiskSource(`mix-${step}.txt`, `mixed step ${step}\r\n`);
          const input: GitCommitInput = {
            ref: "refs/heads/main",
            parent: tip,
            prefix,
            change:
              step % 6 === 5
                ? { kind: "replace", files: null }
                : {
                    kind: "replace",
                    files: [
                      { rel: "main.txt", source: { kind: "file", path: fPath } },
                      {
                        rel: `f${step % 3}.txt`,
                        source: { kind: "bytes", body: Buffer.from(`v${step}`) },
                      },
                    ],
                  },
            message: `interleave ${step}\n`,
            author: { name: "Mix", email: "mix@example.com" },
            committer: { name: "Mix", email: "mix@example.com" },
            when: { seconds: ts, offset: 480 },
          };

          const [mixedSha, oracleSha] = await Promise.all([
            writer.commit(input),
            oracle.commit(input),
          ]);
          expect(mixedSha).toBe(oracleSha);
          tip = mixedSha;

          if (step % 5 === 0) {
            expect(runGitSync(mixedDir, ["pack-refs", "--all"]).status).toBe(0);
            expect(runGitSync(mixedDir, ["repack", "-adq"]).status).toBe(0);
          }

          // Opposite engine immediately reads what the writer just committed
          expect((await reader.resolveHead()).commit).toBe(tip);
          expect(await reader.listTree(tip, prefix, { withSize: true })).toEqual(
            await oracle.listTree(tip, prefix, { withSize: true }),
          );
          expect(
            await reader.walkHistory({ fromCommit: tip, prefix, limit: 20, maxWalk: 50 }),
          ).toEqual(await oracle.walkHistory({ fromCommit: tip, prefix, limit: 20, maxWalk: 50 }));
        }

        expect(runGitSync(mixedDir, ["fsck", "--strict"]).status).toBe(0);
      } finally {
        await Promise.all([mGix.close(), mGitcl.close(), oracle.close()]);
      }
    });
  });

  describe("L4: hostile host .gitconfig matrix", () => {
    it("gitcl stays byte-identical to gix despite poisoned HOME/.gitconfig and failing hooks", async () => {
      const poisonedHome = path.join(root, "poisoned-home");
      const hooksDir = path.join(poisonedHome, "hooks");
      await fs.mkdir(hooksDir, { recursive: true });
      const badHook = path.join(hooksDir, "pre-commit");
      await fs.writeFile(badHook, "#!/bin/sh\necho SHOULD_NOT_RUN >&2\nexit 1\n", { mode: 0o755 });
      const poisonedConfig = path.join(poisonedHome, ".gitconfig");
      await fs.writeFile(
        poisonedConfig,
        [
          "[core]",
          "\tautocrlf = true",
          "\tsafecrlf = true",
          `\thooksPath = ${hooksDir}`,
          "[commit]",
          "\tgpgsign = true",
          "[i18n]",
          "\tcommitEncoding = ISO-8859-1",
          "[init]",
          "\tdefaultObjectFormat = sha256",
          "",
        ].join("\n"),
      );

      const gixDir = path.join(root, "hostile-gix.git");
      const gitclDir = path.join(root, "hostile-gitcl.git");
      await Promise.all([initBare(gixDir), initBare(gitclDir)]);

      const prevHome = process.env.HOME;
      const prevGlobal = process.env.GIT_CONFIG_GLOBAL;
      process.env.HOME = poisonedHome;
      process.env.GIT_CONFIG_GLOBAL = poisonedConfig;
      try {
        const rGix = await gix.open(gixDir);
        const rGitcl = await gitcl.open(gitclDir);
        try {
          const crlfFile = await writeDiskSource("crlf.txt", "hello\r\nworld\r\n");
          const input: GitCommitInput = {
            ref: "refs/heads/main",
            parent: null,
            prefix: "workbenches/hostile",
            change: {
              kind: "replace",
              files: [{ rel: "crlf.txt", source: { kind: "file", path: crlfFile } }],
            },
            message: "hostile env test\n# comment\n",
            author: { name: "Test", email: "test@example.com" },
            committer: { name: "Test", email: "test@example.com" },
            when: { seconds: 1_730_000_000, offset: 480 },
          };
          const [shaGix, shaGitcl] = await Promise.all([rGix.commit(input), rGitcl.commit(input)]);
          expect(shaGix).toBe(shaGitcl);
        } finally {
          await Promise.all([rGix.close(), rGitcl.close()]);
        }
      } finally {
        if (prevHome === undefined) delete process.env.HOME;
        else process.env.HOME = prevHome;
        if (prevGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
        else process.env.GIT_CONFIG_GLOBAL = prevGlobal;
      }
    });

    it("small and boundary Unix timestamps (@0, @1, @2, @526, @99999999) produce identical SHAs across gix and gitcl", async () => {
      const gixDir = path.join(root, "ts-gix.git");
      const gitclDir = path.join(root, "ts-gitcl.git");
      await Promise.all([initBare(gixDir), initBare(gitclDir)]);

      const rGix = await gix.open(gixDir);
      const rGitcl = await gitcl.open(gitclDir);
      try {
        const file = await writeDiskSource("ts.txt", "timestamp regression\n");
        const cases = [
          { seconds: 0, offset: 0 },
          { seconds: 1, offset: 480 },
          { seconds: 2, offset: -330 },
          { seconds: 526, offset: 525 },
          { seconds: 99_999_999, offset: -720 },
          { seconds: 100_000_000, offset: 840 },
        ];
        let parent: string | null = null;
        for (const when of cases) {
          const input: GitCommitInput = {
            ref: "refs/heads/main",
            parent,
            prefix: "workbenches/ts",
            change: {
              kind: "replace",
              files: [{ rel: "ts.txt", source: { kind: "file", path: file } }],
            },
            message: `ts ${when.seconds} ${when.offset}\n`,
            author: { name: "Test", email: "test@example.com" },
            committer: { name: "Test", email: "test@example.com" },
            when,
          };
          const [shaGix, shaGitcl] = await Promise.all([rGix.commit(input), rGitcl.commit(input)]);
          expect(shaGix).toBe(shaGitcl);
          parent = shaGix;
        }
      } finally {
        await Promise.all([rGix.close(), rGitcl.close()]);
      }
    });

    it("graft preserves exact subtree OID and 100755 modes across gix and gitcl (R7 #13)", async () => {
      const gixDir = path.join(root, "graft-gix.git");
      const gitclDir = path.join(root, "graft-gitcl.git");
      await Promise.all([initBare(gixDir), initBare(gitclDir)]);

      const rGix = await gix.open(gixDir);
      const rGitcl = await gitcl.open(gitclDir);
      try {
        const script = await writeDiskSource("run.sh", "#!/bin/sh\necho hi\n");
        const doc = await writeDiskSource("note.txt", "v2\n");
        const c1Input: GitCommitInput = {
          ref: "refs/heads/main",
          parent: null,
          prefix: "workbenches/app",
          change: {
            kind: "replace",
            files: [{ rel: "bin/run.sh", source: { kind: "file", path: script }, mode: "100755" }],
          },
          message: "v1 executable\n",
          author: { name: "Test", email: "test@example.com" },
          committer: { name: "Test", email: "test@example.com" },
          when: { seconds: 1700000100, offset: 0 },
        };
        const [c1Gix, c1Gitcl] = await Promise.all([rGix.commit(c1Input), rGitcl.commit(c1Input)]);
        expect(c1Gix).toBe(c1Gitcl);
        const h1 = await rGix.walkHistory({
          fromCommit: c1Gix,
          prefix: "workbenches/app",
          limit: 1,
          maxWalk: 1,
        });
        const origSubtree = h1[0]!.tree;

        const c2Input: GitCommitInput = {
          ...c1Input,
          parent: c1Gix,
          change: {
            kind: "replace",
            files: [{ rel: "note.txt", source: { kind: "file", path: doc }, mode: "100644" }],
          },
          message: "v2 overwrite\n",
          when: { seconds: 1700000200, offset: 0 },
        };
        const [c2Gix, c2Gitcl] = await Promise.all([rGix.commit(c2Input), rGitcl.commit(c2Input)]);
        expect(c2Gix).toBe(c2Gitcl);

        const c3Input: GitCommitInput = {
          ...c1Input,
          parent: c2Gix,
          change: { kind: "graft", tree: origSubtree },
          message: "v3 graft back\n",
          when: { seconds: 1700000300, offset: 0 },
        };
        const [c3Gix, c3Gitcl] = await Promise.all([rGix.commit(c3Input), rGitcl.commit(c3Input)]);
        expect(c3Gix).toBe(c3Gitcl);
        const [lGix, lGitcl] = await Promise.all([
          rGix.listTree(c3Gix, "workbenches/app"),
          rGitcl.listTree(c3Gitcl, "workbenches/app"),
        ]);
        expect(lGix).toEqual([{ rel: "bin/run.sh", mode: "100755", oid: expect.any(String) }]);
        expect(lGitcl).toEqual(lGix);

        // Grafting tree: null removes the subtree and prunes empty ancestors identically.
        const c4Input: GitCommitInput = {
          ...c1Input,
          parent: c3Gix,
          change: { kind: "graft", tree: null },
          message: "v4 graft delete\n",
          when: { seconds: 1700000400, offset: 0 },
        };
        const [c4Gix, c4Gitcl] = await Promise.all([rGix.commit(c4Input), rGitcl.commit(c4Input)]);
        expect(c4Gix).toBe(c4Gitcl);
        expect(await rGix.listTree(c4Gix, "")).toEqual([]);
        expect(await rGitcl.listTree(c4Gitcl, "")).toEqual([]);

        // Grafting under a tracked ancestor file fails with INVALID_PATH on both engines.
        const c5FileInput: GitCommitInput = {
          ...c1Input,
          parent: c4Gix,
          prefix: "",
          change: {
            kind: "replace",
            files: [{ rel: "workbenches", source: { kind: "file", path: doc }, mode: "100644" }],
          },
          message: "v5 blocker file\n",
          when: { seconds: 1700000500, offset: 0 },
        };
        const [c5Gix, c5Gitcl] = await Promise.all([
          rGix.commit(c5FileInput),
          rGitcl.commit(c5FileInput),
        ]);
        expect(c5Gix).toBe(c5Gitcl);
        const badGraft: GitCommitInput = {
          ...c1Input,
          parent: c5Gix,
          prefix: "workbenches/app",
          change: { kind: "graft", tree: origSubtree },
          message: "v6 blocked graft\n",
          when: { seconds: 1700000600, offset: 0 },
        };
        await expect(rGix.commit(badGraft)).rejects.toMatchObject({ code: "INVALID_PATH" });
        await expect(rGitcl.commit(badGraft)).rejects.toMatchObject({ code: "INVALID_PATH" });
      } finally {
        await Promise.all([rGix.close(), rGitcl.close()]);
      }
    });

    it("rejects high-bit / trailing-garbage loose ref bytes, invalid refnames pre-hook, and reftable repos (R7 #22/#23/#25/#28)", async () => {
      const gixDir = path.join(root, "strict-gix.git");
      const gitclDir = path.join(root, "strict-gitcl.git");
      await Promise.all([initBare(gixDir), initBare(gitclDir)]);

      const rGix = await gix.open(gixDir);
      const rGitcl = await gitcl.open(gitclDir);
      try {
        // #25: invalid refname rejected BEFORE beforeMoveRef hook runs
        let hookCalled = 0;
        const badRefInput: GitCommitInput = {
          ref: "refs/heads/bad.lock",
          parent: null,
          prefix: "workbenches/x",
          change: { kind: "replace", files: [] },
          message: "bad ref\n",
          author: { name: "Test", email: "test@example.com" },
          committer: { name: "Test", email: "test@example.com" },
          when: { seconds: 1700000400, offset: 0 },
          beforeMoveRef: async () => {
            hookCalled += 1;
          },
        };
        await expect(rGix.commit(badRefInput)).rejects.toMatchObject({ code: "INVALID_REF" });
        await expect(rGitcl.commit(badRefInput)).rejects.toMatchObject({ code: "INVALID_REF" });
        expect(hookCalled).toBe(0);

        // #28: loose namespace conflict returns CAS_CONFLICT
        const baseInput: GitCommitInput = {
          ...badRefInput,
          ref: "refs/heads/topic",
          beforeMoveRef: undefined,
        };
        const [tGix, tGitcl] = await Promise.all([
          rGix.commit(baseInput),
          rGitcl.commit(baseInput),
        ]);
        expect(tGix).toBe(tGitcl);
        const childInput: GitCommitInput = { ...baseInput, ref: "refs/heads/topic/child" };
        await expect(rGix.commit(childInput)).rejects.toMatchObject({ code: "CAS_CONFLICT" });
        await expect(rGitcl.commit(childInput)).rejects.toMatchObject({ code: "CAS_CONFLICT" });

        // #22: corrupt high-bit byte in loose ref must fail (never alias ASCII hex)
        const corruptBytes = Buffer.from(`${tGix}!\n`, "latin1");
        corruptBytes[0] = corruptBytes[0]! | 0x80;
        await Promise.all([
          fs.writeFile(path.join(gixDir, "refs/heads/topic"), corruptBytes),
          fs.writeFile(path.join(gitclDir, "refs/heads/topic"), corruptBytes),
        ]);
        const nextInput: GitCommitInput = { ...baseInput, parent: tGix, message: "should fail\n" };
        await expect(rGix.commit(nextInput)).rejects.toMatchObject({ code: "CAS_CONFLICT" });
        await expect(rGitcl.commit(nextInput)).rejects.toMatchObject({ code: "CAS_CONFLICT" });

        // #29: >4 MiB commit message is drained cleanly by walkHistory
        const bigMsg = `${"a".repeat(4 * 1024 * 1024 + 1024)}\n`;
        const bigInput: GitCommitInput = {
          ...baseInput,
          ref: "refs/heads/bigmsg",
          parent: null,
          message: bigMsg,
        };
        const [b1Gix, b1Gitcl] = await Promise.all([
          rGix.commit(bigInput),
          rGitcl.commit(bigInput),
        ]);
        expect(b1Gix).toBe(b1Gitcl);
        const b2Input: GitCommitInput = {
          ...bigInput,
          parent: b1Gix,
          change: {
            kind: "replace",
            files: [{ rel: "f.txt", source: { kind: "bytes", body: Buffer.from("ok") } }],
          },
          message: "small tip\n",
        };
        const [b2Gix, b2Gitcl] = await Promise.all([rGix.commit(b2Input), rGitcl.commit(b2Input)]);
        expect(b2Gix).toBe(b2Gitcl);
        const [wGix, wGitcl] = await Promise.all([
          rGix.walkHistory({ fromCommit: b2Gix, prefix: "workbenches/x", limit: 1, maxWalk: 1 }),
          rGitcl.walkHistory({
            fromCommit: b2Gitcl,
            prefix: "workbenches/x",
            limit: 1,
            maxWalk: 1,
          }),
        ]);
        expect(wGitcl).toEqual(wGix);
      } finally {
        await Promise.all([rGix.close(), rGitcl.close()]);
      }

      // #23: reftable repo rejected at open()
      const reftableDir = path.join(root, "reftable-test.git");
      await initBare(reftableDir);
      await fs.writeFile(
        path.join(reftableDir, "config"),
        "[core]\n\trepositoryformatversion = 1\n\tbare = true\n[extensions]\n\trefStorage = reftable\n",
      );
      await expect(gitcl.open(reftableDir)).rejects.toMatchObject({ code: "IO_ERROR" });

      // R7 Minor #18: directory containing only HEAD (not a valid bare repo) rejected at open() identically,
      // while a minimal bare repo (objects/, refs/heads/, HEAD, no config) opens cleanly on both.
      const notBareDir = path.join(root, "not-bare-only-head");
      await fs.mkdir(notBareDir, { recursive: true });
      await fs.writeFile(path.join(notBareDir, "HEAD"), "ref: refs/heads/main\n");
      await expect(gix.open(notBareDir)).rejects.toMatchObject({ code: "IO_ERROR" });
      await expect(gitcl.open(notBareDir)).rejects.toMatchObject({ code: "IO_ERROR" });

      const minimalBareDir = path.join(root, "minimal-bare-no-config.git");
      await fs.mkdir(path.join(minimalBareDir, "objects"), { recursive: true });
      await fs.mkdir(path.join(minimalBareDir, "refs/heads"), { recursive: true });
      await fs.writeFile(path.join(minimalBareDir, "HEAD"), "ref: refs/heads/main\n");
      const [mGix, mGitcl] = await Promise.all([
        gix.open(minimalBareDir),
        gitcl.open(minimalBareDir),
      ]);
      try {
        expect(await mGix.resolveHead()).toEqual({ ref: "refs/heads/main", commit: null });
        expect(await mGitcl.resolveHead()).toEqual({ ref: "refs/heads/main", commit: null });
      } finally {
        await Promise.all([mGix.close(), mGitcl.close()]);
      }

      // R7 Minor #19: existing blob OID passed as commit parent or walkHistory start throws INVALID_OID identically
      const parityGixDir = path.join(root, "parity-err-gix.git");
      const parityGitclDir = path.join(root, "parity-err-gitcl.git");
      await Promise.all([initBare(parityGixDir), initBare(parityGitclDir)]);
      const [pGix, pGitcl] = await Promise.all([
        gix.open(parityGixDir),
        gitcl.open(parityGitclDir),
      ]);
      try {
        const initIn: GitCommitInput = {
          ref: "refs/heads/main",
          parent: null,
          prefix: "wb",
          change: {
            kind: "replace",
            files: [{ rel: "a.txt", source: { kind: "bytes", body: Buffer.from("blob-body") } }],
          },
          message: "seed\n",
          author: { name: "Test", email: "test@example.com" },
          committer: { name: "Test", email: "test@example.com" },
          when: { seconds: 1700000000, offset: 0 },
        };
        const [cGix, cGitcl] = await Promise.all([pGix.commit(initIn), pGitcl.commit(initIn)]);
        const [lGix, lGitcl] = await Promise.all([
          pGix.listTree(cGix, "wb"),
          pGitcl.listTree(cGitcl, "wb"),
        ]);
        const blobOid = lGix![0]!.oid;
        expect(lGitcl![0]!.oid).toBe(blobOid);

        await expect(pGix.commit({ ...initIn, parent: blobOid })).rejects.toMatchObject({
          code: "INVALID_OID",
        });
        await expect(pGitcl.commit({ ...initIn, parent: blobOid })).rejects.toMatchObject({
          code: "INVALID_OID",
        });

        await expect(
          pGix.walkHistory({ fromCommit: blobOid, prefix: "wb", limit: 10, maxWalk: 10 }),
        ).rejects.toMatchObject({ code: "INVALID_OID" });
        await expect(
          pGitcl.walkHistory({ fromCommit: blobOid, prefix: "wb", limit: 10, maxWalk: 10 }),
        ).rejects.toMatchObject({ code: "INVALID_OID" });

        // R9 Plugin Minor #2: corrupt parent commit root tree is rejected identically on whole-root replace
        const badTreeCommit = await pGix.commit({
          ...initIn,
          ref: "refs/heads/badparent",
          parent: null,
        });
        const badTreeCommitGitcl = await pGitcl.commit({
          ...initIn,
          ref: "refs/heads/badparent",
          parent: null,
        });
        // Remove the root tree object from loose objects in both repos to simulate missing parent tree
        for (const [repoDir, cid, engineHandle] of [
          [parityGixDir, badTreeCommit, pGix],
          [parityGitclDir, badTreeCommitGitcl, pGitcl],
        ] as const) {
          const rows = await engineHandle.walkHistory({
            fromCommit: cid,
            prefix: "",
            limit: 1,
            maxWalk: 1,
          });
          const rootTree = rows[0]!.tree;
          await fs.rm(path.join(repoDir, "objects", rootTree.slice(0, 2), rootTree.slice(2)), {
            force: true,
          });
          await expect(
            engineHandle.commit({
              ...initIn,
              ref: "refs/heads/badparent",
              parent: cid,
              prefix: "",
            }),
          ).rejects.toMatchObject({ code: "REPO_CORRUPT" });
        }
      } finally {
        await Promise.all([pGix.close(), pGitcl.close()]);
      }

      // R10 Plugin Major #4 / Minor #3: valid linked-worktree commondir pointing to a REAL bare repo is rejected
      const realCommonDir = path.join(root, "real-common.git");
      await initBare(realCommonDir);
      const splitDir = path.join(root, "split-worktree.git");
      await initBare(splitDir);
      await fs.writeFile(path.join(splitDir, "commondir"), "../real-common.git\n");
      await expect(gix.open(splitDir)).rejects.toMatchObject({ code: "IO_ERROR" });
      await expect(gitcl.open(splitDir)).rejects.toMatchObject({ code: "IO_ERROR" });

      // R10 Plugin Major #8: nested `<gitdir>/.git` repo does not hijack opening bare `<gitdir>`
      const outerBare = path.join(root, "outer-bare.git");
      await initBare(outerBare);
      await initBare(path.join(outerBare, ".git"));
      const outerGix = await gix.open(outerBare);
      const outerGitcl = await gitcl.open(outerBare);
      try {
        const oc = await outerGix.commit({
          ref: "refs/heads/main",
          parent: null,
          prefix: "wb",
          change: {
            kind: "replace",
            files: [{ rel: "a.txt", source: { kind: "bytes", body: Buffer.from("outer") } }],
          },
          message: "outer\n",
          author: { name: "Test", email: "test@example.com" },
          committer: { name: "Test", email: "test@example.com" },
          when: { seconds: 1700000002, offset: 0 },
        });
        expect((await outerGitcl.resolveHead()).commit).toBe(oc);
      } finally {
        await Promise.all([outerGix.close(), outerGitcl.close()]);
      }

      // R10 Plugin Major #2 / Minor #3: `.git` inode-bound lock allows valid `.penguin-extract.lock/notes`
      // trees AND enforces synchronized cross-engine mutual exclusion on an empty destination
      const exRepoDir = path.join(root, "extract-lock.git");
      await initBare(exRepoDir);
      const exGix = await gix.open(exRepoDir);
      const exGitcl = await gitcl.open(exRepoDir);
      try {
        const c1 = await exGix.commit({
          ref: "refs/heads/main",
          parent: null,
          prefix: "wb",
          change: {
            kind: "replace",
            files: [
              { rel: "hi.txt", source: { kind: "bytes", body: Buffer.from("hello") } },
              {
                rel: ".penguin-extract.lock/notes",
                source: { kind: "bytes", body: Buffer.from("valid-tree-entry") },
              },
            ],
          },
          message: "hi\n",
          author: { name: "Test", email: "test@example.com" },
          committer: { name: "Test", email: "test@example.com" },
          when: { seconds: 1700000001, offset: 0 },
        });
        const dest1 = path.join(root, "ex-dest-1");
        const dest2 = path.join(root, "ex-dest-2");
        await exGix.extractTree({ commitOid: c1, prefix: "wb", destDir: dest1 });
        await exGitcl.extractTree({ commitOid: c1, prefix: "wb", destDir: dest2 });
        expect((await fs.readdir(dest1)).sort()).toEqual([".penguin-extract.lock", "hi.txt"]);
        expect((await fs.readdir(dest2)).sort()).toEqual([".penguin-extract.lock", "hi.txt"]);
        // Synchronized cross-engine contention on the exact same empty destination: exactly one succeeds
        const raceDest = path.join(root, "ex-race");
        await fs.mkdir(raceDest, { recursive: true });
        const raceRes = await Promise.allSettled([
          exGix.extractTree({ commitOid: c1, prefix: "wb", destDir: raceDest }),
          exGitcl.extractTree({ commitOid: c1, prefix: "wb", destDir: raceDest }),
        ]);
        const fulfilled = raceRes.filter((r) => r.status === "fulfilled");
        const rejected = raceRes.filter((r) => r.status === "rejected");
        expect(fulfilled.length).toBe(1);
        expect(rejected.length).toBe(1);
        expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
          code: "DEST_NOT_EMPTY",
        });
      } finally {
        await Promise.all([exGix.close(), exGitcl.close()]);
      }
    });
  });
});

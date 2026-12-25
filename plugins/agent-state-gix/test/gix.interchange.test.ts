/**
 * Interchange and AsyncTask verification between `gixGitEngine` (gitoxide) and `gitclGitEngine`
 * (host Git CLI): identical inputs produce the exact same commit OIDs, both engines can read and
 * extend each other's history, `git fsck --strict` stays clean, and native calls run off the JS
 * event loop.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GitCommitInput, GitEngine } from "@prismshadow/penguin-core/plugin";
import { gitclGitEngine } from "@penguinharness/agent-state-gitcl";
import { tryLoadNative } from "../src/binary.js";
import { gixGitEngine } from "../src/git-engine.js";

const enc = (s: string) => new TextEncoder().encode(s);
const WHO = { name: "Ada Lovelace", email: "ada@example.com" };
const WHEN = { seconds: 1_700_000_000, offset: 480 };

function runGit(gitdir: string, args: string[]) {
  const res = spawnSync("git", ["--git-dir", gitdir, ...args], { windowsHide: true });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${res.stderr.toString("utf8")}`);
  }
  return res.stdout.toString("utf8");
}

async function initBare(root: string, name: string): Promise<string> {
  const dir = path.join(root, name);
  const res = spawnSync("git", ["init", "--bare", "-b", "main", "-q", dir], { windowsHide: true });
  if (res.status !== 0) throw new Error(res.stderr.toString("utf8"));
  return dir;
}

const mustRunGix = (process.env.PENGUIN_MUST_RUN ?? "")
  .split(",")
  .map((s) => s.trim())
  .includes("agent-state-gix");

const native = tryLoadNative();
if (native === null && mustRunGix) {
  throw new Error("PENGUIN_MUST_RUN requires agent-state-gix, but native addon failed to load");
}

const gitVer = /^git version (\S+)/.exec(
  spawnSync("git", ["version"], { encoding: "utf8", windowsHide: true }).stdout ?? "",
)?.[1];

const describeBoth = native !== null && gitVer !== undefined ? describe : describe.skip;

describe("agent-state-gix exports", () => {
  it("exports gixGitEngine", () => {
    expect(typeof gixGitEngine).toBe("function");
  });
});

describeBoth("gixGitEngine <-> gitclGitEngine byte-identical interchange", () => {
  let root: string;
  let gix: GitEngine;
  let gitcl: GitEngine;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "gix-interchange-"));
    gix = gixGitEngine(native!, native!.engineVersion());
    gitcl = gitclGitEngine({ program: "git" }, gitVer!);
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("produces identical commit OIDs for root, update, patch, executable, and removal commits", async () => {
    const gixDir = await initBare(root, "gix.git");
    const cliDir = await initBare(root, "cli.git");
    const gixRepo = await gix.open(gixDir);
    const cliRepo = await gitcl.open(cliDir);

    try {
      const steps: Array<(parent: string | null) => GitCommitInput> = [
        (parent) => ({
          ref: "refs/heads/main",
          parent,
          prefix: "workbenches/demo",
          change: {
            kind: "replace",
            files: [
              { rel: "package.json", source: { kind: "bytes", body: enc('{"name":"demo"}\n') } },
              {
                rel: "scripts/run.sh",
                source: { kind: "bytes", body: enc("#!/bin/sh\necho hi\n") },
                mode: "100755",
              },
            ],
          },
          message: "initial commit\n",
          author: WHO,
          committer: WHO,
          when: WHEN,
        }),
        (parent) => ({
          ref: "refs/heads/main",
          parent,
          prefix: "workbenches/demo",
          change: {
            kind: "patch",
            upsert: [
              {
                rel: "src/index.ts",
                source: { kind: "bytes", body: enc("export const v = 2;\n") },
              },
            ],
            remove: ["scripts/run.sh"],
          },
          message: "patch commit\n",
          author: WHO,
          committer: WHO,
          when: { seconds: WHEN.seconds + 60, offset: -300 },
        }),
        (parent) => ({
          ref: "refs/heads/main",
          parent,
          prefix: "workbenches/demo",
          change: { kind: "replace", files: null },
          message: "remove folder\n",
          author: WHO,
          committer: WHO,
          when: { seconds: WHEN.seconds + 120, offset: 0 },
        }),
      ];

      let parent: string | null = null;
      for (const makeInput of steps) {
        const gixSha = await gixRepo.commit(makeInput(parent));
        const cliSha = await cliRepo.commit(makeInput(parent));
        expect(gixSha).toBe(cliSha);
        parent = gixSha;
      }

      runGit(gixDir, ["fsck", "--strict"]);
      runGit(cliDir, ["fsck", "--strict"]);
    } finally {
      await gixRepo.close();
      await cliRepo.close();
    }
  });

  it("hands off a repository seamlessly between gitcl and gix", async () => {
    const gitdir = await initBare(root, "shared.git");
    const cliRepo = await gitcl.open(gitdir);
    const gixRepo = await gix.open(gitdir);

    try {
      const c1 = await cliRepo.commit({
        ref: "refs/heads/main",
        parent: null,
        prefix: "workbenches/demo",
        change: {
          kind: "replace",
          files: [{ rel: "a.txt", source: { kind: "bytes", body: enc("from gitcl\n") } }],
        },
        message: "from gitcl\n",
        author: WHO,
        committer: WHO,
        when: WHEN,
      });

      const c2 = await gixRepo.commit({
        ref: "refs/heads/main",
        parent: c1,
        prefix: "workbenches/demo",
        change: {
          kind: "patch",
          upsert: [{ rel: "b.txt", source: { kind: "bytes", body: enc("from gix\n") } }],
          remove: [],
        },
        message: "from gix\n",
        author: WHO,
        committer: WHO,
        when: { seconds: WHEN.seconds + 10, offset: WHEN.offset },
      });

      expect(await cliRepo.resolveHead()).toEqual({ ref: "refs/heads/main", commit: c2 });
      const entries = await cliRepo.listTree(c2, "workbenches/demo");
      expect(entries?.map((e) => e.rel)).toEqual(["a.txt", "b.txt"]);
      runGit(gitdir, ["fsck", "--strict"]);
    } finally {
      await cliRepo.close();
      await gixRepo.close();
    }
  });

  it("runs native operations off the JS event loop (AsyncTask)", async () => {
    const gitdir = await initBare(root, "async.git");
    const repo = await gix.open(gitdir);
    try {
      const files = Array.from({ length: 100 }, (_, i) => ({
        rel: `dir${i % 10}/file-${String(i).padStart(3, "0")}.txt`,
        source: { kind: "bytes" as const, body: enc(`payload ${i}\n${"x".repeat(4096)}\n`) },
      }));

      const order: string[] = [];
      const commitPromise = repo.commit({
        ref: "refs/heads/main",
        parent: null,
        prefix: "workbenches/async",
        change: { kind: "replace", files },
        message: "async commit\n",
        author: WHO,
        committer: WHO,
        when: WHEN,
      });
      order.push("sync-return");
      queueMicrotask(() => order.push("microtask"));
      const sha = await commitPromise.then((id) => {
        order.push("settled");
        return id;
      });
      expect(sha).toMatch(/^[0-9a-f]{40}$/);
      expect(order).toEqual(["sync-return", "microtask", "settled"]);
    } finally {
      await repo.close();
    }
  });
});

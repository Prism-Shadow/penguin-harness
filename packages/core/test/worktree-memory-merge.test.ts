/**
 * The one-time merge of old per-worktree Workspace Memory into the main checkout's
 * (state/worktree-memory-merge.ts, until 1.0). Builds before #2144 kept a linked Git worktree's
 * Memory under the worktree's own key; the main checkout's scope now holds it.
 *
 * - Given an old worktree scope, its memories (topics, their folders, folders on their own) are
 *   copied into the main checkout's scope, the index gains a line per copied topic, and the old
 *   scope keeps every file and is marked merged.
 * - A memory whose name the main scope already uses is kept under `<name>-worktree`, its links
 *   into its folder renamed along; nothing in the main scope is written over.
 * - A memory the main scope already holds byte for byte is not copied twice.
 * - A topic the old index never listed gets a line from its frontmatter.
 * - A second run changes nothing.
 * - A worktree whose main checkout is gone, or that is gone itself, keeps its Memory where it is.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_PROJECT_ID,
  MEMORY_INDEX_FILENAME,
  MERGED_SCOPE_MARKER_FILENAME,
  WORKSPACE_MARKER_FILENAME,
  isMergedWorktreeScope,
  memoryScopeDir,
  mergeWorktreeMemory,
  readWorkspaceMarker,
  workspaceMemoryKeyForRealPath,
} from "../src/index.js";
import { seedProject } from "./seeded-project.js";

const AGENT = "default_agent";

let root: string;
let main: string;
let linked: string;

/** A real repository with one linked worktree, both by real path (macOS tmp is a link). */
async function repoWithWorktree(): Promise<void> {
  const base = path.join(root, "work");
  await fs.mkdir(path.join(base, "main"), { recursive: true });
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", path.join(base, "main"), ...args], { stdio: "ignore" });
  git("init", "-q");
  git(
    "-c",
    "user.name=test",
    "-c",
    "user.email=test@example.org",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-qm",
    "init",
    "--allow-empty",
  );
  git("worktree", "add", "-q", "--detach", path.join(base, "linked"));
  main = await fs.realpath(path.join(base, "main"));
  linked = await fs.realpath(path.join(base, "linked"));
}

/** Writes a scope as an older build left it: keyed by `workspace`, with its marker and files. */
async function scope(workspace: string, files: Record<string, string>): Promise<string> {
  const dir = memoryScopeDir(
    root,
    DEFAULT_PROJECT_ID,
    AGENT,
    workspaceMemoryKeyForRealPath(workspace),
  );
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, WORKSPACE_MARKER_FILENAME), `${workspace}\n`);
  for (const [rel, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), text);
  }
  return dir;
}

const read = (dir: string, rel: string) => fs.readFile(path.join(dir, rel), "utf8");

/** Every regular file under a scope, relative, with its text — what a person would find there. */
async function contents(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (rel: string) => {
    for (const e of await fs.readdir(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(child);
      else out[child] = await read(dir, child);
    }
  };
  await walk("");
  return out;
}

const topic = (name: string, description: string, body = "- note\n") =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}`;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-wt-merge-"));
  await seedProject(root);
  await repoWithWorktree();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("merging a linked worktree's old Memory into the main checkout's", () => {
  it("copies every memory over, indexes the topics, and keeps the old scope whole and marked", async () => {
    const old = await scope(linked, {
      [MEMORY_INDEX_FILENAME]: "# Worktree\n- [Deploy](deploy.md) — how to ship\n",
      "deploy.md": topic("Deploy", "how to ship", "Run [the script](deploy/run.sh).\n"),
      "deploy/run.sh": "echo ship\n",
      "scratch/a.txt": "loose file\n",
    });
    const before = await contents(old);

    expect(await mergeWorktreeMemory(root)).toBe(1);

    const target = memoryScopeDir(
      root,
      DEFAULT_PROJECT_ID,
      AGENT,
      workspaceMemoryKeyForRealPath(main),
    );
    expect(await readWorkspaceMarker(target)).toBe(main);
    expect(await read(target, "deploy.md")).toBe(before["deploy.md"]);
    expect(await read(target, "deploy/run.sh")).toBe("echo ship\n");
    expect(await read(target, "scratch/a.txt")).toBe("loose file\n");
    expect(await read(target, MEMORY_INDEX_FILENAME)).toContain(
      "- [Deploy](deploy.md) — how to ship\n",
    );

    const { [MERGED_SCOPE_MARKER_FILENAME]: marker, ...kept } = await contents(old);
    expect(kept).toEqual(before);
    expect(marker).toBe(`${workspaceMemoryKeyForRealPath(main)}\n${main}\n`);
    expect(await isMergedWorktreeScope(old)).toBe(true);
  });

  it("keeps a clashing memory under a new name and never writes over the main scope's", async () => {
    const target = await scope(main, {
      [MEMORY_INDEX_FILENAME]: "- [Deploy](deploy.md) — main's way\n",
      "deploy.md": topic("Deploy", "main's way"),
      "deploy/run.sh": "echo main\n",
    });
    await scope(linked, {
      [MEMORY_INDEX_FILENAME]: "- [Deploy](deploy.md) — the worktree's way\n",
      "deploy.md": topic("Deploy", "the worktree's way", "Run [it](deploy/run.sh).\n"),
      "deploy/run.sh": "echo worktree\n",
    });

    await mergeWorktreeMemory(root);

    expect(await read(target, "deploy.md")).toBe(topic("Deploy", "main's way"));
    expect(await read(target, "deploy/run.sh")).toBe("echo main\n");
    expect(await read(target, "deploy-worktree.md")).toBe(
      topic("Deploy", "the worktree's way", "Run [it](deploy-worktree/run.sh).\n"),
    );
    expect(await read(target, "deploy-worktree/run.sh")).toBe("echo worktree\n");
    expect(await read(target, MEMORY_INDEX_FILENAME)).toBe(
      "- [Deploy](deploy.md) — main's way\n- [Deploy](deploy-worktree.md) — the worktree's way\n",
    );
  });

  it("does not copy a memory the main scope already holds byte for byte", async () => {
    const same = topic("Prefs", "tabs");
    const target = await scope(main, {
      [MEMORY_INDEX_FILENAME]: "- [Prefs](prefs.md) — tabs\n",
      "prefs.md": same,
    });
    await scope(linked, {
      [MEMORY_INDEX_FILENAME]: "- [Prefs](prefs.md) — tabs\n",
      "prefs.md": same,
    });

    await mergeWorktreeMemory(root);

    expect(Object.keys(await contents(target)).sort()).toEqual(
      [MEMORY_INDEX_FILENAME, WORKSPACE_MARKER_FILENAME, "prefs.md"].sort(),
    );
    expect(await read(target, MEMORY_INDEX_FILENAME)).toBe("- [Prefs](prefs.md) — tabs\n");
  });

  it("gives a topic the old index never listed a line from its frontmatter", async () => {
    await scope(linked, { "lint.md": topic("Lint rules", "run oxlint first") });

    await mergeWorktreeMemory(root);

    const target = memoryScopeDir(
      root,
      DEFAULT_PROJECT_ID,
      AGENT,
      workspaceMemoryKeyForRealPath(main),
    );
    expect(await read(target, MEMORY_INDEX_FILENAME)).toContain(
      "- [Lint rules](lint.md) — run oxlint first\n",
    );
  });

  it("changes nothing when it runs again", async () => {
    await scope(linked, { "lint.md": topic("Lint", "x"), "lint/check.sh": "true\n" });
    await mergeWorktreeMemory(root);
    const target = memoryScopeDir(
      root,
      DEFAULT_PROJECT_ID,
      AGENT,
      workspaceMemoryKeyForRealPath(main),
    );
    const after = await contents(target);

    expect(await mergeWorktreeMemory(root)).toBe(0);
    expect(await contents(target)).toEqual(after);
  });

  it("leaves a worktree's Memory where it is once its main checkout is gone", async () => {
    const old = await scope(linked, { "lint.md": topic("Lint", "x") });
    await fs.rm(main, { recursive: true, force: true });

    expect(await mergeWorktreeMemory(root)).toBe(0);
    expect(await isMergedWorktreeScope(old)).toBe(false);
  });

  it("leaves a worktree's Memory where it is once the worktree itself is gone", async () => {
    const old = await scope(linked, { "lint.md": topic("Lint", "x") });
    await fs.rm(linked, { recursive: true, force: true });

    expect(await mergeWorktreeMemory(root)).toBe(0);
    expect(await isMergedWorktreeScope(old)).toBe(false);
  });
});

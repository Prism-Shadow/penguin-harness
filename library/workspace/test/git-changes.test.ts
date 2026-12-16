/**
 * What git has not committed in a Workspace, read from real repositories.
 *
 * - Given changed, staged, new, deleted and renamed files, each is listed once with its change
 *   against the last commit, staged or not; an ignored file is not.
 * - Given a name git prints in quotes, a file that is not text, and one of which only the
 *   permissions changed, each is listed under its own name.
 * - Given a Workspace inside a larger repository, only its own files are listed, by the paths they
 *   have in the Workspace.
 * - Given no commit yet, every file is new. Given everything committed, nothing is listed.
 * - Given a merge that stopped at a conflict, the file is listed once with its markers.
 * - Given a repository inside this one that has no commit, the other files are still listed.
 * - Given a change too large to show, its counts stand for it; past what can be read at all, the
 *   refusal says so.
 * - Reading writes nothing in the repository, and runs nothing its configuration names.
 * - Outside a repository, and in a folder that is gone, there is no answer.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readUncommittedChanges } from "../src/git-changes.js";

let root: string;

const git = (...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args],
    { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
const write = (file: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};
const commit = () => {
  git("add", "-A");
  git("commit", "-q", "-m", "x");
};
const read = async (workspace = root) =>
  (await readUncommittedChanges(workspace))!.sort((a, b) => (a.path < b.path ? -1 : 1));

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "penguin-git-changes-")));
  git("init", "-q", "-b", "main");
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("uncommitted changes", () => {
  it("lists what differs from the last commit, staged or not, and new files", async () => {
    write("edited.txt", "one\ntwo\n");
    write("staged.txt", "one\n");
    write("gone.txt", "bye\n");
    write("old name.txt", "a\nb\nc\nd\ne\n");
    write(".gitignore", "ignored.txt\n");
    commit();
    write("edited.txt", "one\n2\n");
    write("staged.txt", "one\nstaged\n");
    git("add", "staged.txt");
    write("staged.txt", "one\nstaged\nand more\n");
    fs.rmSync(path.join(root, "gone.txt"));
    git("mv", "old name.txt", "new name.txt");
    write("src/new.ts", "hello\n");
    write("ignored.txt", "no\n");

    expect(await read()).toEqual([
      {
        path: "edited.txt",
        status: "modified",
        additions: 1,
        deletions: 1,
        patch: "@@ -1,2 +1,2 @@\n one\n-two\n+2\n",
      },
      {
        path: "gone.txt",
        status: "deleted",
        additions: 0,
        deletions: 1,
        patch: "@@ -1 +0,0 @@\n-bye\n",
      },
      {
        path: "new name.txt",
        previousPath: "old name.txt",
        status: "renamed",
        additions: 0,
        deletions: 0,
        patch: "",
      },
      {
        path: "src/new.ts",
        status: "added",
        additions: 1,
        deletions: 0,
        patch: "@@ -0,0 +1 @@\n+hello\n",
      },
      {
        path: "staged.txt",
        status: "modified",
        additions: 2,
        deletions: 0,
        patch: "@@ -1 +1,3 @@\n one\n+staged\n+and more\n",
      },
    ]);
  });

  it("names files that have no lines to show", async () => {
    write("图 片.png", Buffer.from([0, 1, 2]));
    commit();
    write("图 片.png", Buffer.from([0, 1, 3]));
    write("empty", "");
    const files = await read();
    expect(files).toMatchObject([
      { path: "empty", status: "added", additions: 0, patch: "" },
      { path: "图 片.png", status: "modified", binary: true, patch: "" },
    ]);
  });

  // Windows has neither such names nor permissions.
  it.skipIf(process.platform === "win32")("reads quoted names and permissions", async () => {
    const odd = 'tab\tquote"\x01.txt';
    write(odd, "a\n");
    write("run.sh", "x\n");
    commit();
    write(odd, "b\n");
    fs.chmodSync(path.join(root, "run.sh"), 0o755);
    expect(await read()).toMatchObject([
      { path: "run.sh", status: "modified", additions: 0, deletions: 0, patch: "" },
      { path: odd, status: "modified", additions: 1, deletions: 1 },
    ]);
  });

  it("keeps to the Workspace inside a larger repository", async () => {
    write("outside.txt", "a\n");
    write("app/in.txt", "a\n");
    commit();
    write("outside.txt", "b\n");
    write("other/new.txt", "b\n");
    write("app/in.txt", "b\n");
    write("app/new.txt", "b\n");
    const files = await read(path.join(root, "app"));
    expect(files.map((file) => file.path)).toEqual(["in.txt", "new.txt"]);
  });

  it("has every file as new before the first commit, and none once all is committed", async () => {
    expect(await read()).toEqual([]);
    write("a.txt", "a\n");
    write("b.txt", "b\n");
    git("add", "a.txt");
    expect(await read()).toMatchObject([
      { path: "a.txt", status: "added", additions: 1 },
      { path: "b.txt", status: "added", additions: 1 },
    ]);
    commit();
    expect(await read()).toEqual([]);
  });

  it("lists a file in conflict once", async () => {
    write("a.txt", "base\n");
    commit();
    git("checkout", "-q", "-b", "side");
    write("a.txt", "side\n");
    commit();
    git("checkout", "-q", "main");
    write("a.txt", "main\n");
    commit();
    expect(() => git("merge", "side")).toThrow();
    const files = await read();
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ path: "a.txt", status: "modified" });
    expect(files[0]!.patch).toContain("+=======\n+side\n");
    expect(files[0]!.patch).not.toContain("Unmerged");
  });

  it("is not stopped by a repository without a commit inside this one", async () => {
    write("a.txt", "a\n");
    commit();
    write("nested/b.txt", "b\n");
    git("init", "-q", "nested");
    write("a.txt", "b\n");
    write("z.txt", "z\n");
    expect((await read()).map((file) => file.path)).toEqual(["a.txt", "z.txt"]);
  });

  it("counts a change too large to show, and refuses more than it can read", async () => {
    write("lock.txt", `${"x".repeat(100)}\n`.repeat(3000));
    expect(await read()).toMatchObject([{ path: "lock.txt", additions: 3000, patch: "" }]);
    write("huge.txt", `${"x".repeat(1000)}\n`.repeat(17_000));
    await expect(readUncommittedChanges(root)).rejects.toMatchObject({
      status: 413,
      code: "too_many_changes",
    });
  });

  it.skipIf(process.platform === "win32")(
    "writes nothing in the repository and runs nothing it names",
    async () => {
      write("a.txt", "a\n");
      commit();
      const ran = path.join(root, ".git", "ran");
      const trap = `sh -c 'touch "${ran}"; cat'`;
      for (const key of ["filter.x.clean", "diff.external", "core.fsmonitor", "diff.x.textconv"]) {
        git("config", key, trap);
      }
      git("config", "filter.x.required", "true");
      fs.writeFileSync(path.join(root, ".git/info/attributes"), "* filter=x diff=x\n");
      write("a.txt", "b\n");
      write("new.txt", "n\n");
      const before = fs.readFileSync(path.join(root, ".git/index"));
      const listing = () => fs.readdirSync(path.join(root, ".git"), { recursive: true }).sort();
      const held = listing();

      expect(await read()).toMatchObject([
        { path: "a.txt", additions: 1, deletions: 1 },
        { path: "new.txt", additions: 1 },
      ]);
      expect(fs.existsSync(ran)).toBe(false);
      expect(fs.readFileSync(path.join(root, ".git/index"))).toEqual(before);
      expect(listing()).toEqual(held);
    },
  );

  it("has no answer outside a repository", async () => {
    fs.rmSync(path.join(root, ".git"), { recursive: true });
    expect(await readUncommittedChanges(root)).toBeNull();
    expect(await readUncommittedChanges(path.join(root, "gone"))).toBeNull();
  });
});

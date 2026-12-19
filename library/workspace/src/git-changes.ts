/**
 * What git has not committed yet in a Workspace: `git diff HEAD`, and the new files git does not
 * ignore, which that command leaves out until they are added.
 *
 * Nothing in the repository is written: new files are marked in a copy of the index, with a folder
 * beside it for the object git makes of that. And nothing its own configuration names is run, since
 * an Agent may have written that: no hook, file monitor, diff program, content filter or fetch of
 * missing objects.
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { HttpError } from "@prismshadow/penguin-library-http";
import type { WorkspaceChange } from "./types.js";

const run = promisify(execFile);
const TIMEOUT_MS = 30_000;
const MAX_OUTPUT = 16 * 1024 * 1024;
/** A file's hunks past this many characters are left out: generated files, lockfiles. */
const MAX_PATCH = 200_000;

const SETTINGS: readonly (readonly [string, string])[] = [
  ["core.quotepath", "false"],
  ["core.fsmonitor", "false"],
  ["core.hooksPath", os.devNull],
  ["core.splitIndex", "false"],
  ["diff.suppressBlankEmpty", "false"],
];

type Git = (...args: string[]) => Promise<string>;

function gitIn(
  cwd: string,
  more: readonly (readonly [string, string])[] = [],
  files: Record<string, string> = {},
) {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!/^GIT_/i.test(name)) env[name] = value;
  }
  env.GIT_OPTIONAL_LOCKS = "0";
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_NO_LAZY_FETCH = "1";
  Object.assign(env, files);
  const settings = [...SETTINGS, ...more];
  env.GIT_CONFIG_COUNT = String(settings.length);
  settings.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${i}`] = key;
    env[`GIT_CONFIG_VALUE_${i}`] = value;
  });
  const git: Git = async (...args) => {
    const running = run("git", args, {
      cwd,
      env,
      maxBuffer: MAX_OUTPUT,
      timeout: TIMEOUT_MS,
      windowsHide: true,
    });
    running.child.stdin?.end();
    return (await running).stdout;
  };
  return git;
}

/** Settings that turn off the content filters the repository itself defines; the user's own stay. */
async function withoutOwnFilters(git: Git): Promise<[string, string][]> {
  // It fails when there are none.
  const out = await git(
    "config",
    "-z",
    "--show-scope",
    "--name-only",
    "--get-regexp",
    "^filter\\..*\\.(clean|process|required)$",
  ).catch(() => "");
  const fields = out.split("\0");
  const own: [string, string][] = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    if (fields[i] === "local" || fields[i] === "worktree") own.push([fields[i + 1]!, ""]);
  }
  return own;
}

const ESCAPES: Record<string, string> = {
  a: "\x07",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
};

/** A name as git prints it, in quotes when a character in it needs that. */
function unquote(raw: string): string {
  const text = raw.replace(/\t$/, "");
  if (!text.startsWith('"')) return text;
  return text
    .slice(1, -1)
    .replace(/\\([0-7]{3}|.)/g, (_, c: string) =>
      c.length === 3 ? String.fromCharCode(parseInt(c, 8)) : (ESCAPES[c] ?? c),
    );
}

function readFile(chunk: string): WorkspaceChange {
  const start = chunk.indexOf("\n@@ ") + 1;
  const head = (start === 0 ? chunk : chunk.slice(0, start)).split("\n");
  const hunks = start === 0 ? "" : chunk.slice(start);
  const line = (prefix: string) => head.find((l) => l.startsWith(prefix))?.slice(prefix.length);
  const from = line("rename from ");
  const to = line("rename to ");
  const named = [line("+++ "), line("--- ")].find((l) => l !== undefined && l !== "/dev/null");
  // Without lines to show, only the first one names it, twice: `a/x b/x`.
  const twice = head[0]!.slice("diff --git ".length);
  const file =
    to !== undefined
      ? unquote(to)
      : unquote(named ?? twice.slice(0, (twice.length - 1) / 2)).slice(2);
  const count = (sign: string) => hunks.split("\n").filter((l) => l.startsWith(sign)).length;
  return {
    path: file,
    ...(from !== undefined ? { previousPath: unquote(from) } : {}),
    status:
      from !== undefined
        ? "renamed"
        : line("new file mode ") !== undefined
          ? "added"
          : line("deleted file mode ") !== undefined
            ? "deleted"
            : "modified",
    additions: count("+"),
    deletions: count("-"),
    patch: hunks.length > MAX_PATCH ? "" : hunks,
    ...(line("Binary files ") !== undefined ? { binary: true } : {}),
  };
}

/** Null when the Workspace is not in a git repository, or git is not installed. */
export async function readUncommittedChanges(workspace: string): Promise<WorkspaceChange[] | null> {
  let index: string;
  let objects: string;
  try {
    const out = await gitIn(workspace)(
      "rev-parse",
      "--is-inside-work-tree",
      "--git-path",
      "index",
      "--git-path",
      "objects",
    );
    const [inside, ...at] = out.split("\n");
    if (inside !== "true") return null;
    index = path.resolve(workspace, at[0]!);
    objects = path.resolve(workspace, at[1]!);
  } catch {
    return null;
  }
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-changes-"));
  try {
    const copy = path.join(temp, "index");
    try {
      await fs.copyFile(index, copy);
      // Git compares it with the files' own times to tell which it has to read again.
      const { atime, mtime } = await fs.stat(index);
      await fs.utimes(copy, atime, mtime);
    } catch (err) {
      // A repository nothing was ever added to has none.
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    const made = path.join(temp, "objects");
    await fs.mkdir(made);
    const settings = await withoutOwnFilters(gitIn(workspace));
    const git = gitIn(workspace, settings, { GIT_INDEX_FILE: copy });
    const marking = gitIn(workspace, settings, {
      GIT_INDEX_FILE: copy,
      GIT_OBJECT_DIRECTORY: made,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(objects),
    });
    // One it cannot mark, such as a repository inside this one with no commit, leaves the others.
    await marking("add", "--intent-to-add", "--ignore-errors", "--", ".").catch(() => undefined);
    const base = await git("rev-parse", "--verify", "-q", "HEAD^{commit}").catch(() =>
      // No commit yet: everything is new.
      git("hash-object", "-t", "tree", "--stdin"),
    );
    const out = await git(
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "--no-color",
      "--find-renames",
      "--ignore-submodules=dirty",
      "--submodule=short",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      "--relative",
      base.trim(),
      "--",
      ".",
    );
    return out
      .split(/(?<=\n)(?=diff --git )/)
      .filter((chunk) => chunk.startsWith("diff --git "))
      .map(readFile);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
      throw new HttpError(413, "too_many_changes", "There are too many changes to show here.");
    }
    throw err;
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

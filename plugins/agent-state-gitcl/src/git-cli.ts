/**
 * `GitEngine` / `GitRepo` over the host's `git` CLI using standard everyday commands:
 *   - `resolveHead`: `git symbolic-ref` + `git rev-parse`
 *   - `listTree`:    `git ls-tree -r -z -l`
 *   - `walkHistory`: `git log --first-parent` + `git rev-parse`
 *   - `extractTree`: `git read-tree` + `git checkout-index`
 *   - `commit`:      throwaway `git worktree` (or `git init` for root commit) + `git add` +
 *                    `git commit` + `git update-ref` (atomic CAS)
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  GitCommitFile,
  GitCommitInput,
  GitEngine,
  GitError,
  GitErrorCode,
  GitExtractTreeOptions,
  GitExtractTreeResult,
  GitFileMode,
  GitHistoryEntry,
  GitRepo,
  GitTreeEntry,
  GitWalkHistoryOptions,
} from "@prismshadow/penguin-core/plugin";

export interface CliGitProgram {
  program: string;
  execPath?: string;
}

const NULL_CONFIG = process.platform === "win32" ? "NUL" : "/dev/null";
const ZERO_OID = "0".repeat(40);
const HEX_OID = /^[0-9a-f]{40}$/;

function gitError(code: GitErrorCode, message: string, cause?: unknown): GitError {
  return Object.assign(new Error(message, cause !== undefined ? { cause } : undefined), { code });
}

function isSafeRelPath(rel: string): boolean {
  if (
    !rel ||
    rel.startsWith("/") ||
    rel.endsWith("/") ||
    rel.includes("\0") ||
    rel.includes("\\")
  ) {
    return false;
  }
  return rel
    .split("/")
    .every((seg) => seg !== "" && seg !== "." && seg !== ".." && seg.toLowerCase() !== ".git");
}

function isValidRefName(ref: string): boolean {
  if (
    !ref.startsWith("refs/") ||
    ref.endsWith("/") ||
    ref.endsWith(".lock") ||
    ref.includes("..") ||
    ref.includes("//") ||
    ref.includes("@{")
  ) {
    return false;
  }
  if (/[\x00-\x20\x7f~^:?*[\\]/.test(ref)) return false;
  return ref.split("/").every((seg) => seg !== "" && !seg.startsWith(".") && !seg.endsWith("."));
}

function zoneOf(offset: number): string {
  const mins = Math.trunc(offset);
  const abs = Math.abs(mins);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${mins < 0 ? "-" : "+"}${hh}${mm}`;
}

function isolatedEnv(git: CliGitProgram, extraEnv?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !k.startsWith("GIT_")) env[k] = v;
  }
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = NULL_CONFIG;
  env.GIT_TERMINAL_PROMPT = "0";
  if (git.execPath) env.GIT_EXEC_PATH = git.execPath;
  if (extraEnv) {
    for (const [k, v] of Object.entries(extraEnv)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  }
  return env;
}

const SAFE_CONFIG_ARGS = [
  "-c",
  "core.autocrlf=false",
  "-c",
  "core.safecrlf=false",
  "-c",
  "core.eol=lf",
  "-c",
  "core.symlinks=false",
  "-c",
  "core.quotepath=false",
  "-c",
  "core.precomposeunicode=false",
  "-c",
  `core.hooksPath=${NULL_CONFIG}`,
  "-c",
  "commit.gpgSign=false",
  "-c",
  "i18n.commitEncoding=UTF-8",
];

function runGit(
  git: CliGitProgram,
  args: string[],
  opts?: {
    cwd?: string;
    input?: Buffer | string;
    extraEnv?: NodeJS.ProcessEnv;
    allowNonZero?: boolean;
  },
): Promise<{ status: number; stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(git.program, [...SAFE_CONFIG_ARGS, ...args], {
      cwd: opts?.cwd,
      env: isolatedEnv(git, opts?.extraEnv),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => err.push(d));
    child.on("error", (e) =>
      reject(gitError("IO_ERROR", `failed to run git ${args[0] ?? ""}: ${e.message}`, e)),
    );
    child.on("close", (code) => {
      const status = code ?? 1;
      const stdout = Buffer.concat(out);
      const stderr = Buffer.concat(err).toString("utf8").trim();
      if (status !== 0 && !opts?.allowNonZero) {
        reject(gitError("IO_ERROR", `git ${args[0] ?? ""} exited ${status}: ${stderr}`));
      } else {
        resolve({ status, stdout, stderr });
      }
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(opts?.input ?? Buffer.alloc(0));
  });
}

function validateFilePaths(paths: readonly string[]): void {
  const seen = new Set<string>();
  const dirs = new Set<string>();
  for (const rel of paths) {
    if (!isSafeRelPath(rel)) throw gitError("INVALID_PATH", `unsafe path: ${rel}`);
    if (seen.has(rel)) throw gitError("INVALID_PATH", `duplicate path: ${rel}`);
    seen.add(rel);
    const segs = rel.split("/");
    for (let i = 1; i < segs.length; i++) dirs.add(segs.slice(0, i).join("/"));
  }
  for (const rel of seen) {
    if (dirs.has(rel)) throw gitError("INVALID_PATH", `file/directory path conflict: ${rel}`);
  }
}

async function writeCommitFile(targetRoot: string, file: GitCommitFile): Promise<void> {
  const dest = path.join(targetRoot, ...file.rel.split("/"));
  await fs.mkdir(path.dirname(dest), { recursive: true });
  // If replacing a directory with a file (patch mode), clear it first.
  const existing = await fs.lstat(dest).catch(() => null);
  if (existing?.isDirectory()) await fs.rm(dest, { recursive: true, force: true });
  if (file.source.kind === "file") {
    await fs.copyFile(file.source.path, dest);
  } else {
    await fs.writeFile(dest, file.source.body);
  }
}

function openCliRepo(git: CliGitProgram, gitdir: string): GitRepo {
  const inBare = (args: string[], opts?: Parameters<typeof runGit>[2]) =>
    runGit(git, ["--git-dir", gitdir, ...args], opts);

  async function resolveSubtreeOid(commitOid: string, prefix: string): Promise<string | null> {
    if (prefix === "") {
      const res = await inBare(["rev-parse", "--verify", "--quiet", `${commitOid}^{tree}`], {
        allowNonZero: true,
      });
      if (res.status !== 0) return null;
      const oid = res.stdout.toString("utf8").trim();
      return HEX_OID.test(oid) ? oid : null;
    }
    const res = await inBare(["ls-tree", "-d", "-z", commitOid, "--", prefix], {
      allowNonZero: true,
    });
    if (res.status !== 0) return null;
    const rec = res.stdout.toString("utf8").split("\0").find(Boolean);
    if (!rec) return null;
    const tab = rec.indexOf("\t");
    if (tab === -1 || rec.slice(tab + 1) !== prefix) return null;
    const [, type, oid] = rec.slice(0, tab).trim().split(/\s+/);
    return type === "tree" && oid && HEX_OID.test(oid) ? oid : null;
  }

  return {
    async resolveHead(): Promise<{ ref: string; commit: string | null }> {
      const sym = await inBare(["symbolic-ref", "--quiet", "HEAD"], { allowNonZero: true });
      if (sym.status !== 0) {
        throw gitError("INVALID_REF", `detached or unreadable HEAD in ${gitdir}`);
      }
      const ref = sym.stdout.toString("utf8").trim();
      if (!isValidRefName(ref)) throw gitError("INVALID_REF", `invalid HEAD ref: ${ref}`);

      const tip = await inBare(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
        allowNonZero: true,
      });
      if (tip.status === 0) {
        const oid = tip.stdout.toString("utf8").trim();
        if (HEX_OID.test(oid)) return { ref, commit: oid };
        throw gitError("INVALID_REF", `corrupt ref ${ref}`);
      }
      // Distinguish unborn branch from an existing corrupt/empty loose ref file.
      const looseRef = path.join(gitdir, ...ref.split("/"));
      const stat = await fs.lstat(looseRef).catch(() => null);
      if (stat !== null) throw gitError("INVALID_REF", `corrupt ref ${ref}`);
      return { ref, commit: null };
    },

    async listTree(
      commitOid: string,
      prefix: string,
      opts?: { withSize?: boolean },
    ): Promise<GitTreeEntry[] | null> {
      if (!HEX_OID.test(commitOid))
        throw gitError("INVALID_OID", `invalid commit oid: ${commitOid}`);
      if (prefix !== "" && !isSafeRelPath(prefix)) {
        throw gitError("INVALID_PATH", `unsafe prefix: ${prefix}`);
      }
      const treeOid = await resolveSubtreeOid(commitOid, prefix);
      if (treeOid === null) return null;

      const withSize = opts?.withSize === true;
      const res = await inBare(["ls-tree", "-r", "-z", ...(withSize ? ["-l"] : []), treeOid]);
      const entries: GitTreeEntry[] = [];
      for (const rec of res.stdout.toString("utf8").split("\0")) {
        if (!rec) continue;
        const tab = rec.indexOf("\t");
        if (tab === -1) continue;
        const meta = rec.slice(0, tab).trim().split(/\s+/);
        const [mode, type, oid, rawSize] = meta;
        if (type !== "blob" || !oid || (mode !== "100644" && mode !== "100755")) continue;
        const rel = rec.slice(tab + 1);
        const entry: GitTreeEntry = { rel, oid, mode };
        if (withSize && rawSize !== undefined && rawSize !== "-") entry.size = Number(rawSize);
        entries.push(entry);
      }
      return entries;
    },

    async walkHistory(opts: GitWalkHistoryOptions): Promise<GitHistoryEntry[]> {
      if (!HEX_OID.test(opts.fromCommit)) {
        throw gitError("INVALID_OID", `invalid commit oid: ${opts.fromCommit}`);
      }
      if (opts.prefix !== "" && !isSafeRelPath(opts.prefix)) {
        throw gitError("INVALID_PATH", `unsafe prefix: ${opts.prefix}`);
      }
      if (opts.limit <= 0 || opts.maxWalk <= 0) return [];

      const log = await inBare(
        [
          "log",
          "--first-parent",
          "-n",
          String(opts.maxWalk),
          "--format=%H%x00%ct",
          opts.fromCommit,
        ],
        { allowNonZero: true },
      );
      if (log.status !== 0) return [];

      const commits = log.stdout
        .toString("utf8")
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const [commit, ct] = line.split("\0");
          return { commit: commit!, committerTime: Number(ct) };
        });
      if (commits.length === 0) return [];

      const out: GitHistoryEntry[] = [];
      let prev: { commit: string; tree: string; committerTime: number } | null = null;
      for (const cur of commits) {
        const tree = await resolveSubtreeOid(cur.commit, opts.prefix);
        if (tree === null) {
          // Deletion boundary: record the last commit that still had the prefix and stop.
          if (prev !== null) out.push(prev);
          return out.slice(0, opts.limit);
        }
        if (prev !== null && prev.tree !== tree) {
          out.push(prev);
          if (out.length >= opts.limit) return out;
        }
        prev = { commit: cur.commit, tree, committerTime: cur.committerTime };
      }
      if (prev !== null && out.length < opts.limit) out.push(prev);
      return out;
    },

    async extractTree(opts: GitExtractTreeOptions): Promise<GitExtractTreeResult> {
      if (!HEX_OID.test(opts.commitOid)) {
        throw gitError("INVALID_OID", `invalid commit oid: ${opts.commitOid}`);
      }
      if (opts.prefix !== "" && !isSafeRelPath(opts.prefix)) {
        throw gitError("INVALID_PATH", `unsafe prefix: ${opts.prefix}`);
      }
      if (opts.onlyPaths) {
        for (const p of opts.onlyPaths) {
          if (!isSafeRelPath(p)) throw gitError("INVALID_PATH", `unsafe path: ${p}`);
        }
      }

      const existingStat = await fs.lstat(opts.destDir).catch(() => null);
      if (existingStat !== null) {
        if (!existingStat.isDirectory() || (await fs.readdir(opts.destDir)).length > 0) {
          throw gitError(
            "DEST_NOT_EMPTY",
            `destination ${opts.destDir} must be an empty directory`,
          );
        }
      } else {
        await fs.mkdir(opts.destDir, { recursive: true });
      }

      const treeOid = await resolveSubtreeOid(opts.commitOid, opts.prefix);
      if (treeOid === null) return { files: [], totalBytes: 0 };

      const allEntries =
        (await this.listTree(opts.commitOid, opts.prefix, { withSize: true })) ?? [];
      const wanted = (
        opts.onlyPaths ? allEntries.filter((e) => opts.onlyPaths!.includes(e.rel)) : allEntries
      ).filter((e) => isSafeRelPath(e.rel));
      if (wanted.length === 0) return { files: [], totalBytes: 0 };

      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-gitcl-idx-"));
      try {
        const idxEnv = { GIT_INDEX_FILE: path.join(tmpDir, "index") };
        await inBare(["read-tree", treeOid], { extraEnv: idxEnv });
        const checkoutArgs = [
          "-c",
          "core.bare=false",
          "--work-tree",
          opts.destDir,
          "checkout-index",
          "-f",
          "--",
          ...wanted.map((e) => e.rel),
        ];
        await inBare(checkoutArgs, { extraEnv: idxEnv });
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
      }

      const files = wanted.map((e) => e.rel);
      const totalBytes = wanted.reduce((sum, e) => sum + (e.size ?? 0), 0);
      return { files, totalBytes };
    },

    async commit(input: GitCommitInput): Promise<string> {
      if (!isValidRefName(input.ref)) throw gitError("INVALID_REF", `invalid ref: ${input.ref}`);
      if (input.prefix !== "" && !isSafeRelPath(input.prefix)) {
        throw gitError("INVALID_PATH", `unsafe prefix: ${input.prefix}`);
      }
      if (input.parent !== null) {
        if (!HEX_OID.test(input.parent)) {
          throw gitError("INVALID_OID", `invalid parent oid: ${input.parent}`);
        }
        const checkParent = await inBare(["cat-file", "-t", input.parent], { allowNonZero: true });
        if (checkParent.status !== 0) {
          throw gitError("PARENT_NOT_FOUND", `parent ${input.parent} is not in repository`);
        }
        if (checkParent.stdout.toString("utf8").trim() !== "commit") {
          throw gitError("INVALID_OID", `parent ${input.parent} is not a commit`);
        }
      }

      const filesToWrite =
        input.change.kind === "replace" ? (input.change.files ?? []) : input.change.upsert;
      validateFilePaths(filesToWrite.map((f) => f.rel));
      if (input.change.kind === "patch") {
        for (const rel of input.change.remove) {
          if (!isSafeRelPath(rel)) throw gitError("INVALID_PATH", `unsafe remove path: ${rel}`);
        }
      }

      const wt = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-gitcl-wt-"));
      let addedWorktree = false;
      try {
        if (input.parent !== null) {
          await inBare(["worktree", "add", "--detach", "--no-checkout", "-q", wt, input.parent]);
          addedWorktree = true;
          await runGit(git, ["-C", wt, "read-tree", input.parent]);
        } else {
          await runGit(git, ["init", "-q", wt]);
        }

        const toFullRel = (rel: string) => (input.prefix ? `${input.prefix}/${rel}` : rel);
        const targetRoot = input.prefix ? path.join(wt, ...input.prefix.split("/")) : wt;

        if (input.change.kind === "replace") {
          if (input.parent !== null) {
            await runGit(git, [
              "-C",
              wt,
              "rm",
              "--cached",
              "-r",
              "-f",
              "-q",
              "--ignore-unmatch",
              "--",
              input.prefix || ".",
            ]);
          }
        } else if (input.parent !== null && input.change.remove.length > 0) {
          await runGit(git, [
            "-C",
            wt,
            "rm",
            "--cached",
            "-r",
            "-f",
            "-q",
            "--ignore-unmatch",
            "--",
            ...input.change.remove.map(toFullRel),
          ]);
        }

        if (filesToWrite.length > 0) {
          const fullRels = filesToWrite.map((f) => toFullRel(f.rel));
          if (input.parent !== null && input.change.kind === "patch") {
            const conflicts = new Set<string>(fullRels);
            for (const full of fullRels) {
              const segs = full.split("/");
              for (let i = 1; i < segs.length; i++) conflicts.add(segs.slice(0, i).join("/"));
            }
            await runGit(git, [
              "-C",
              wt,
              "rm",
              "--cached",
              "-r",
              "-f",
              "-q",
              "--ignore-unmatch",
              "--",
              ...conflicts,
            ]);
          }
          for (const f of filesToWrite) await writeCommitFile(targetRoot, f);
          await runGit(git, ["-C", wt, "add", "-f", "--", ...fullRels]);
        }

        // Ensure explicit 100755 / 100644 modes match across POSIX and Windows.
        const execPaths: string[] = [];
        const plainPaths: string[] = [];
        for (const f of filesToWrite) {
          const fullRel = input.prefix ? `${input.prefix}/${f.rel}` : f.rel;
          const mode: GitFileMode = f.mode ?? "100644";
          if (mode === "100755") execPaths.push(fullRel);
          else plainPaths.push(fullRel);
        }
        if (execPaths.length > 0) {
          await runGit(git, ["-C", wt, "update-index", "--chmod=+x", "--", ...execPaths]);
        }
        if (plainPaths.length > 0) {
          await runGit(git, ["-C", wt, "update-index", "--chmod=-x", "--", ...plainPaths]);
        }

        const whenStr = `@${Math.trunc(input.when.seconds)} ${zoneOf(input.when.offset)}`;
        await runGit(
          git,
          [
            "-C",
            wt,
            "commit",
            "-q",
            "--allow-empty",
            "--allow-empty-message",
            "--cleanup=verbatim",
            "--no-verify",
            "-F",
            "-",
          ],
          {
            input: Buffer.from(input.message, "utf8"),
            extraEnv: {
              GIT_AUTHOR_NAME: input.author.name,
              GIT_AUTHOR_EMAIL: input.author.email,
              GIT_AUTHOR_DATE: whenStr,
              GIT_COMMITTER_NAME: input.committer.name,
              GIT_COMMITTER_EMAIL: input.committer.email,
              GIT_COMMITTER_DATE: whenStr,
            },
          },
        );

        const commitOid = (await runGit(git, ["-C", wt, "rev-parse", "HEAD"])).stdout
          .toString("utf8")
          .trim();
        const treeOid = (await runGit(git, ["-C", wt, "rev-parse", "HEAD^{tree}"])).stdout
          .toString("utf8")
          .trim();

        if (input.parent === null) {
          await inBare(["fetch", "-q", wt, "HEAD"]);
        }

        if (input.beforeMoveRef !== undefined) {
          await input.beforeMoveRef.call(input, { commit: commitOid, tree: treeOid });
        }

        const upd = await inBare(
          ["update-ref", "--no-deref", input.ref, commitOid, input.parent ?? ZERO_OID],
          { allowNonZero: true },
        );
        if (upd.status !== 0) {
          if (
            /cannot lock ref|is at .* but expected|already exists|reference already exists/i.test(
              upd.stderr,
            )
          ) {
            throw gitError("CAS_CONFLICT", `ref ${input.ref} moved concurrently: ${upd.stderr}`);
          }
          throw gitError("IO_ERROR", `update-ref failed: ${upd.stderr}`);
        }
        return commitOid;
      } finally {
        if (addedWorktree) {
          await inBare(["worktree", "remove", "--force", wt], { allowNonZero: true }).catch(
            () => undefined,
          );
        }
        await fs.rm(wt, { recursive: true, force: true }).catch(() => undefined);
      }
    },

    async close(): Promise<void> {
      // No persistent child processes to tear down.
    },
  };
}

export function createCliGitEngine(git: CliGitProgram, version: string, label = "cli"): GitEngine {
  return {
    name: `git ${version} (${label})`,
    async open(gitdir: string): Promise<GitRepo> {
      const st = await fs.stat(gitdir).catch((err) => {
        throw gitError("IO_ERROR", `cannot open repository ${gitdir}`, err);
      });
      if (!st.isDirectory()) throw gitError("IO_ERROR", `${gitdir} is not a directory`);
      const check = await runGit(git, ["--git-dir", gitdir, "rev-parse", "--is-bare-repository"], {
        allowNonZero: true,
      });
      if (check.status !== 0) {
        throw gitError("IO_ERROR", `${gitdir} is not a valid git repository: ${check.stderr}`);
      }
      return openCliRepo(git, gitdir);
    },
  };
}

/**
 * `GitEngine` / `GitRepo` over the host's `git` CLI using standard everyday commands:
 *   - `resolveHead`: `git symbolic-ref` + `git rev-parse`
 *   - `listTree`:    `git ls-tree -r -z -l`
 *   - `walkHistory`: `git log --first-parent` + `git rev-parse`
 *   - `extractTree`: `git read-tree` + `git checkout-index`
 *   - `commit`:      temp `GIT_INDEX_FILE` + `git read-tree` / `git add` / `git write-tree` +
 *                    `git commit-tree` + `git update-ref` (atomic CAS)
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
  if (!rel || rel.includes("\0") || rel.includes("\\") || path.posix.isAbsolute(rel)) {
    return false;
  }
  const normalized = path.posix.normalize(rel);
  if (
    normalized !== rel ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../")
  ) {
    return false;
  }
  return !rel.split("/").some((seg) => seg.toLowerCase() === ".git");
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
  env.LC_ALL = "C";
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = NULL_CONFIG;
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_LITERAL_PATHSPECS = "1";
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
  "core.fileMode=false",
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

  async function assertValidRefName(ref: string): Promise<void> {
    if (!ref.startsWith("refs/")) throw gitError("INVALID_REF", `invalid ref: ${ref}`);
    const check = await inBare(["check-ref-format", ref], { allowNonZero: true });
    if (check.status !== 0) throw gitError("INVALID_REF", `invalid ref: ${ref}`);
  }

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
      await assertValidRefName(ref);

      const tip = await inBare(["rev-parse", "--verify", "--quiet", ref], {
        allowNonZero: true,
      });
      if (tip.status === 0) {
        const oid = tip.stdout.toString("utf8").trim();
        if (!HEX_OID.test(oid)) throw gitError("INVALID_REF", `corrupt ref ${ref}`);
        const objType = await inBare(["cat-file", "-t", oid], { allowNonZero: true });
        if (objType.status !== 0 || objType.stdout.toString("utf8").trim() !== "commit") {
          throw gitError("INVALID_REF", `ref ${ref} does not point to a commit`);
        }
        return { ref, commit: oid };
      }
      // Distinguish an unborn branch from an existing corrupt/empty loose or packed ref.
      const looseRef = path.join(gitdir, ...ref.split("/"));
      const stat = await fs.lstat(looseRef).catch(() => null);
      if (stat !== null) throw gitError("INVALID_REF", `corrupt ref ${ref}`);
      const packed = await fs.readFile(path.join(gitdir, "packed-refs"), "utf8").catch(() => null);
      if (
        packed !== null &&
        packed
          .split(/\r?\n/)
          .some(
            (line) => !line.startsWith("#") && !line.startsWith("^") && line.endsWith(` ${ref}`),
          )
      ) {
        throw gitError("INVALID_REF", `corrupt packed ref ${ref}`);
      }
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
        if (withSize && rawSize !== undefined && rawSize !== "-") {
          const size = Number(rawSize);
          if (Number.isFinite(size)) entry.size = size;
        }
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
          "--format=%H%x00%ct%x00%P",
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
          const [commit, ct, parents] = line.split("\0");
          return {
            commit: commit!,
            committerTime: Number(ct),
            hasParent: (parents ?? "").trim().length > 0,
          };
        });
      if (commits.length === 0) return [];

      const out: GitHistoryEntry[] = [];
      let prev: { commit: string; tree: string; committerTime: number; hasParent: boolean } | null =
        null;
      for (const cur of commits) {
        const tree = await resolveSubtreeOid(cur.commit, opts.prefix);
        if (tree === null) {
          // Deletion boundary: record the last commit that still had the prefix and stop.
          if (prev !== null) {
            out.push({ commit: prev.commit, tree: prev.tree, committerTime: prev.committerTime });
          }
          return out.slice(0, opts.limit);
        }
        if (prev !== null && prev.tree !== tree) {
          out.push({ commit: prev.commit, tree: prev.tree, committerTime: prev.committerTime });
          if (out.length >= opts.limit) return out;
        }
        prev = {
          commit: cur.commit,
          tree,
          committerTime: cur.committerTime,
          hasParent: cur.hasParent,
        };
      }
      if (prev !== null && out.length < opts.limit && (!prev.hasParent || out.length === 0)) {
        out.push({ commit: prev.commit, tree: prev.tree, committerTime: prev.committerTime });
      }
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
        await inBare(["-c", "core.protectNTFS=false", "read-tree", treeOid], { extraEnv: idxEnv });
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
      // Snapshot CAS-critical fields before any async work or `beforeMoveRef` hook runs.
      const ref = input.ref;
      const parent = input.parent;
      const prefix = input.prefix;
      const beforeMoveRef = input.beforeMoveRef;

      await assertValidRefName(ref);
      if (prefix !== "" && !isSafeRelPath(prefix)) {
        throw gitError("INVALID_PATH", `unsafe prefix: ${prefix}`);
      }
      if (parent !== null) {
        if (!HEX_OID.test(parent)) {
          throw gitError("INVALID_OID", `invalid parent oid: ${parent}`);
        }
        const checkParent = await inBare(["cat-file", "-t", parent], { allowNonZero: true });
        if (checkParent.status !== 0) {
          throw gitError("PARENT_NOT_FOUND", `parent ${parent} is not in repository`);
        }
        if (checkParent.stdout.toString("utf8").trim() !== "commit") {
          throw gitError("INVALID_OID", `parent ${parent} is not a commit`);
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

      // Reject file/directory conflicts along `prefix` ancestors in the parent tree instead of
      // deleting files outside `prefix` (matching gitoxide's `check_prefix_ancestors`).
      if (parent !== null && prefix !== "" && filesToWrite.length > 0) {
        const allowReplaceTerminal = input.change.kind === "replace";
        const segs = prefix.split("/");
        for (let i = 1; i <= segs.length; i++) {
          const cand = segs.slice(0, i).join("/");
          const ls = await inBare(["ls-tree", "-d", "-z", parent, "--", cand], {
            allowNonZero: true,
          });
          if (ls.status !== 0) continue;
          const rec = ls.stdout.toString("utf8").split("\0").find(Boolean);
          if (!rec) break;
          const tab = rec.indexOf("\t");
          if (tab === -1 || rec.slice(tab + 1) !== cand) break;
          const [, type] = rec.slice(0, tab).trim().split(/\s+/);
          if (type !== "tree") {
            if (i === segs.length && allowReplaceTerminal) break;
            throw gitError(
              "INVALID_PATH",
              `prefix ${prefix} conflicts with existing file ${segs[i - 1]}`,
            );
          }
        }
      }

      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-gitcl-"));
      try {
        const indexPath = path.join(tmpDir, "index");
        const stageDir = path.join(tmpDir, "stage");
        await fs.mkdir(stageDir);
        const idxEnv = { GIT_INDEX_FILE: indexPath };
        const inStage = (args: string[]) =>
          inBare(["-c", "core.bare=false", "--work-tree", stageDir, ...args], { extraEnv: idxEnv });

        if (parent !== null) {
          await inBare(["-c", "core.protectNTFS=false", "read-tree", parent], {
            extraEnv: idxEnv,
          });
        } else if (filesToWrite.length === 0) {
          await inBare(["read-tree", "--empty"], { extraEnv: idxEnv });
        }

        const toFullRel = (rel: string) => (prefix ? `${prefix}/${rel}` : rel);
        const targetRoot = prefix ? path.join(stageDir, ...prefix.split("/")) : stageDir;
        const fullRels = filesToWrite.map((f) => toFullRel(f.rel));

        if (parent !== null) {
          if (input.change.kind === "replace") {
            await inStage([
              "rm",
              "--cached",
              "-r",
              "-f",
              "-q",
              "--ignore-unmatch",
              "--",
              prefix || ".",
            ]);
          } else {
            const toRemove = [...input.change.remove.map(toFullRel), ...fullRels];
            if (toRemove.length > 0) {
              await inStage([
                "rm",
                "--cached",
                "-r",
                "-f",
                "-q",
                "--ignore-unmatch",
                "--",
                ...toRemove,
              ]);
            }
          }
          // Clear file/directory conflicts strictly inside `prefix`, never above `prefix`.
          const ancestorFiles = new Set<string>();
          for (const f of filesToWrite) {
            const segs = f.rel.split("/");
            for (let i = 1; i < segs.length; i++) {
              ancestorFiles.add(toFullRel(segs.slice(0, i).join("/")));
            }
          }
          if (ancestorFiles.size > 0) {
            await inStage(["update-index", "--force-remove", "--", ...ancestorFiles]);
          }
        }

        if (filesToWrite.length > 0) {
          for (const f of filesToWrite) await writeCommitFile(targetRoot, f);
          await inStage(["add", "-f", "--", ...fullRels]);
          const execPaths = filesToWrite
            .filter((f) => f.mode === "100755")
            .map((f) => toFullRel(f.rel));
          if (execPaths.length > 0) {
            await inStage(["update-index", "--chmod=+x", "--", ...execPaths]);
          }
        }

        const treeOid = (await inBare(["write-tree"], { extraEnv: idxEnv })).stdout
          .toString("utf8")
          .trim();
        const whenStr = `@${Math.trunc(input.when.seconds)} ${zoneOf(input.when.offset)}`;
        const commitArgs = ["commit-tree", treeOid, ...(parent !== null ? ["-p", parent] : [])];
        const commitOid = (
          await inBare(commitArgs, {
            input: Buffer.from(input.message, "utf8"),
            extraEnv: {
              GIT_AUTHOR_NAME: input.author.name,
              GIT_AUTHOR_EMAIL: input.author.email,
              GIT_AUTHOR_DATE: whenStr,
              GIT_COMMITTER_NAME: input.committer.name,
              GIT_COMMITTER_EMAIL: input.committer.email,
              GIT_COMMITTER_DATE: whenStr,
            },
          })
        ).stdout
          .toString("utf8")
          .trim();

        if (beforeMoveRef !== undefined) {
          await beforeMoveRef.call(input, { commit: commitOid, tree: treeOid });
        }

        const upd = await inBare(["update-ref", "--no-deref", ref, commitOid, parent ?? ZERO_OID], {
          allowNonZero: true,
        });
        if (upd.status !== 0) {
          if (
            /is at .* but expected|reference already exists|unable to resolve reference|File exists/i.test(
              upd.stderr,
            )
          ) {
            throw gitError("CAS_CONFLICT", `ref ${ref} moved concurrently: ${upd.stderr}`);
          }
          throw gitError("IO_ERROR", `update-ref failed: ${upd.stderr}`);
        }
        return commitOid;
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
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

/**
 * `GitEngine` / `GitRepo` over the host's `git` CLI using pure raw-byte plumbing commands:
 *   - `resolveHead`: `git symbolic-ref` + `git show-ref --verify` + `git cat-file -t`
 *   - `listTree`:    `git ls-tree -r -z -l`
 *   - `walkHistory`: `git log --first-parent` + `git ls-tree`
 *   - `extractTree`: `git cat-file --batch` (raw blob bytes, immune to `.gitattributes`)
 *   - `commit`:      `git hash-object -w --stdin` + temp `GIT_INDEX_FILE` (`read-tree` /
 *                    `update-index -z --index-info` / `write-tree`) + `git commit-tree` +
 *                    `git update-ref` (atomic CAS)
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

function stripTrailingNewline(s: string): string {
  return s.replace(/\r?\n$/, "");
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
  `core.attributesFile=${NULL_CONFIG}`,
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
    input?: Uint8Array | string;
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

/** Reads a disk-backed file through an open descriptor and verifies it did not change mid-read. */
async function readUnchangedFile(filePath: string): Promise<Buffer> {
  const lstatBefore = await fs.lstat(filePath).catch((err) => {
    throw gitError("IO_ERROR", `cannot stat ${filePath}`, err);
  });
  if (!lstatBefore.isFile()) {
    throw gitError("IO_ERROR", `${filePath} is not a regular file`);
  }
  const fh = await fs.open(filePath, "r").catch((err) => {
    throw gitError("IO_ERROR", `cannot open ${filePath}`, err);
  });
  try {
    const statBefore = await fh.stat().catch((err) => {
      throw gitError("IO_ERROR", `cannot stat ${filePath}`, err);
    });
    if (!statBefore.isFile()) {
      throw gitError("IO_ERROR", `${filePath} is not a regular file`);
    }
    const body = await fh.readFile().catch((err) => {
      throw gitError("IO_ERROR", `cannot read ${filePath}`, err);
    });
    if (body.byteLength !== statBefore.size) {
      throw gitError("SOURCE_CHANGED", `${filePath} changed size during read`);
    }
    const statAfter = await fh.stat().catch((err) => {
      throw gitError("SOURCE_CHANGED", `${filePath} stat failed after read`, err);
    });
    const lstatAfter = await fs.lstat(filePath).catch((err) => {
      throw gitError("SOURCE_CHANGED", `${filePath} changed during read`, err);
    });
    const unchanged =
      statAfter.size === statBefore.size &&
      statAfter.mtimeMs === statBefore.mtimeMs &&
      lstatAfter.isFile() &&
      lstatAfter.size === statBefore.size &&
      lstatAfter.mtimeMs === statBefore.mtimeMs &&
      (process.platform === "win32" ||
        (lstatAfter.dev === statBefore.dev && lstatAfter.ino === statBefore.ino));
    if (!unchanged) {
      throw gitError("SOURCE_CHANGED", `${filePath} changed during read`);
    }
    return body;
  } finally {
    await fh.close().catch(() => undefined);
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
      const objType = await inBare(["cat-file", "-t", commitOid], { allowNonZero: true });
      if (objType.status !== 0) return null;
      if (stripTrailingNewline(objType.stdout.toString("utf8")) !== "commit") {
        throw gitError("INVALID_OID", `object ${commitOid} is not a commit`);
      }
      const res = await inBare(["rev-parse", "--verify", "--quiet", `${commitOid}^{tree}`], {
        allowNonZero: true,
      });
      if (res.status !== 0) {
        throw gitError("REPO_CORRUPT", `commit ${commitOid} tree is missing or corrupt`);
      }
      const oid = stripTrailingNewline(res.stdout.toString("utf8"));
      if (!HEX_OID.test(oid)) {
        throw gitError("REPO_CORRUPT", `commit ${commitOid} has malformed tree oid`);
      }
      return oid;
    }
    const checkCommit = await inBare(["cat-file", "-t", commitOid], { allowNonZero: true });
    if (checkCommit.status !== 0) return null;
    if (stripTrailingNewline(checkCommit.stdout.toString("utf8")) !== "commit") {
      throw gitError("INVALID_OID", `object ${commitOid} is not a commit`);
    }
    const res = await inBare(["ls-tree", "-z", commitOid, "--", prefix], {
      allowNonZero: true,
    });
    if (res.status !== 0) {
      throw gitError("REPO_CORRUPT", `ls-tree failed for ${commitOid}:${prefix}: ${res.stderr}`);
    }
    const rec = res.stdout.toString("utf8").split("\0").find(Boolean);
    if (!rec) return null;
    const tab = rec.indexOf("\t");
    if (tab === -1 || rec.slice(tab + 1) !== prefix) return null;
    const [, type, oid] = rec.slice(0, tab).trim().split(/\s+/);
    if (type !== "tree") return null;
    if (!oid || !HEX_OID.test(oid)) {
      throw gitError("REPO_CORRUPT", `malformed subtree oid for ${prefix}`);
    }
    return oid;
  }

  /** Extracts raw blob contents via `git cat-file --batch`, bypassing all worktree filters. */
  async function extractBlobsBatch(
    entries: readonly GitTreeEntry[],
    destDir: string,
  ): Promise<number> {
    if (entries.length === 0) return 0;
    const input = `${entries.map((e) => e.oid).join("\n")}\n`;
    const res = await inBare(["cat-file", "--batch"], { input });
    const buf = res.stdout;
    let offset = 0;
    let totalBytes = 0;
    for (const entry of entries) {
      const nl = buf.indexOf(0x0a, offset);
      if (nl === -1) {
        throw gitError("REPO_CORRUPT", `truncated cat-file --batch header for ${entry.oid}`);
      }
      const header = buf.subarray(offset, nl).toString("utf8");
      offset = nl + 1;
      const parts = header.split(" ");
      if (parts.length !== 3 || parts[1] !== "blob") {
        throw gitError("REPO_CORRUPT", `missing or non-blob object ${entry.oid}: ${header}`);
      }
      const size = Number(parts[2]);
      if (!Number.isSafeInteger(size) || size < 0 || offset + size > buf.byteLength) {
        throw gitError("REPO_CORRUPT", `invalid blob size for ${entry.oid}`);
      }
      const body = buf.subarray(offset, offset + size);
      offset += size;
      if (offset < buf.byteLength && buf[offset] === 0x0a) offset += 1;

      const dest = path.join(destDir, ...entry.rel.split("/"));
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, body);
      if (process.platform !== "win32" && entry.mode === "100755") {
        await fs.chmod(dest, 0o755);
      }
      totalBytes += size;
    }
    return totalBytes;
  }

  return {
    async resolveHead(): Promise<{ ref: string; commit: string | null }> {
      const sym = await inBare(["symbolic-ref", "--quiet", "HEAD"], { allowNonZero: true });
      if (sym.status !== 0) {
        throw gitError("INVALID_REF", `detached or unreadable HEAD in ${gitdir}`);
      }
      const ref = stripTrailingNewline(sym.stdout.toString("utf8"));
      await assertValidRefName(ref);

      // `show-ref --verify -- <ref>` matches ONLY the exact full ref name (never falls back to
      // `refs/tags/<ref>` or peels annotated tags).
      const shown = await inBare(["show-ref", "--verify", "--", ref], { allowNonZero: true });
      if (shown.status === 0) {
        const line = stripTrailingNewline(shown.stdout.toString("utf8"));
        const space = line.indexOf(" ");
        const oid = space === -1 ? "" : line.slice(0, space);
        const matchedRef = space === -1 ? "" : line.slice(space + 1);
        if (!HEX_OID.test(oid) || matchedRef !== ref) {
          throw gitError("INVALID_REF", `corrupt ref ${ref}`);
        }
        const objType = await inBare(["cat-file", "-t", oid], { allowNonZero: true });
        if (
          objType.status !== 0 ||
          stripTrailingNewline(objType.stdout.toString("utf8")) !== "commit"
        ) {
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

      const checkStart = await inBare(["cat-file", "-t", opts.fromCommit], { allowNonZero: true });
      if (checkStart.status !== 0) return [];
      if (stripTrailingNewline(checkStart.stdout.toString("utf8")) !== "commit") {
        throw gitError("INVALID_OID", `object ${opts.fromCommit} is not a commit`);
      }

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
      if (log.status !== 0) {
        throw gitError("REPO_CORRUPT", `git log failed from ${opts.fromCommit}: ${log.stderr}`);
      }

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

      const totalBytes = await extractBlobsBatch(wanted, opts.destDir);
      return { files: wanted.map((e) => e.rel), totalBytes };
    },

    async commit(input: GitCommitInput): Promise<string> {
      // Snapshot ALL inputs synchronously before any `await` so mutating `input` (or its nested
      // arrays/buffers) during async I/O or `beforeMoveRef` cannot diverge validation from staging.
      const ref = input.ref;
      const parent = input.parent;
      const prefix = input.prefix;
      const changeKind = input.change.kind;
      const rawFiles: readonly GitCommitFile[] =
        input.change.kind === "replace" ? (input.change.files ?? []) : input.change.upsert;
      const filesToWrite: GitCommitFile[] = rawFiles.map((f) => ({
        rel: f.rel,
        mode: f.mode,
        source:
          f.source.kind === "file"
            ? { kind: "file", path: f.source.path }
            : { kind: "bytes", body: Buffer.from(f.source.body) },
      }));
      const removeList: string[] = input.change.kind === "patch" ? [...input.change.remove] : [];
      const message = input.message;
      const author = { name: input.author.name, email: input.author.email };
      const committer = { name: input.committer.name, email: input.committer.email };
      const when = { seconds: input.when.seconds, offset: input.when.offset };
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
        if (stripTrailingNewline(checkParent.stdout.toString("utf8")) !== "commit") {
          throw gitError("INVALID_OID", `parent ${parent} is not a commit`);
        }
      }

      validateFilePaths(filesToWrite.map((f) => f.rel));
      for (const rel of removeList) {
        if (!isSafeRelPath(rel)) throw gitError("INVALID_PATH", `unsafe remove path: ${rel}`);
      }

      // Check prefix ancestor file conflicts WITHOUT `-d` (so blobs are never hidden), and match
      // gitoxide's `check_prefix_ancestors`: only a non-empty `replace` may replace a terminal
      // file at `prefix`, while empty `replace` / `patch` on a file-conflicting prefix is a no-op
      // (removing_only) or rejects with INVALID_PATH.
      let prefixBlockedForRemoval = false;
      if (parent !== null && prefix !== "") {
        const removingOnly = filesToWrite.length === 0;
        const allowReplaceTerminal = changeKind === "replace" && filesToWrite.length > 0;
        const segs = prefix.split("/");
        for (let i = 1; i <= segs.length; i++) {
          const cand = segs.slice(0, i).join("/");
          const ls = await inBare(["ls-tree", "-z", parent, "--", cand], { allowNonZero: true });
          if (ls.status !== 0) {
            throw gitError("REPO_CORRUPT", `ls-tree failed for ${parent}:${cand}: ${ls.stderr}`);
          }
          const rec = ls.stdout.toString("utf8").split("\0").find(Boolean);
          if (!rec) break;
          const tab = rec.indexOf("\t");
          if (tab === -1 || rec.slice(tab + 1) !== cand) break;
          const [, type] = rec.slice(0, tab).trim().split(/\s+/);
          if (type !== "tree") {
            if (i === segs.length && allowReplaceTerminal) break;
            if (removingOnly) {
              prefixBlockedForRemoval = true;
              break;
            }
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
        const inIdx = (args: string[], opts?: Parameters<typeof runGit>[2]) =>
          inBare(
            [
              "-c",
              "core.protectNTFS=false",
              "-c",
              "core.bare=false",
              "--work-tree",
              stageDir,
              ...args,
            ],
            {
              ...opts,
              extraEnv: { ...idxEnv, ...opts?.extraEnv },
            },
          );

        if (parent !== null) {
          await inIdx(["read-tree", parent]);
        } else {
          await inIdx(["read-tree", "--empty"]);
        }

        const toFullRel = (rel: string) => (prefix ? `${prefix}/${rel}` : rel);
        const fullRels = filesToWrite.map((f) => toFullRel(f.rel));

        if (parent !== null && !prefixBlockedForRemoval) {
          if (changeKind === "replace") {
            await inIdx([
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
            const toRemove = [...removeList.map(toFullRel), ...fullRels];
            if (toRemove.length > 0) {
              await inIdx([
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
            await inIdx(["update-index", "--force-remove", "--", ...ancestorFiles]);
          }
        }

        if (filesToWrite.length > 0) {
          // Hash raw bytes directly into ODB (`--stdin`, no filters) and feed exact modes + OIDs
          // into the temp index via `update-index -z --index-info`.
          const indexLines: string[] = [];
          for (const f of filesToWrite) {
            const body =
              f.source.kind === "file" ? await readUnchangedFile(f.source.path) : f.source.body;
            const hashed = await inBare(["hash-object", "-w", "--stdin"], { input: body });
            const blobOid = stripTrailingNewline(hashed.stdout.toString("utf8"));
            if (!HEX_OID.test(blobOid)) {
              throw gitError("IO_ERROR", `hash-object returned invalid oid: ${blobOid}`);
            }
            const mode = f.mode === "100755" ? "100755" : "100644";
            indexLines.push(`${mode} ${blobOid}\t${toFullRel(f.rel)}\0`);
          }
          await inIdx(["update-index", "-z", "--index-info"], {
            input: Buffer.from(indexLines.join(""), "utf8"),
          });
        }

        const treeOid = stripTrailingNewline(
          (await inBare(["write-tree"], { extraEnv: idxEnv })).stdout.toString("utf8"),
        );
        const whenStr = `@${Math.trunc(when.seconds)} ${zoneOf(when.offset)}`;
        const commitArgs = ["commit-tree", treeOid, ...(parent !== null ? ["-p", parent] : [])];
        const commitOid = stripTrailingNewline(
          (
            await inBare(commitArgs, {
              input: Buffer.from(message, "utf8"),
              extraEnv: {
                GIT_AUTHOR_NAME: author.name,
                GIT_AUTHOR_EMAIL: author.email,
                GIT_AUTHOR_DATE: whenStr,
                GIT_COMMITTER_NAME: committer.name,
                GIT_COMMITTER_EMAIL: committer.email,
                GIT_COMMITTER_DATE: whenStr,
              },
            })
          ).stdout.toString("utf8"),
        );

        if (beforeMoveRef !== undefined) {
          await beforeMoveRef.call(input, { commit: commitOid, tree: treeOid });
        }

        const upd = await inBare(["update-ref", "--no-deref", ref, commitOid, parent ?? ZERO_OID], {
          allowNonZero: true,
        });
        if (upd.status !== 0) {
          if (
            /is at .* but expected|reference already exists|unable to resolve reference '[^']*'(?:\s*$)|Unable to create '[^']*\.lock': File exists/i.test(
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

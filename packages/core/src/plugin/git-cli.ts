/**
 * Shared pure-plumbing `GitEngine` / `GitRepo` over any Git CLI executable (system `git` or
 * packaged `dugite`).
 *
 * Uses zero `git worktree`, isolates host/system `.gitconfig` and ambient `GIT_*` env vars,
 * reuses one persistent `git cat-file --batch` worker per opened `GitRepo`, hashes disk files
 * via `git hash-object -w --stdin-paths` (zero full-file JS heap buffering), builds trees in a
 * throwaway `GIT_INDEX_FILE`, extracts directly via `checkout-index`, and advances refs
 * atomically via `git update-ref --no-deref`.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import crypto from "node:crypto";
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
} from "./git.js";

export interface CliGitProgram {
  program: string;
  execPath?: string;
}

const ZERO_OID = "0".repeat(40);
const NULL_CONFIG = process.platform === "win32" ? "NUL" : "/dev/null";

function isolatedEnv(git: CliGitProgram, extraEnv?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!/^GIT_/i.test(name)) env[name] = value;
  }
  if (git.execPath !== undefined) env.GIT_EXEC_PATH = git.execPath;
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = NULL_CONFIG;
  env.GIT_TERMINAL_PROMPT = "0";
  return extraEnv === undefined ? env : { ...env, ...extraEnv };
}

function baseGitArgs(gitdir: string): string[] {
  return [
    "--git-dir",
    gitdir,
    "--no-replace-objects",
    "-c",
    `core.hooksPath=${path.join(gitdir, "HEAD")}`,
    "-c",
    "safe.directory=*",
    "-c",
    "core.autocrlf=false",
    "-c",
    "core.safecrlf=false",
    "-c",
    "core.symlinks=false",

    "-c",
    "commit.gpgsign=false",
    "-c",
    "i18n.commitEncoding=utf-8",
    "-c",
    "gc.auto=0",
  ];
}

function startGit(
  git: CliGitProgram,
  gitdir: string,
  args: string[],
  extraEnv?: NodeJS.ProcessEnv,
): ChildProcessWithoutNullStreams {
  return spawn(git.program, [...baseGitArgs(gitdir), ...args], {
    env: isolatedEnv(git, extraEnv),
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

function runGit(
  git: CliGitProgram,
  gitdir: string,
  args: string[],
  opts: { input?: Uint8Array; env?: NodeJS.ProcessEnv; allowNonZero?: boolean } = {},
): Promise<{ status: number; stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = startGit(git, gitdir, args, opts.env);
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", (err) => reject(err));
    child.stdin.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code !== "EPIPE") reject(err);
    });
    child.on("close", (code, signal) => {
      if (signal !== null) {
        reject(new Error(`git ${args[0] ?? ""}: killed by ${signal}`));
        return;
      }
      const status = code ?? -1;
      const outBuf = Buffer.concat(stdout);
      const errText = Buffer.concat(stderr).toString("utf8").trim();
      if (status === 0 || opts.allowNonZero) {
        resolve({ status, stdout: outBuf, stderr: errText });
      } else {
        reject(new Error(`git ${args[0] ?? ""}: ${errText || `exit ${status}`}`));
      }
    });
    if (opts.input !== undefined) child.stdin.end(opts.input);
    else child.stdin.end();
  });
}

function gitError(code: GitErrorCode, message: string, cause?: unknown): GitError {
  return Object.assign(new Error(message, cause !== undefined ? { cause } : undefined), { code });
}

function isHexOid(s: string): boolean {
  return /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(s);
}

function isValidRefName(ref: string): boolean {
  if (!ref.startsWith("refs/") || ref.endsWith("/") || ref.endsWith(".")) return false;
  if (
    ref.includes("..") ||
    ref.includes("//") ||
    ref.includes("@{") ||
    ref.includes("\\") ||
    /[\x00-\x20\x7f~^:?*[\]]/.test(ref)
  ) {
    return false;
  }
  const parts = ref.split("/");
  if (parts.length < 3) return false;
  return parts.every((seg) => seg !== "" && !seg.startsWith(".") && !seg.endsWith(".lock"));
}

function isSafeRelPath(rel: string): boolean {
  if (
    rel === "" ||
    rel.startsWith("/") ||
    rel.endsWith("/") ||
    rel.includes("\\") ||
    rel.includes("\0")
  ) {
    return false;
  }
  return rel
    .split("/")
    .every((seg) => seg !== "" && seg !== "." && seg !== ".." && seg.toLowerCase() !== ".git");
}

function zoneOf(offset: number): string {
  const truncated = Math.trunc(offset);
  const abs = Math.abs(truncated);
  const sign = truncated >= 0 ? "+" : "-";
  const hours = String(Math.floor(abs / 60)).padStart(2, "0");
  const mins = String(abs % 60).padStart(2, "0");
  return `${sign}${hours}${mins}`;
}

/** Git C-style quoting for `--stdin-paths` when a path contains quotes, backslashes, or newlines. */
function quoteStdinPath(filePath: string): string {
  if (!/["\\\n\r\t]/.test(filePath) && !filePath.startsWith('"')) return filePath;
  const escaped = filePath
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return `"${escaped}"`;
}

interface RawTreeEntry {
  mode: string;
  name: string;
  oid: string;
}

function parseTree(oid: string, body: Buffer): RawTreeEntry[] {
  const out: RawTreeEntry[] = [];
  let i = 0;
  while (i < body.length) {
    const sp = body.indexOf(0x20, i);
    if (sp === -1) throw gitError("REPO_CORRUPT", `malformed tree ${oid}`);
    const mode = body.subarray(i, sp).toString("ascii");
    const nul = body.indexOf(0, sp + 1);
    if (nul === -1 || nul + 21 > body.length) {
      throw gitError("REPO_CORRUPT", `malformed tree ${oid}`);
    }
    const name = body.subarray(sp + 1, nul).toString("utf8");
    const entryOid = body.subarray(nul + 1, nul + 21).toString("hex");
    out.push({ mode, name, oid: entryOid });
    i = nul + 21;
  }
  return out;
}

interface RawCommit {
  tree: string;
  parents: string[];
  committerTime: number;
}

function parseCommit(oid: string, body: Buffer): RawCommit {
  const text = body.toString("utf8");
  const split = text.indexOf("\n\n");
  const header = split === -1 ? text : text.slice(0, split);
  let tree = "";
  const parents: string[] = [];
  let committerTime = 0;
  for (const line of header.split("\n")) {
    if (line.startsWith("tree ")) {
      tree = line.slice(5).trim();
    } else if (line.startsWith("parent ")) {
      parents.push(line.slice(7).trim());
    } else if (line.startsWith("committer ")) {
      const m = /\s(-?\d+)\s+[+-]\d{4}$/.exec(line);
      if (m) committerTime = Number(m[1]);
    }
  }
  if (!isHexOid(tree)) {
    throw gitError("REPO_CORRUPT", `commit ${oid} is missing a valid tree header`);
  }
  return { tree, parents, committerTime };
}

class CatFileBatch {
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending: Buffer[] = [];
  private waiting: Array<{
    resolve: (v: { type: string; body: Buffer } | null) => void;
    reject: (e: Error) => void;
  }> = [];
  private failed: Error | null = null;

  constructor(
    private readonly git: CliGitProgram,
    private readonly gitdir: string,
  ) {}

  private ensureStarted(): ChildProcessWithoutNullStreams {
    if (this.child !== null) return this.child;
    const child = startGit(this.git, this.gitdir, ["cat-file", "--batch"]);
    this.child = child;
    const stderr: Buffer[] = [];
    child.stderr.on("data", (c: Buffer) => stderr.push(c));
    child.stdout.on("data", (chunk: Buffer) => {
      this.pending.push(chunk);
      this.drain();
    });
    child.on("error", (err) => this.failAll(gitError("IO_ERROR", `cat-file failed`, err)));
    child.on("close", (code, signal) => {
      this.child = null;
      if (this.waiting.length > 0) {
        const msg = Buffer.concat(stderr).toString("utf8").trim();
        this.failAll(
          gitError("IO_ERROR", `cat-file --batch closed unexpectedly (${signal ?? code}): ${msg}`),
        );
      }
    });
    return child;
  }

  private failAll(err: Error): void {
    this.failed = err;
    for (const w of this.waiting.splice(0)) w.reject(err);
  }

  private drain(): void {
    let buf = this.pending.length === 1 ? this.pending[0]! : Buffer.concat(this.pending);
    while (this.waiting.length > 0) {
      const nl = buf.indexOf(0x0a);
      if (nl === -1) break;
      const header = buf.subarray(0, nl).toString("utf8");
      const parts = header.split(" ");
      if (parts[1] === "missing" || parts.length < 3) {
        buf = buf.subarray(nl + 1);
        this.waiting.shift()!.resolve(null);
        continue;
      }
      const type = parts[1]!;
      const len = Number(parts[2]);
      const end = nl + 1 + len;
      if (buf.length < end + 1) break;
      const body = Buffer.from(buf.subarray(nl + 1, end));
      buf = buf.subarray(end + 1);
      this.waiting.shift()!.resolve({ type, body });
    }
    this.pending = buf.length === 0 ? [] : [buf];
  }

  read(oid: string): Promise<{ type: string; body: Buffer } | null> {
    if (this.failed !== null) return Promise.reject(this.failed);
    const child = this.ensureStarted();
    return new Promise((resolve, reject) => {
      this.waiting.push({ resolve, reject });
      child.stdin.write(`${oid}\n`);
    });
  }

  async close(): Promise<void> {
    const child = this.child;
    if (child === null) return;
    this.child = null;
    await new Promise<void>((resolve) => {
      child.once("close", () => resolve());
      child.stdin.end();
    });
  }
}

async function resolveHeadFs(gitdir: string): Promise<{ ref: string; commit: string | null }> {
  let headRaw: string;
  try {
    headRaw = (await fs.readFile(path.join(gitdir, "HEAD"), "utf8")).trim();
  } catch (err) {
    throw gitError("INVALID_REF", `cannot read HEAD in ${gitdir}`, err);
  }
  const match = /^ref: (.+)$/.exec(headRaw);
  if (!match || !match[1] || !isValidRefName(match[1])) {
    throw gitError("INVALID_REF", `${gitdir} has a detached or unreadable HEAD`);
  }
  const ref = match[1];
  try {
    const loose = (await fs.readFile(path.join(gitdir, ref), "utf8")).trim();
    if (!isHexOid(loose)) {
      throw gitError("INVALID_REF", `${ref} in ${gitdir} is not a commit id`);
    }
    return { ref, commit: loose };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      if ((err as { code?: unknown }).code === "INVALID_REF") throw err;
      throw gitError("IO_ERROR", `cannot read ${ref}`, err);
    }
  }
  let packedText: string;
  try {
    packedText = await fs.readFile(path.join(gitdir, "packed-refs"), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { ref, commit: null };
    throw gitError("IO_ERROR", `cannot read packed-refs`, err);
  }
  for (const rawLine of packedText.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    if (line === "" || line.startsWith("#") || line.startsWith("^")) continue;
    const sp = line.indexOf(" ");
    if (sp === -1) continue;
    const oid = line.slice(0, sp);
    const name = line.slice(sp + 1).trim();
    if (name !== ref) continue;
    if (!isHexOid(oid)) {
      throw gitError("INVALID_REF", `${ref} in packed-refs is not a commit id`);
    }
    return { ref, commit: oid };
  }
  return { ref, commit: null };
}

function parseLsTreeZ(stdout: Buffer, withSize: boolean): GitTreeEntry[] {
  const entries: GitTreeEntry[] = [];
  let start = 0;
  while (start < stdout.length) {
    const nul = stdout.indexOf(0, start);
    if (nul === -1) break;
    const rec = stdout.subarray(start, nul);
    start = nul + 1;
    const tab = rec.indexOf(0x09);
    if (tab === -1) continue;
    const meta = rec.subarray(0, tab).toString("utf8").trim().split(/\s+/);
    const rel = rec.subarray(tab + 1).toString("utf8");
    const mode = meta[0]!;
    const type = meta[1]!;
    const oid = meta[2]!;
    if (type !== "blob") continue;
    const entry: GitTreeEntry = {
      rel,
      oid,
      mode: (mode === "100755" ? "100755" : "100644") as GitFileMode,
    };
    if (withSize && meta[3] !== undefined && meta[3] !== "-") {
      entry.size = Number(meta[3]);
    }
    entries.push(entry);
  }
  return entries;
}

function openCliRepo(git: CliGitProgram, gitdir: string): GitRepo {
  let closed = false;
  const batch = new CatFileBatch(git, gitdir);

  const ensureOpen = () => {
    if (closed) throw gitError("IO_ERROR", "GitRepo has been closed");
  };

  async function subtreeOid(commitOid: string, prefix: string): Promise<string | null> {
    const obj = await batch.read(commitOid);
    if (obj === null || obj.type !== "commit") return null;
    let tree = parseCommit(commitOid, obj.body).tree;
    if (prefix === "") return tree;
    for (const seg of prefix.split("/")) {
      const tObj = await batch.read(tree);
      if (tObj === null || tObj.type !== "tree") {
        throw gitError("REPO_CORRUPT", `tree ${tree} is missing`);
      }
      const entry = parseTree(tree, tObj.body).find((e) => e.name === seg);
      if (entry === undefined || (entry.mode !== "40000" && entry.mode !== "040000")) {
        return null;
      }
      tree = entry.oid;
    }
    return tree;
  }

  async function hashCommitFiles(
    files: readonly GitCommitFile[],
  ): Promise<Array<{ rel: string; oid: string; mode: GitFileMode }>> {
    const out: Array<{ rel: string; oid: string; mode: GitFileMode }> = new Array(files.length);
    const fileItems: Array<{
      idx: number;
      rel: string;
      filePath: string;
      mode: GitFileMode;
      expectedSize: number;
    }> = [];

    for (let i = 0; i < files.length; i++) {
      const f = files[i]!;
      if (!isSafeRelPath(f.rel)) {
        throw gitError("INVALID_PATH", `unsafe path: ${f.rel}`);
      }
      const mode: GitFileMode = f.mode === "100755" ? "100755" : "100644";
      if (f.source.kind === "file") {
        let st;
        try {
          st = await fs.lstat(f.source.path);
        } catch (err) {
          throw gitError("IO_ERROR", `cannot stat ${f.source.path}`, err);
        }
        if (!st.isFile() || st.isSymbolicLink()) {
          throw gitError("IO_ERROR", `${f.source.path} is not a regular file`);
        }
        fileItems.push({
          idx: i,
          rel: f.rel,
          filePath: f.source.path,
          mode,
          expectedSize: st.size,
        });
      } else {
        const res = await runGit(git, gitdir, ["hash-object", "-w", "--stdin"], {
          input: f.source.body,
        });
        out[i] = { rel: f.rel, oid: res.stdout.toString("utf8").trim(), mode };
      }
    }

    if (fileItems.length > 0) {
      // Batch all disk files in one `git hash-object -w --stdin-paths` process (zero JS heap buffering).
      const pathList = fileItems.map((item) => `${quoteStdinPath(item.filePath)}\n`).join("");
      let res;
      try {
        res = await runGit(git, gitdir, ["hash-object", "-w", "--stdin-paths"], {
          input: Buffer.from(pathList, "utf8"),
        });
      } catch (err) {
        throw gitError("IO_ERROR", `hash-object failed: ${(err as Error).message}`, err);
      }
      const oids = res.stdout.toString("utf8").trim().split(/\r?\n/);
      if (oids.length !== fileItems.length) {
        throw gitError(
          "IO_ERROR",
          `hash-object returned ${oids.length} oids for ${fileItems.length} files`,
        );
      }
      for (let j = 0; j < fileItems.length; j++) {
        const item = fileItems[j]!;
        const oid = oids[j]!.trim();
        const stAfter = await fs.lstat(item.filePath).catch(() => null);
        if (stAfter === null || !stAfter.isFile() || stAfter.size !== item.expectedSize) {
          throw gitError("SOURCE_CHANGED", `${item.filePath} changed during read`);
        }
        out[item.idx] = { rel: item.rel, oid, mode: item.mode };
      }
    }
    return out;
  }

  return {
    async resolveHead() {
      ensureOpen();
      return resolveHeadFs(gitdir);
    },

    async listTree(
      commitOid: string,
      prefix: string,
      opts?: { withSize?: boolean },
    ): Promise<GitTreeEntry[] | null> {
      ensureOpen();
      if (!isHexOid(commitOid)) throw gitError("INVALID_OID", `invalid commit oid: ${commitOid}`);
      if (prefix !== "" && !isSafeRelPath(prefix)) {
        throw gitError("INVALID_PATH", `unsafe prefix: ${prefix}`);
      }
      const tree = await subtreeOid(commitOid, prefix);
      if (tree === null) return null;
      const args = opts?.withSize
        ? ["ls-tree", "-r", "-l", "-z", tree]
        : ["ls-tree", "-r", "-z", tree];
      const res = await runGit(git, gitdir, args);
      return parseLsTreeZ(res.stdout, opts?.withSize === true);
    },

    async walkHistory(opts: GitWalkHistoryOptions): Promise<GitHistoryEntry[]> {
      ensureOpen();
      if (!isHexOid(opts.fromCommit)) {
        throw gitError("INVALID_OID", `invalid commit oid: ${opts.fromCommit}`);
      }
      if (opts.limit <= 0 || opts.maxWalk <= 0) return [];
      const out: GitHistoryEntry[] = [];
      let oid: string | null = opts.fromCommit;
      let tree = await subtreeOid(opts.fromCommit, opts.prefix);
      const current = tree;
      let oldest: { commit: string; committerTime: number } | null = null;
      let walked = 0;

      while (oid !== null && tree !== null && out.length < opts.limit && walked < opts.maxWalk) {
        walked += 1;
        const obj = await batch.read(oid);
        if (obj === null || obj.type !== "commit") break;
        const record = parseCommit(oid, obj.body);
        oldest = { commit: oid, committerTime: record.committerTime };
        const parent = record.parents[0] ?? null;
        const before = parent === null ? null : await subtreeOid(parent, opts.prefix);
        if (before !== tree) {
          out.push({ commit: oid, tree, committerTime: record.committerTime });
        }
        oid = parent;
        tree = before;
      }
      if (out.length === 0 && current !== null && oldest !== null) {
        out.push({ commit: oldest.commit, tree: current, committerTime: oldest.committerTime });
      }
      return out;
    },

    async extractTree(opts: GitExtractTreeOptions): Promise<GitExtractTreeResult> {
      ensureOpen();
      if (!isHexOid(opts.commitOid)) {
        throw gitError("INVALID_OID", `invalid commit oid: ${opts.commitOid}`);
      }
      if (opts.prefix !== "" && !isSafeRelPath(opts.prefix)) {
        throw gitError("INVALID_PATH", `unsafe prefix: ${opts.prefix}`);
      }
      let onlySet: Set<string> | null = null;
      if (opts.onlyPaths !== undefined) {
        onlySet = new Set();
        for (const p of opts.onlyPaths) {
          if (!isSafeRelPath(p)) throw gitError("INVALID_PATH", `unsafe onlyPaths entry: ${p}`);
          onlySet.add(p);
        }
      }

      // Validate destDir is empty (or create it).
      const st = await fs.lstat(opts.destDir).catch(() => null);
      if (st !== null) {
        if (!st.isDirectory() || st.isSymbolicLink()) {
          throw gitError("DEST_NOT_EMPTY", `${opts.destDir} exists and is not a directory`);
        }
        const existing = await fs.readdir(opts.destDir);
        if (existing.length > 0) {
          throw gitError("DEST_NOT_EMPTY", `${opts.destDir} is not empty`);
        }
      } else {
        await fs.mkdir(opts.destDir, { recursive: true });
      }

      const listed = await this.listTree(opts.commitOid, opts.prefix, { withSize: true });
      if (listed === null) return { files: [], totalBytes: 0 };

      const selected = onlySet === null ? listed : listed.filter((e) => onlySet!.has(e.rel));
      for (const e of selected) {
        if (!isSafeRelPath(e.rel)) {
          throw gitError("INVALID_PATH", `tree entry has unsafe path: ${e.rel}`);
        }
      }
      if (selected.length === 0) return { files: [], totalBytes: 0 };

      const tmpIndex = path.join(
        os.tmpdir(),
        `penguin-gitcli-idx-${crypto.randomBytes(8).toString("hex")}`,
      );
      try {
        const indexInfo = selected.map((e) => `${e.mode} ${e.oid}\t${e.rel}\0`).join("");
        await runGit(git, gitdir, ["update-index", "-z", "--index-info"], {
          input: Buffer.from(indexInfo, "utf8"),
          env: { GIT_INDEX_FILE: tmpIndex },
        });
        await runGit(
          git,
          gitdir,
          [
            "-c",
            "core.protectNTFS=true",
            "--work-tree",
            opts.destDir,
            "checkout-index",
            "-a",
            "-f",
          ],
          { env: { GIT_INDEX_FILE: tmpIndex } },
        );
      } finally {
        await fs.rm(tmpIndex, { force: true }).catch(() => undefined);
      }

      const totalBytes = selected.reduce((sum, e) => sum + (e.size ?? 0), 0);
      return { files: selected.map((e) => e.rel), totalBytes };
    },

    async commit(input: GitCommitInput): Promise<string> {
      ensureOpen();
      if (!isValidRefName(input.ref)) {
        throw gitError("INVALID_REF", `invalid ref name: ${input.ref}`);
      }
      if (input.prefix !== "" && !isSafeRelPath(input.prefix)) {
        throw gitError("INVALID_PATH", `unsafe prefix: ${input.prefix}`);
      }
      if (input.parent !== null) {
        if (!isHexOid(input.parent)) {
          throw gitError("INVALID_OID", `invalid parent oid: ${input.parent}`);
        }
        const pObj = await batch.read(input.parent);
        if (pObj === null || pObj.type !== "commit") {
          throw gitError("PARENT_NOT_FOUND", `parent ${input.parent} is not in repository`);
        }
      }

      const readTreeEntries = async (oid: string | null): Promise<RawTreeEntry[]> => {
        if (oid === null) return [];
        const obj = await batch.read(oid);
        if (obj === null || obj.type !== "tree") {
          throw gitError("REPO_CORRUPT", `tree ${oid} is missing`);
        }
        return parseTree(oid, obj.body);
      };

      const writeTreeObject = async (entries: RawTreeEntry[]): Promise<string> => {
        const sorted = [...entries].sort((a, b) => {
          const aTree = a.mode === "40000" || a.mode === "040000";
          const bTree = b.mode === "40000" || b.mode === "040000";
          return Buffer.compare(
            Buffer.from(aTree ? `${a.name}/` : a.name, "utf8"),
            Buffer.from(bTree ? `${b.name}/` : b.name, "utf8"),
          );
        });
        const chunks: Buffer[] = [];
        for (const e of sorted) {
          const mode = e.mode === "040000" ? "40000" : e.mode;
          chunks.push(Buffer.from(`${mode} ${e.name}\0`, "utf8"), Buffer.from(e.oid, "hex"));
        }
        const res = await runGit(git, gitdir, ["hash-object", "-w", "-t", "tree", "--stdin"], {
          input: Buffer.concat(chunks),
        });
        return res.stdout.toString("utf8").trim();
      };

      type BuildNode = Map<string, { mode: GitFileMode; oid: string } | BuildNode>;
      const writeBuildNode = async (node: BuildNode): Promise<string | null> => {
        if (node.size === 0) return null;
        const entries: RawTreeEntry[] = [];
        for (const [name, val] of node) {
          if (val instanceof Map) {
            const sub = await writeBuildNode(val);
            if (sub !== null) entries.push({ mode: "40000", name, oid: sub });
          } else {
            entries.push({ mode: val.mode, name, oid: val.oid });
          }
        }
        return entries.length === 0 ? null : writeTreeObject(entries);
      };

      const buildTreeFromFiles = async (
        files: ReadonlyArray<{ rel: string; oid: string; mode: GitFileMode }>,
      ): Promise<string | null> => {
        if (files.length === 0) return null;
        const root: BuildNode = new Map();
        for (const f of files) {
          const segs = f.rel.split("/");
          let cur = root;
          for (let i = 0; i < segs.length - 1; i++) {
            const seg = segs[i]!;
            const existing = cur.get(seg);
            if (existing instanceof Map) {
              cur = existing;
            } else {
              const next: BuildNode = new Map();
              cur.set(seg, next);
              cur = next;
            }
          }
          cur.set(segs[segs.length - 1]!, { mode: f.mode, oid: f.oid });
        }
        return writeBuildNode(root);
      };

      const applyPatchTree = async (
        baseOid: string | null,
        upserts: ReadonlyArray<{ rel: string; oid: string; mode: GitFileMode }>,
        removes: readonly string[],
      ): Promise<string | null> => {
        const entries = new Map<string, RawTreeEntry>();
        for (const e of await readTreeEntries(baseOid)) entries.set(e.name, e);

        const removeByHead = new Map<string, string[]>();
        for (const rel of removes) {
          const slash = rel.indexOf("/");
          if (slash === -1) {
            entries.delete(rel);
          } else {
            const head = rel.slice(0, slash);
            const rest = rel.slice(slash + 1);
            const list = removeByHead.get(head) ?? [];
            list.push(rest);
            removeByHead.set(head, list);
          }
        }

        const upsertByHead = new Map<
          string,
          Array<{ rel: string; oid: string; mode: GitFileMode }>
        >();
        for (const f of upserts) {
          const slash = f.rel.indexOf("/");
          if (slash === -1) {
            entries.set(f.rel, { mode: f.mode, name: f.rel, oid: f.oid });
          } else {
            const head = f.rel.slice(0, slash);
            const rest = f.rel.slice(slash + 1);
            const list = upsertByHead.get(head) ?? [];
            list.push({ rel: rest, oid: f.oid, mode: f.mode });
            upsertByHead.set(head, list);
          }
        }

        const childHeads = new Set([...removeByHead.keys(), ...upsertByHead.keys()]);
        for (const head of childHeads) {
          const existing = entries.get(head);
          const childBase =
            existing !== undefined && (existing.mode === "40000" || existing.mode === "040000")
              ? existing.oid
              : null;
          const nextOid = await applyPatchTree(
            childBase,
            upsertByHead.get(head) ?? [],
            removeByHead.get(head) ?? [],
          );
          if (nextOid === null) entries.delete(head);
          else entries.set(head, { mode: "40000", name: head, oid: nextOid });
        }
        return entries.size === 0 ? null : writeTreeObject([...entries.values()]);
      };

      const spliceTree = async (
        baseOid: string | null,
        prefixSegs: readonly string[],
        newSubtreeOid: string | null,
      ): Promise<string | null> => {
        if (prefixSegs.length === 0) return newSubtreeOid;
        const head = prefixSegs[0]!;
        const entries = new Map<string, RawTreeEntry>();
        for (const e of await readTreeEntries(baseOid)) entries.set(e.name, e);
        const existing = entries.get(head);
        const childBase =
          existing !== undefined && (existing.mode === "40000" || existing.mode === "040000")
            ? existing.oid
            : null;
        const nextChild = await spliceTree(childBase, prefixSegs.slice(1), newSubtreeOid);
        if (nextChild === null) entries.delete(head);
        else entries.set(head, { mode: "40000", name: head, oid: nextChild });
        return entries.size === 0 ? null : writeTreeObject([...entries.values()]);
      };

      const parentRootTree = input.parent !== null ? await subtreeOid(input.parent, "") : null;
      const prefixSegs = input.prefix === "" ? [] : input.prefix.split("/");
      let nextSubtree: string | null;
      if (input.change.kind === "replace") {
        if (input.change.files === null) {
          nextSubtree = null;
        } else {
          const hashed = await hashCommitFiles(input.change.files);
          nextSubtree = await buildTreeFromFiles(hashed);
        }
      } else {
        for (const rel of input.change.remove) {
          if (!isSafeRelPath(rel)) throw gitError("INVALID_PATH", `unsafe remove path: ${rel}`);
        }
        const hashed = await hashCommitFiles(input.change.upsert);
        const existingSubtree =
          input.parent !== null ? await subtreeOid(input.parent, input.prefix) : null;
        nextSubtree = await applyPatchTree(existingSubtree, hashed, input.change.remove);
      }

      const spliced = await spliceTree(parentRootTree, prefixSegs, nextSubtree);
      const treeOid = spliced ?? (await writeTreeObject([]));

      const when = `@${Math.trunc(input.when.seconds)} ${zoneOf(input.when.offset)}`;
      const commitArgs =
        input.parent !== null
          ? ["commit-tree", treeOid, "-p", input.parent]
          : ["commit-tree", treeOid];
      const ct = await runGit(git, gitdir, commitArgs, {
        input: Buffer.from(input.message, "utf8"),
        env: {
          GIT_AUTHOR_NAME: input.author.name,
          GIT_AUTHOR_EMAIL: input.author.email,
          GIT_AUTHOR_DATE: when,
          GIT_COMMITTER_NAME: input.committer.name,
          GIT_COMMITTER_EMAIL: input.committer.email,
          GIT_COMMITTER_DATE: when,
        },
      });
      const commitOid = ct.stdout.toString("utf8").trim();

      if (input.beforeMoveRef !== undefined) {
        await input.beforeMoveRef({ commit: commitOid, tree: treeOid });
      }

      const expectedOld = input.parent ?? ZERO_OID;
      const upd = await runGit(
        git,
        gitdir,
        ["update-ref", "--no-deref", input.ref, commitOid, expectedOld],
        { allowNonZero: true },
      );
      if (upd.status !== 0) {
        throw gitError(
          "CAS_CONFLICT",
          `ref update refused for ${input.ref}: ${upd.stderr || `exit ${upd.status}`}`,
        );
      }
      return commitOid;
    },

    async close(): Promise<void> {
      closed = true;
      await batch.close();
    },
  };
}

export function createCliGitEngine(
  git: CliGitProgram,
  version: string,
  label = "cli plumbing",
): GitEngine {
  return {
    name: `git ${version} (${label})`,
    async open(gitdir: string): Promise<GitRepo> {
      const st = await fs.stat(gitdir).catch((err) => {
        throw gitError("IO_ERROR", `cannot open repository ${gitdir}`, err);
      });
      if (!st.isDirectory()) {
        throw gitError("IO_ERROR", `${gitdir} is not a directory`);
      }
      return openCliRepo(git, gitdir);
    },
  };
}

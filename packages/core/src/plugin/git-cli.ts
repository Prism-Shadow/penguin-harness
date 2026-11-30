/**
 * Shared pure-plumbing `GitEngine` / `GitRepo` over any Git CLI executable (system `git` or
 * packaged `dugite`).
 *
 * Uses zero `git worktree` and zero temporary index files, isolates host/system `.gitconfig` and
 * ambient `GIT_*` env vars, reuses one persistent `git cat-file --batch` worker per opened
 * `GitRepo`, streams disk sources straight into `git hash-object -w --no-filters --stdin` and
 * extracts raw blobs directly to exclusive files (`"wx"`), builds trees/commits natively via
 * `git hash-object -w -t tree|commit`, and advances refs atomically via interactive
 * `git update-ref --no-deref --stdin`.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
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

const NULL_CONFIG = process.platform === "win32" ? "NUL" : "/dev/null";
const EXTRACT_LOCK_NAME = ".git";
const MAX_SYMREF_DEPTH = 8;
const MAX_BLOB_BYTES = 256 * 1024 * 1024;
const OPEN_PROBE_TIMEOUT_MS = 10_000;
const REF_PREFIX_BYTES = Buffer.from("ref:", "ascii");
const WIN32_RESERVED =
  /^(con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])(\.|$)/i;

function isolatedEnv(git: CliGitProgram, extraEnv?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!/^GIT_/i.test(name)) env[name] = value;
  }
  if (git.execPath !== undefined) env.GIT_EXEC_PATH = git.execPath;
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = NULL_CONFIG;
  env.GIT_TERMINAL_PROMPT = "0";
  env.LC_ALL = "C";
  env.LANG = "C";
  return extraEnv === undefined ? env : { ...env, ...extraEnv };
}

function baseGitArgs(gitdir: string): string[] {
  return [
    "--git-dir",
    gitdir,
    "--no-replace-objects",
    "-c",
    `core.hooksPath=${NULL_CONFIG}`,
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
  opts: {
    input?: Uint8Array;
    env?: NodeJS.ProcessEnv;
    allowNonZero?: boolean;
    timeoutMs?: number;
  } = {},
): Promise<{ status: number; stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let timer: NodeJS.Timeout | undefined;
    let fallbackTimer: NodeJS.Timeout | undefined;
    const clearTimers = () => {
      if (timer !== undefined) clearTimeout(timer);
      if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
    };
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimers();
      reject(err);
    };
    const child = startGit(git, gitdir, args, opts.env);
    child.on("error", (err) =>
      fail(gitError("IO_ERROR", `git ${args[0] ?? ""}: ${err.message}`, err)),
    );
    if (!child.stdin || !child.stdout || !child.stderr) {
      fail(gitError("IO_ERROR", `git ${args[0] ?? ""}: failed to open stdio pipes`));
      return;
    }
    if (opts.timeoutMs !== undefined) {
      timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        fallbackTimer = setTimeout(() => {
          fail(gitError("IO_ERROR", `git ${args[0] ?? ""}: timed out after ${opts.timeoutMs}ms`));
        }, 1_000);
        fallbackTimer.unref?.();
      }, opts.timeoutMs);
      timer.unref?.();
    }
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.stdin.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code !== "EPIPE") {
        fail(gitError("IO_ERROR", `git ${args[0] ?? ""} stdin: ${err.message}`, err));
      }
    });
    child.on("close", (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimers();
      if (timedOut) {
        reject(gitError("IO_ERROR", `git ${args[0] ?? ""}: timed out after ${opts.timeoutMs}ms`));
        return;
      }
      if (signal !== null) {
        reject(gitError("IO_ERROR", `git ${args[0] ?? ""}: killed by ${signal}`));
        return;
      }
      const status = code ?? -1;
      const outBuf = Buffer.concat(stdout);
      const errText = Buffer.concat(stderr).toString("utf8").trim();
      if (status === 0 || opts.allowNonZero) {
        resolve({ status, stdout: outBuf, stderr: errText });
      } else {
        reject(gitError("IO_ERROR", `git ${args[0] ?? ""}: ${errText || `exit ${status}`}`));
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
  return /^[0-9a-f]{40}$/.test(s);
}

function isValidRefName(ref: string): boolean {
  if (!ref.startsWith("refs/") || ref.endsWith("/") || ref.endsWith(".")) return false;
  if (
    ref.includes("..") ||
    ref.includes("//") ||
    ref.includes("@{") ||
    ref.includes("\\") ||
    /[\x00-\x20\x7f~^:?*[]/.test(ref)
  ) {
    return false;
  }
  const parts = ref.split("/");
  if (parts.length < 2) return false;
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

function isPlatformExtractablePath(rel: string): boolean {
  if (process.platform !== "win32") return true;
  return rel.split("/").every((seg) => {
    if (seg.endsWith(" ") || seg.endsWith(".")) return false;
    if (/[<>:"|?*\x00-\x1f]/.test(seg)) return false;
    return !WIN32_RESERVED.test(seg);
  });
}

function decodeStrictUtf8(buf: Buffer): string | null {
  const s = buf.toString("utf8");
  return Buffer.compare(Buffer.from(s, "utf8"), buf) === 0 ? s : null;
}

function zoneOf(offset: number): string {
  const truncated = Math.trunc(offset);
  const abs = Math.abs(truncated);
  const sign = truncated >= 0 ? "+" : "-";
  const hours = String(Math.floor(abs / 60)).padStart(2, "0");
  const mins = String(abs % 60).padStart(2, "0");
  return `${sign}${hours}${mins}`;
}

function stripEol(s: string): string {
  return s.replace(/\r?\n$/, "");
}

function sanitizeIdentField(s: string): string {
  return s.replace(/[\0\r\n<>]/g, "");
}

interface RawTreeEntry {
  mode: string;
  nameBytes: Buffer;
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
    const nameBytes = Buffer.from(body.subarray(sp + 1, nul));
    const entryOid = body.subarray(nul + 1, nul + 21).toString("hex");
    out.push({ mode, nameBytes, oid: entryOid });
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
  const lines = header.split("\n");
  if (lines.length === 0 || !lines[0]!.startsWith("tree ")) {
    throw gitError("REPO_CORRUPT", `commit ${oid} is missing a leading tree header`);
  }
  const tree = lines[0]!.slice(5);
  if (!isHexOid(tree)) {
    throw gitError("REPO_CORRUPT", `commit ${oid} has invalid tree oid: ${tree}`);
  }
  const parents: string[] = [];
  let idx = 1;
  while (idx < lines.length && lines[idx]!.startsWith("parent ")) {
    const pid = lines[idx]!.slice(7);
    if (!isHexOid(pid)) {
      throw gitError("REPO_CORRUPT", `commit ${oid} has invalid parent oid: ${pid}`);
    }
    parents.push(pid);
    idx += 1;
  }
  if (idx >= lines.length || !lines[idx]!.startsWith("author ")) {
    throw gitError("REPO_CORRUPT", `commit ${oid} is missing author header`);
  }
  idx += 1;
  if (idx >= lines.length || !lines[idx]!.startsWith("committer ")) {
    throw gitError("REPO_CORRUPT", `commit ${oid} is missing committer header`);
  }
  const committerMatch = /\s(-?\d+)\s+[+-]\d{4}$/.exec(lines[idx]!);
  if (!committerMatch) {
    throw gitError("REPO_CORRUPT", `commit ${oid} has invalid committer timestamp`);
  }
  const committerTime = Number(committerMatch[1]);
  for (let i = idx + 1; i < lines.length; i++) {
    if (lines[i]!.startsWith("tree ") || lines[i]!.startsWith("parent ")) {
      throw gitError("REPO_CORRUPT", `commit ${oid} has misplaced header: ${lines[i]}`);
    }
  }
  return { tree, parents, committerTime };
}

type BatchReadResult = { type: string; body: Buffer } | { wrongType: string } | null;

type BatchRequest =
  | {
      kind: "buffer";
      expectedType?: string;
      chunks: Buffer[];
      type: string;
      remaining: number;
      resolve: (v: BatchReadResult) => void;
      reject: (e: Error) => void;
    }
  | {
      kind: "stream";
      targetPath: string;
      mode: number;
      fh: fs.FileHandle | null;
      remaining: number;
      totalBytes: number;
      writing: Promise<void>;
      writeError: unknown | null;
      resolve: (bytes: number) => void;
      reject: (e: Error) => void;
    };

async function writeAll(fh: fs.FileHandle, buf: Buffer): Promise<void> {
  let offset = 0;
  while (offset < buf.length) {
    const { bytesWritten } = await fh.write(buf, offset, buf.length - offset);
    if (bytesWritten <= 0) throw new Error("short write returned 0 bytes");
    offset += bytesWritten;
  }
}

type ActiveDiscard = {
  remaining: number;
  finish: () => void;
  reject: (err: Error) => void;
};

class CatFileBatch {
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending: Buffer[] = [];
  private waiting: BatchRequest[] = [];
  private activeBuffer: Extract<BatchRequest, { kind: "buffer" }> | null = null;
  private activeStream: Extract<BatchRequest, { kind: "stream" }> | null = null;
  private activeDiscard: ActiveDiscard | null = null;
  private failed: Error | null = null;
  private closed = false;
  private closing: Promise<void> | null = null;
  private pendingWrites = 0;

  constructor(
    private readonly git: CliGitProgram,
    private readonly gitdir: string,
  ) {}

  private ensureStarted(): ChildProcessWithoutNullStreams {
    if (this.closed) throw gitError("IO_ERROR", "GitRepo has been closed");
    if (this.failed !== null) throw this.failed;
    if (this.child !== null) return this.child;
    const child = startGit(this.git, this.gitdir, ["cat-file", "--batch"]);
    child.on("error", (err) => this.failAll(gitError("IO_ERROR", `cat-file failed`, err)));
    if (!child.stdin || !child.stdout || !child.stderr) {
      const err = gitError("IO_ERROR", "cat-file failed to open stdio pipes");
      this.failAll(err);
      throw err;
    }
    this.child = child;
    const stderr: Buffer[] = [];
    child.stderr.on("data", (c: Buffer) => stderr.push(c));
    child.stdout.on("data", (chunk: Buffer) => {
      if (this.failed !== null) return;
      this.pending.push(chunk);
      this.drain();
    });
    child.stdin.on("error", (err) => {
      this.failAll(gitError("IO_ERROR", `cat-file stdin error: ${err.message}`, err));
    });
    child.on("close", (code, signal) => {
      if (this.child === child) this.child = null;
      if (
        this.waiting.length > 0 ||
        this.activeStream !== null ||
        this.activeBuffer !== null ||
        this.activeDiscard !== null
      ) {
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
    this.pending = [];
    const child = this.child;
    this.child = null;
    if (child !== null) {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
    const activeDiscard = this.activeDiscard;
    this.activeDiscard = null;
    if (activeDiscard !== null) activeDiscard.reject(err);
    const activeBuf = this.activeBuffer;
    this.activeBuffer = null;
    if (activeBuf !== null) activeBuf.reject(err);
    const active = this.activeStream;
    this.activeStream = null;
    if (active !== null) {
      void active.fh?.close().catch(() => undefined);
      active.reject(err);
    }
    for (const w of this.waiting.splice(0)) {
      if (w.kind === "stream") void w.fh?.close().catch(() => undefined);
      w.reject(err);
    }
  }

  private drain(): void {
    if (this.pending.length === 0 || this.failed !== null) return;
    let buf = this.pending.length === 1 ? this.pending[0]! : Buffer.concat(this.pending);
    this.pending = [];

    while (buf.length > 0 || this.waiting.length > 0) {
      if (this.activeDiscard !== null) {
        if (buf.length === 0) break;
        const req = this.activeDiscard;
        if (req.remaining > 0) {
          const drop = Math.min(buf.length, req.remaining);
          buf = buf.subarray(drop);
          req.remaining -= drop;
          if (req.remaining > 0 || buf.length === 0) continue;
        }
        if (buf[0] !== 0x0a) {
          this.failAll(gitError("REPO_CORRUPT", "cat-file --batch missing trailing LF"));
          return;
        }
        buf = buf.subarray(1);
        this.activeDiscard = null;
        req.finish();
        continue;
      }

      if (this.activeBuffer !== null) {
        if (buf.length === 0) break;
        const req = this.activeBuffer;
        if (req.remaining > 0) {
          const take = Math.min(buf.length, req.remaining);
          req.chunks.push(Buffer.from(buf.subarray(0, take)));
          buf = buf.subarray(take);
          req.remaining -= take;
          if (req.remaining > 0 || buf.length === 0) continue;
        }
        if (buf[0] !== 0x0a) {
          this.failAll(gitError("REPO_CORRUPT", "cat-file --batch missing trailing LF"));
          return;
        }
        buf = buf.subarray(1);
        this.activeBuffer = null;
        req.resolve({ type: req.type, body: Buffer.concat(req.chunks) });
        continue;
      }

      if (this.activeStream !== null) {
        if (buf.length === 0) break;
        const req = this.activeStream;
        if (req.remaining > 0) {
          const take = Math.min(buf.length, req.remaining);
          const slice = Buffer.from(buf.subarray(0, take));
          buf = buf.subarray(take);
          req.remaining -= take;
          this.pendingWrites += 1;
          this.child?.stdout.pause();
          req.writing = req.writing.then(async () => {
            try {
              if (req.writeError !== null || req.fh === null) return;
              try {
                await writeAll(req.fh, slice);
              } catch (err) {
                req.writeError = err;
                const fh = req.fh;
                req.fh = null;
                await fh.close().catch(() => undefined);
              }
            } finally {
              this.pendingWrites -= 1;
              if (this.pendingWrites === 0) this.child?.stdout.resume();
            }
          });
          if (req.remaining > 0 || buf.length === 0) continue;
        }
        if (buf[0] !== 0x0a) {
          this.failAll(gitError("REPO_CORRUPT", "cat-file --batch missing trailing LF"));
          return;
        }
        buf = buf.subarray(1);
        this.activeStream = null;
        const finishReq = req;
        void finishReq.writing.then(async () => {
          const fh = finishReq.fh;
          finishReq.fh = null;
          if (finishReq.writeError !== null) {
            await fh?.close().catch(() => undefined);
            finishReq.reject(
              gitError("IO_ERROR", `cannot write ${finishReq.targetPath}`, finishReq.writeError),
            );
            return;
          }
          try {
            if (fh !== null) await fh.close();
            finishReq.resolve(finishReq.totalBytes);
          } catch (err) {
            finishReq.reject(gitError("IO_ERROR", `cannot write ${finishReq.targetPath}`, err));
          }
        });
        continue;
      }

      if (this.waiting.length === 0) break;
      const nl = buf.indexOf(0x0a);
      if (nl === -1) break;
      const header = buf.subarray(0, nl).toString("utf8");
      const parts = header.split(" ");
      const head = this.waiting[0]!;

      if (parts[1] === "missing" || parts.length < 3) {
        buf = buf.subarray(nl + 1);
        this.waiting.shift();
        if (head.kind === "buffer") {
          head.resolve(null);
        } else {
          void head.fh?.close().catch(() => undefined);
          head.reject(gitError("REPO_CORRUPT", `missing blob object: ${parts[0]}`));
        }
        continue;
      }

      const type = parts[1]!;
      const len = Number(parts[2]);
      if (!Number.isSafeInteger(len) || len < 0) {
        this.failAll(gitError("REPO_CORRUPT", `invalid cat-file header: ${header}`));
        return;
      }

      buf = buf.subarray(nl + 1);
      this.waiting.shift();

      if (head.kind === "buffer") {
        if (head.expectedType !== undefined && type !== head.expectedType) {
          // Discard wrong-type payload without buffering it, keeping the request active until trailing LF.
          this.activeDiscard = {
            remaining: len,
            finish: () => head.resolve({ wrongType: type }),
            reject: head.reject,
          };
          continue;
        }
        head.type = type;
        head.remaining = len;
        this.activeBuffer = head;
      } else {
        if (type !== "blob") {
          void head.fh?.close().catch(() => undefined);
          this.activeDiscard = {
            remaining: len,
            finish: () =>
              head.reject(gitError("REPO_CORRUPT", `expected blob object, got ${type}`)),
            reject: head.reject,
          };
          continue;
        }
        if (len > MAX_BLOB_BYTES) {
          void head.fh?.close().catch(() => undefined);
          this.activeDiscard = {
            remaining: len,
            finish: () =>
              head.reject(
                gitError(
                  "IO_ERROR",
                  `blob exceeds maximum extraction size (${len} > ${MAX_BLOB_BYTES} bytes)`,
                ),
              ),
            reject: head.reject,
          };
          continue;
        }
        head.remaining = len;
        head.totalBytes = len;
        this.activeStream = head;
      }
    }

    if (buf.length > 0 && this.failed === null) this.pending = [buf];
  }

  read(oid: string, expectedType?: string): Promise<BatchReadResult> {
    if (this.closed) return Promise.reject(gitError("IO_ERROR", "GitRepo has been closed"));
    if (this.failed !== null) return Promise.reject(this.failed);
    const child = this.ensureStarted();
    return new Promise((resolve, reject) => {
      this.waiting.push({
        kind: "buffer",
        expectedType,
        chunks: [],
        type: "",
        remaining: 0,
        resolve,
        reject,
      });
      child.stdin.write(`${oid}\n`);
    });
  }

  async streamBlobToFile(oid: string, targetPath: string, mode: number): Promise<number> {
    if (this.closed) throw gitError("IO_ERROR", "GitRepo has been closed");
    if (this.failed !== null) throw this.failed;
    let fh: fs.FileHandle;
    try {
      const flags =
        process.platform === "win32"
          ? "wx"
          : fsSync.constants.O_WRONLY |
            fsSync.constants.O_CREAT |
            fsSync.constants.O_EXCL |
            (fsSync.constants.O_NOFOLLOW ?? 0);
      fh = await fs.open(targetPath, flags, mode);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") {
        throw gitError("INVALID_PATH", `path or case collision at ${targetPath}`, err);
      }
      throw gitError("IO_ERROR", `cannot create ${targetPath}`, err);
    }
    let child: ChildProcessWithoutNullStreams;
    try {
      child = this.ensureStarted();
    } catch (err) {
      await fh.close().catch(() => undefined);
      throw err;
    }
    return new Promise<number>((resolve, reject) => {
      this.waiting.push({
        kind: "stream",
        targetPath,
        mode,
        fh,
        remaining: 0,
        totalBytes: 0,
        writing: Promise.resolve(),
        writeError: null,
        resolve,
        reject,
      });
      child.stdin.write(`${oid}\n`);
    });
  }

  close(): Promise<void> {
    this.closed = true;
    if (this.closing !== null) return this.closing;
    const child = this.child;
    if (child === null) return Promise.resolve();
    this.closing = new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        if (this.child === child) this.child = null;
        resolve();
      }, 2_000);
      timer.unref?.();
      child.once("close", () => {
        clearTimeout(timer);
        if (this.child === child) this.child = null;
        resolve();
      });
      child.stdin.end();
    });
    return this.closing;
  }
}

async function openRegularFileNonblock(
  filePath: string,
  label: string,
  allowDirAsAbsent = false,
): Promise<fs.FileHandle | null> {
  if (process.platform === "win32") {
    let lst: fsSync.Stats;
    try {
      lst = await fs.lstat(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw gitError("IO_ERROR", `cannot stat ${label}`, err);
    }
    if (allowDirAsAbsent && lst.isDirectory() && !lst.isSymbolicLink()) return null;
    if (!lst.isFile() || lst.isSymbolicLink()) {
      throw gitError("INVALID_REF", `${label} is not a regular file`);
    }
  }
  const flags =
    process.platform === "win32"
      ? "r"
      : fsSync.constants.O_RDONLY |
        (fsSync.constants.O_NOFOLLOW ?? 0) |
        (fsSync.constants.O_NONBLOCK ?? 0);
  let fh: fs.FileHandle;
  try {
    fh = await fs.open(filePath, flags);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return null;
    if (allowDirAsAbsent && code === "EISDIR") return null;
    if (code === "ELOOP" || code === "EISDIR") {
      throw gitError("INVALID_REF", `${label} is not a regular file`, err);
    }
    throw gitError("IO_ERROR", `cannot open ${label}`, err);
  }
  try {
    const st = await fh.stat();
    if (allowDirAsAbsent && st.isDirectory()) {
      await fh.close().catch(() => undefined);
      return null;
    }
    if (!st.isFile()) {
      await fh.close().catch(() => undefined);
      throw gitError("INVALID_REF", `${label} is not a regular file`);
    }
    return fh;
  } catch (err) {
    await fh.close().catch(() => undefined);
    if ((err as { code?: unknown }).code === "INVALID_REF") throw err;
    throw gitError("IO_ERROR", `cannot stat ${label}`, err);
  }
}

async function readRegularFileNonblock(
  filePath: string,
  label: string,
  maxBytes = 64 * 1024,
  allowDirAsAbsent = false,
): Promise<Buffer | null> {
  const fh = await openRegularFileNonblock(filePath, label, allowDirAsAbsent);
  if (fh === null) return null;
  try {
    const chunks: Buffer[] = [];
    let total = 0;
    const scratch = Buffer.allocUnsafe(Math.min(64 * 1024, maxBytes + 1));
    while (total <= maxBytes) {
      const want = Math.min(scratch.length, maxBytes + 1 - total);
      const { bytesRead } = await fh.read(scratch, 0, want, null);
      if (bytesRead === 0) break;
      chunks.push(Buffer.from(scratch.subarray(0, bytesRead)));
      total += bytesRead;
    }
    if (total > maxBytes) {
      throw gitError("INVALID_REF", `${label} exceeds maximum ref file size`);
    }
    return Buffer.concat(chunks, total);
  } catch (err) {
    if ((err as { code?: unknown }).code === "INVALID_REF") throw err;
    throw gitError("IO_ERROR", `cannot read ${label}`, err);
  } finally {
    await fh.close().catch(() => undefined);
  }
}

async function findPackedRef(filePath: string, ref: string): Promise<string | null> {
  const fh = await openRegularFileNonblock(filePath, "packed-refs");
  if (fh === null) return null;
  const wantName = Buffer.from(ref, "utf8");
  try {
    const scratch = Buffer.allocUnsafe(64 * 1024);
    let carry: Buffer = Buffer.alloc(0);
    const checkLine = (rawLine: Buffer): string | null => {
      const line =
        rawLine.length > 0 && rawLine[rawLine.length - 1] === 0x0d
          ? rawLine.subarray(0, rawLine.length - 1)
          : rawLine;
      if (line.length === 0 || line[0] === 0x23 || line[0] === 0x5e) return null;
      const sp = line.indexOf(0x20);
      if (sp !== 40) {
        throw gitError("INVALID_REF", `malformed record in packed-refs`);
      }
      const oid = line.subarray(0, sp).toString("latin1");
      if (!isHexOid(oid)) {
        throw gitError("INVALID_REF", `malformed oid in packed-refs`);
      }
      const refBytes = line.subarray(sp + 1);
      if (refBytes.length === 0) {
        throw gitError("INVALID_REF", `missing ref name in packed-refs`);
      }
      for (let i = 0; i < refBytes.length; i++) {
        const b = refBytes[i]!;
        if (b <= 0x20 || b === 0x7f) {
          throw gitError("INVALID_REF", `malformed ref name in packed-refs`);
        }
      }
      if (Buffer.compare(refBytes, wantName) !== 0) return null;
      return oid;
    };
    for (;;) {
      const { bytesRead } = await fh.read(scratch, 0, scratch.length, null);
      if (bytesRead === 0) break;
      const chunk =
        carry.length > 0
          ? Buffer.concat([carry, scratch.subarray(0, bytesRead)])
          : Buffer.from(scratch.subarray(0, bytesRead));
      let start = 0;
      for (;;) {
        const nl = chunk.indexOf(0x0a, start);
        if (nl === -1) break;
        const found = checkLine(chunk.subarray(start, nl));
        if (found !== null) return found;
        start = nl + 1;
      }
      carry = start < chunk.length ? Buffer.from(chunk.subarray(start)) : Buffer.alloc(0);
    }
    if (carry.length > 0) {
      const found = checkLine(carry);
      if (found !== null) return found;
    }
    return null;
  } catch (err) {
    if ((err as { code?: unknown }).code === "INVALID_REF") throw err;
    throw gitError("IO_ERROR", `cannot read packed-refs`, err);
  } finally {
    await fh.close().catch(() => undefined);
  }
}

async function resolveLooseOrPackedRef(
  gitdir: string,
  ref: string,
): Promise<{ kind: "oid"; oid: string } | { kind: "symref"; target: string } | null> {
  const looseBytes = await readRegularFileNonblock(path.join(gitdir, ref), ref, 64 * 1024, true);
  if (looseBytes !== null) {
    const decoded = decodeStrictUtf8(looseBytes);
    if (decoded === null) {
      throw gitError("INVALID_REF", `${ref} in ${gitdir} is not valid UTF-8`);
    }
    const raw = stripEol(decoded);
    const sym = /^ref:[ \t]+([^\r\n]+)$/.exec(raw);
    if (sym && sym[1]) {
      if (!isValidRefName(sym[1])) {
        throw gitError("INVALID_REF", `${ref} points to invalid ref ${sym[1]}`);
      }
      return { kind: "symref", target: sym[1] };
    }
    if (!isHexOid(raw)) {
      throw gitError("INVALID_REF", `${ref} in ${gitdir} is not a commit id`);
    }
    return { kind: "oid", oid: raw };
  }
  const packedOid = await findPackedRef(path.join(gitdir, "packed-refs"), ref);
  return packedOid === null ? null : { kind: "oid", oid: packedOid };
}

async function resolveHeadFs(
  gitdir: string,
  batch: CatFileBatch,
): Promise<{ ref: string; commit: string | null }> {
  const headPath = path.join(gitdir, "HEAD");
  let ref: string;
  const headStat = await fs.lstat(headPath).catch(() => null);
  if (headStat?.isSymbolicLink()) {
    // Legacy symlink HEAD: read raw bytes and require strict UTF-8 ref name without following filesystem paths.
    const headLinkBuf = await fs.readlink(headPath, { encoding: "buffer" }).catch((err) => {
      throw gitError("INVALID_REF", `cannot read symbolic link HEAD in ${gitdir}`, err);
    });
    const headLink = decodeStrictUtf8(headLinkBuf);
    if (headLink === null || !isValidRefName(headLink)) {
      throw gitError("INVALID_REF", `${gitdir} has an invalid symbolic link HEAD`);
    }
    ref = headLink;
  } else {
    let headBytes: Buffer | null;
    try {
      headBytes = await readRegularFileNonblock(headPath, "HEAD");
    } catch (err) {
      if ((err as { code?: unknown }).code === "INVALID_REF") throw err;
      throw gitError("INVALID_REF", `cannot read HEAD in ${gitdir}`, err);
    }
    if (headBytes === null) {
      throw gitError("INVALID_REF", `HEAD is missing in ${gitdir}`);
    }
    const headDecoded = decodeStrictUtf8(headBytes);
    if (headDecoded === null) {
      throw gitError("INVALID_REF", `HEAD in ${gitdir} is not valid UTF-8`);
    }
    const headRaw = stripEol(headDecoded);
    const match = /^ref:[ \t]+([^\r\n]+)$/.exec(headRaw);
    if (!match || !match[1] || !isValidRefName(match[1])) {
      throw gitError("INVALID_REF", `${gitdir} has a detached or unreadable HEAD`);
    }
    ref = match[1];
  }
  for (let depth = 0; depth < MAX_SYMREF_DEPTH; depth++) {
    const resolved = await resolveLooseOrPackedRef(gitdir, ref);
    if (resolved === null) return { ref, commit: null };
    if (resolved.kind === "symref") {
      ref = resolved.target;
      continue;
    }
    const obj = await batch.read(resolved.oid, "commit");
    if (obj === null || "wrongType" in obj) {
      throw gitError("INVALID_REF", `${ref} does not point to a valid commit`);
    }
    try {
      parseCommit(resolved.oid, obj.body);
    } catch {
      throw gitError("INVALID_REF", `${ref} points to a malformed commit ${resolved.oid}`);
    }
    return { ref, commit: resolved.oid };
  }
  throw gitError("INVALID_REF", `symbolic ref chain too deep starting from HEAD`);
}

function parseLsTreeZ(
  stdout: Buffer,
  withSize: boolean,
  onlySet?: ReadonlySet<string> | null,
): GitTreeEntry[] {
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
    const mode = meta[0]!;
    const type = meta[1]!;
    const oid = meta[2]!;
    if (type !== "blob" || (mode !== "100644" && mode !== "100755")) continue;
    const rel = decodeStrictUtf8(rec.subarray(tab + 1));
    if (rel === null) {
      if (onlySet != null) continue;
      throw gitError("INVALID_PATH", `tree contains non-UTF-8 entry name`);
    }
    if (onlySet != null && !onlySet.has(rel)) continue;
    const entry: GitTreeEntry = {
      rel,
      oid,
      mode: mode as GitFileMode,
    };
    if (withSize) {
      const sizeStr = meta[3] ?? "";
      if (!/^\d+$/.test(sizeStr)) {
        throw gitError("REPO_CORRUPT", `invalid or unreadable blob size for ${rel}: ${sizeStr}`);
      }
      entry.size = Number(sizeStr);
    }
    entries.push(entry);
  }
  return entries;
}

function classifyUpdateRefError(stderr: string): GitErrorCode {
  if (/reference broken|unable to update reflog|unable to append to/i.test(stderr)) {
    return "IO_ERROR";
  }
  if (
    /is at [0-9a-f]+ but expected|reference is missing but expected|but expected [0-9a-f]+|reference already exists|exists; cannot create|cannot lock ref .*(?:exists|is at|expected|file exists|not a directory|is a directory)|unable to create .*\.lock.*file exists|another git process/i.test(
      stderr,
    )
  ) {
    return "CAS_CONFLICT";
  }
  return "IO_ERROR";
}

/**
 * Atomically advance `ref` via interactive `git update-ref --no-deref --stdin`.
 * While Git holds `<ref>.lock` between `prepare` and `commit`:
 * - for `expectedParent === null`, rejects any existing loose entry (including dangling symrefs);
 * - for `expectedParent !== null`, rejects symbolic refs so an alias cannot be overwritten after
 *   its target moved.
 */
async function updateRefCas(
  git: CliGitProgram,
  gitdir: string,
  ref: string,
  commitOid: string,
  expectedParent: string | null,
): Promise<void> {
  const refPath = path.join(gitdir, ...ref.split("/"));
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve();
    };
    const child = startGit(git, gitdir, ["update-ref", "--no-deref", "--stdin"]);
    child.on("error", (err) => finish(gitError("IO_ERROR", `update-ref spawn failed`, err)));
    if (!child.stdin || !child.stdout || !child.stderr) {
      finish(gitError("IO_ERROR", `update-ref failed to open stdio pipes`));
      return;
    }
    let outBuf = "";
    const stderrChunks: Buffer[] = [];
    let abortedReason: string | null = null;
    child.stderr.on("data", (c: Buffer) => stderrChunks.push(c));
    child.stdin.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code !== "EPIPE") finish(gitError("IO_ERROR", `update-ref stdin error`, err));
    });
    child.stdout.on("data", (chunk: Buffer) => {
      outBuf += chunk.toString("utf8");
      if (!outBuf.includes("prepare: ok")) return;
      outBuf = "";
      if (expectedParent === null) {
        void fs.lstat(refPath).then(
          () => {
            abortedReason = `ref ${ref} already exists`;
            child.stdin.write("abort\n");
            child.stdin.end();
          },
          (err: NodeJS.ErrnoException) => {
            if (err.code === "ENOENT") {
              child.stdin.write("commit\n");
              child.stdin.end();
            } else {
              child.stdin.write("abort\n");
              child.stdin.end();
              finish(gitError("IO_ERROR", `cannot inspect ${ref}: ${err.message}`, err));
            }
          },
        );
      } else {
        void readRegularFileNonblock(refPath, ref, 64 * 1024, true).then(
          (looseBytes) => {
            if (
              looseBytes !== null &&
              looseBytes.length >= 4 &&
              looseBytes.subarray(0, 4).equals(REF_PREFIX_BYTES)
            ) {
              abortedReason = `ref ${ref} is a symbolic ref`;
              child.stdin.write("abort\n");
              child.stdin.end();
              return;
            }
            child.stdin.write("commit\n");
            child.stdin.end();
          },
          (err) => {
            child.stdin.write("abort\n");
            child.stdin.end();
            finish(
              (err as { code?: unknown }).code === "INVALID_REF"
                ? gitError("CAS_CONFLICT", `ref ${ref} is not a direct ref`, err)
                : gitError("IO_ERROR", `cannot inspect ${ref}`, err),
            );
          },
        );
      }
    });
    child.on("close", (code, signal) => {
      if (abortedReason !== null) {
        finish(gitError("CAS_CONFLICT", abortedReason));
        return;
      }
      if (signal !== null) {
        finish(gitError("IO_ERROR", `update-ref killed by ${signal}`));
        return;
      }
      if (code === 0) {
        finish();
      } else {
        const stderr = Buffer.concat(stderrChunks).toString("utf8").trim();
        finish(
          gitError(
            classifyUpdateRefError(stderr),
            `ref update refused for ${ref}: ${stderr || `exit ${code}`}`,
          ),
        );
      }
    });
    const cmd =
      expectedParent === null
        ? `start\ncreate ${ref} ${commitOid}\nprepare\n`
        : `start\nupdate ${ref} ${commitOid} ${expectedParent}\nprepare\n`;
    child.stdin.write(cmd);
  });
}

function hashFileHandleToBlob(
  git: CliGitProgram,
  gitdir: string,
  fh: fs.FileHandle,
  filePath: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    // Pass the already-open regular-file descriptor directly as stdin so Git sees S_ISREG and
    // streams the blob in O(1) memory instead of buffering pipe input.
    let settled = false;
    const child = spawn(
      git.program,
      [...baseGitArgs(gitdir), "hash-object", "-w", "--no-filters", "--stdin"],
      {
        env: isolatedEnv(git),
        windowsHide: true,
        stdio: [fh.fd, "pipe", "pipe"],
      },
    );
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(gitError("IO_ERROR", `hash-object failed for ${filePath}`, err));
    });
    if (!child.stdout || !child.stderr) {
      settled = true;
      reject(gitError("IO_ERROR", `hash-object failed to open stdio pipes for ${filePath}`));
      return;
    }
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => stdout.push(c));
    child.stderr.on("data", (c: Buffer) => stderr.push(c));
    child.on("close", (code, signal) => {
      if (settled) return;
      settled = true;
      if (signal !== null) {
        reject(gitError("IO_ERROR", `hash-object killed by ${signal}`));
        return;
      }
      if (code !== 0) {
        const msg = Buffer.concat(stderr).toString("utf8").trim();
        reject(gitError("IO_ERROR", `hash-object failed: ${msg || `exit ${code}`}`));
        return;
      }
      resolve(Buffer.concat(stdout).toString("utf8").trim());
    });
  });
}

function validateCommitPaths(paths: readonly string[]): void {
  const seenFiles = new Set<string>();
  const seenDirs = new Set<string>();
  for (const rel of paths) {
    if (!isSafeRelPath(rel)) {
      throw gitError("INVALID_PATH", `unsafe path: ${rel}`);
    }
    if (seenFiles.has(rel) || seenDirs.has(rel)) {
      throw gitError("INVALID_PATH", `conflicting or duplicate path: ${rel}`);
    }
    seenFiles.add(rel);
    let idx = rel.indexOf("/");
    while (idx !== -1) {
      const dir = rel.slice(0, idx);
      if (seenFiles.has(dir)) {
        throw gitError("INVALID_PATH", `conflicting file/directory path: ${dir} vs ${rel}`);
      }
      seenDirs.add(dir);
      idx = rel.indexOf("/", idx + 1);
    }
  }
}

function openCliRepo(git: CliGitProgram, gitdir: string): GitRepo {
  let closed = false;
  let closing: Promise<void> | null = null;
  const batch = new CatFileBatch(git, gitdir);
  const activeOps = new Set<Promise<unknown>>();

  const runAdmitted = <T>(fn: () => Promise<T>): Promise<T> => {
    if (closed) return Promise.reject(gitError("IO_ERROR", "GitRepo has been closed"));
    let p: Promise<T>;
    try {
      p = fn();
    } catch (err) {
      return Promise.reject(err);
    }
    const settled = p.then(
      () => undefined,
      () => undefined,
    );
    activeOps.add(settled);
    void settled.finally(() => activeOps.delete(settled));
    return p;
  };

  async function subtreeOid(
    commitOid: string,
    prefix: string,
    wrongKindCode: GitErrorCode = "INVALID_OID",
  ): Promise<string | null> {
    const obj = await batch.read(commitOid, "commit");
    if (obj === null) return null;
    if ("wrongType" in obj) {
      throw gitError(wrongKindCode, `object ${commitOid} is a ${obj.wrongType}, not a commit`);
    }
    let tree = parseCommit(commitOid, obj.body).tree;
    if (prefix === "") {
      const rootObj = await batch.read(tree, "tree");
      if (rootObj === null || "wrongType" in rootObj) {
        throw gitError("REPO_CORRUPT", `tree ${tree} is missing or invalid`);
      }
      return tree;
    }
    for (const seg of prefix.split("/")) {
      const segBytes = Buffer.from(seg, "utf8");
      const tObj = await batch.read(tree, "tree");
      if (tObj === null || "wrongType" in tObj) {
        throw gitError("REPO_CORRUPT", `tree ${tree} is missing`);
      }
      const entry = parseTree(tree, tObj.body).find(
        (e) => Buffer.compare(e.nameBytes, segBytes) === 0,
      );
      if (entry === undefined || (entry.mode !== "40000" && entry.mode !== "040000")) {
        return null;
      }
      tree = entry.oid;
    }
    const finalObj = await batch.read(tree, "tree");
    if (finalObj === null || "wrongType" in finalObj) {
      throw gitError("REPO_CORRUPT", `tree ${tree} is missing or invalid`);
    }
    return tree;
  }

  async function hashCommitFiles(
    files: readonly GitCommitFile[],
  ): Promise<Array<{ rel: string; oid: string; mode: GitFileMode }>> {
    validateCommitPaths(files.map((f) => f.rel));
    const out: Array<{ rel: string; oid: string; mode: GitFileMode }> = new Array(files.length);
    for (let i = 0; i < files.length; i++) {
      const f = files[i]!;
      const mode: GitFileMode = f.mode === "100755" ? "100755" : "100644";
      if (f.source.kind === "file") {
        const filePath = f.source.path;
        if (process.platform === "win32") {
          const lst = await fs.lstat(filePath).catch((err) => {
            throw gitError("IO_ERROR", `cannot stat ${filePath}`, err);
          });
          if (!lst.isFile() || lst.isSymbolicLink()) {
            throw gitError("IO_ERROR", `${filePath} is not a regular file`);
          }
        }
        const flags =
          process.platform === "win32"
            ? "r"
            : fsSync.constants.O_RDONLY |
              (fsSync.constants.O_NOFOLLOW ?? 0) |
              (fsSync.constants.O_NONBLOCK ?? 0);
        const fh = await fs.open(filePath, flags).catch((err) => {
          throw gitError("IO_ERROR", `cannot open ${filePath}`, err);
        });
        try {
          const stBefore = await fh.stat({ bigint: true });
          if (!stBefore.isFile()) {
            throw gitError("IO_ERROR", `${filePath} is not a regular file`);
          }
          if (stBefore.size > BigInt(MAX_BLOB_BYTES)) {
            throw gitError(
              "IO_ERROR",
              `${filePath} exceeds maximum blob size (${stBefore.size} > ${MAX_BLOB_BYTES} bytes)`,
            );
          }
          const sourceChanged = async (): Promise<boolean> => {
            const stHandle = await fh.stat({ bigint: true }).catch(() => null);
            const stPath = await fs.lstat(filePath, { bigint: true }).catch(() => null);
            return (
              stHandle === null ||
              stPath === null ||
              !stPath.isFile() ||
              stPath.isSymbolicLink() ||
              stPath.size !== stBefore.size ||
              stPath.mtimeNs !== stBefore.mtimeNs ||
              stPath.ctimeNs !== stBefore.ctimeNs ||
              stHandle.size !== stBefore.size ||
              stHandle.mtimeNs !== stBefore.mtimeNs ||
              stHandle.ctimeNs !== stBefore.ctimeNs ||
              stPath.dev !== stBefore.dev ||
              stPath.ino !== stBefore.ino
            );
          };
          let oid: string;
          try {
            oid = await hashFileHandleToBlob(git, gitdir, fh, filePath);
          } catch (err) {
            if (await sourceChanged()) {
              throw gitError("SOURCE_CHANGED", `${filePath} changed during read`, err);
            }
            throw err;
          }
          // Probe 1 byte at stBefore.size so virtual files reporting st_size=0 (e.g. /proc/version)
          // or files that grew during read cannot silently hash as truncated/empty blobs.
          const eofProbe = Buffer.allocUnsafe(1);
          const { bytesRead: extraBytes } = await fh
            .read(eofProbe, 0, 1, Number(stBefore.size))
            .catch((err) => {
              throw gitError("IO_ERROR", `cannot verify EOF of ${filePath}`, err);
            });
          if (extraBytes > 0 || (await sourceChanged())) {
            throw gitError("SOURCE_CHANGED", `${filePath} changed during read`);
          }
          out[i] = { rel: f.rel, oid, mode };
        } finally {
          await fh.close().catch(() => undefined);
        }
      } else {
        if (f.source.body.byteLength > MAX_BLOB_BYTES) {
          throw gitError(
            "IO_ERROR",
            `${f.rel} exceeds maximum blob size (${f.source.body.byteLength} > ${MAX_BLOB_BYTES} bytes)`,
          );
        }
        const res = await runGit(git, gitdir, ["hash-object", "-w", "--no-filters", "--stdin"], {
          input: f.source.body,
        });
        out[i] = { rel: f.rel, oid: res.stdout.toString("utf8").trim(), mode };
      }
    }
    return out;
  }

  return {
    resolveHead() {
      return runAdmitted(() => resolveHeadFs(gitdir, batch));
    },

    listTree(
      commitOid: string,
      prefix: string,
      opts?: { withSize?: boolean },
    ): Promise<GitTreeEntry[] | null> {
      return runAdmitted(async () => {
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
      });
    },

    walkHistory(opts: GitWalkHistoryOptions): Promise<GitHistoryEntry[]> {
      return runAdmitted(async () => {
        if (!isHexOid(opts.fromCommit)) {
          throw gitError("INVALID_OID", `invalid commit oid: ${opts.fromCommit}`);
        }
        if (opts.limit <= 0 || opts.maxWalk <= 0) return [];
        const shallow = new Set<string>();
        const shallowBytes = await readRegularFileNonblock(
          path.join(gitdir, "shallow"),
          "shallow",
          16 * 1024 * 1024,
        );
        if (shallowBytes !== null) {
          for (const line of shallowBytes.toString("latin1").split(/\r?\n/)) {
            const trimmed = line.trim();
            if (isHexOid(trimmed)) shallow.add(trimmed);
          }
        }
        const out: GitHistoryEntry[] = [];
        let oid: string | null = opts.fromCommit;
        let tree = await subtreeOid(opts.fromCommit, opts.prefix);
        const current = tree;
        let oldest: { commit: string; committerTime: number } | null = null;
        let walked = 0;

        while (oid !== null && tree !== null && out.length < opts.limit && walked < opts.maxWalk) {
          walked += 1;
          const obj = await batch.read(oid, "commit");
          if (obj === null || "wrongType" in obj) {
            throw gitError("REPO_CORRUPT", `commit ${oid} is missing or invalid`);
          }
          const record = parseCommit(oid, obj.body);
          oldest = { commit: oid, committerTime: record.committerTime };
          const parent: string | null = shallow.has(oid) ? null : (record.parents[0] ?? null);
          let before: string | null = null;
          if (parent !== null) {
            const pObj = await batch.read(parent, "commit");
            if (pObj === null || "wrongType" in pObj) {
              throw gitError(
                "REPO_CORRUPT",
                `parent commit ${parent} of ${oid} is missing or invalid`,
              );
            }
            before = await subtreeOid(parent, opts.prefix, "REPO_CORRUPT");
          }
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
      });
    },

    extractTree(opts: GitExtractTreeOptions): Promise<GitExtractTreeResult> {
      return runAdmitted(async () => {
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

        // Strip trailing separators and `/.` lexically so `link/` or `link/.` cannot bypass lstat's no-follow check.
        let normDest = opts.destDir;
        const rootLen = path.parse(normDest).root.length;
        for (;;) {
          while (
            normDest.length > Math.max(1, rootLen) &&
            (normDest.endsWith("/") || (process.platform === "win32" && normDest.endsWith("\\")))
          ) {
            normDest = normDest.slice(0, -1);
          }
          if (
            normDest.length > Math.max(2, rootLen + 1) &&
            (normDest.endsWith("/.") || (process.platform === "win32" && normDest.endsWith("\\.")))
          ) {
            normDest = normDest.slice(0, -2);
            continue;
          }
          break;
        }
        let st = await fs.lstat(normDest, { bigint: true }).catch((err: NodeJS.ErrnoException) => {
          if (err.code === "ENOENT") return null;
          throw gitError("IO_ERROR", `cannot lstat ${opts.destDir}`, err);
        });
        if (st === null) {
          await fs.mkdir(normDest, { recursive: true, mode: 0o700 }).catch((err) => {
            throw gitError("IO_ERROR", `cannot create ${opts.destDir}`, err);
          });
          st = await fs.lstat(normDest, { bigint: true }).catch((err: NodeJS.ErrnoException) => {
            throw gitError("IO_ERROR", `cannot lstat ${opts.destDir}`, err);
          });
        }
        if (!st.isDirectory() || st.isSymbolicLink()) {
          throw gitError("DEST_NOT_EMPTY", `${opts.destDir} exists and is not a directory`);
        }

        const destReal = await fs.realpath(normDest).catch((err) => {
          throw gitError("IO_ERROR", `cannot resolve ${opts.destDir}`, err);
        });
        const stReal = await fs.lstat(destReal, { bigint: true }).catch((err) => {
          throw gitError("IO_ERROR", `cannot lstat ${destReal}`, err);
        });
        if (stReal.dev !== st.dev || stReal.ino !== st.ino || stReal.isSymbolicLink()) {
          throw gitError("DEST_NOT_EMPTY", `${opts.destDir} changed during lock setup`);
        }

        // Reserve Git-forbidden `.git` inside destDir for cross-engine mutual exclusion.
        const lockPath = path.join(destReal, EXTRACT_LOCK_NAME);
        let lockOwned = false;
        try {
          const lockFlags =
            process.platform === "win32"
              ? "wx"
              : fsSync.constants.O_WRONLY |
                fsSync.constants.O_CREAT |
                fsSync.constants.O_EXCL |
                (fsSync.constants.O_NOFOLLOW ?? 0);
          try {
            const fh = await fs.open(lockPath, lockFlags, 0o600);
            lockOwned = true;
            await fh.close();
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code === "EEXIST") {
              throw gitError("DEST_NOT_EMPTY", `${opts.destDir} is locked or not empty`);
            }
            throw gitError("IO_ERROR", `cannot lock ${opts.destDir}`, err);
          }

          const existing = await fs.readdir(destReal).catch((err) => {
            throw gitError("IO_ERROR", `cannot read ${opts.destDir}`, err);
          });
          if (existing.some((name) => name !== EXTRACT_LOCK_NAME)) {
            throw gitError("DEST_NOT_EMPTY", `${opts.destDir} is not empty`);
          }

          const tree = await subtreeOid(opts.commitOid, opts.prefix);
          if (tree === null) return { files: [], totalBytes: 0 };
          const ls = await runGit(git, gitdir, ["ls-tree", "-r", "-z", tree]);
          const selected = parseLsTreeZ(ls.stdout, false, onlySet);
          for (const e of selected) {
            if (!isSafeRelPath(e.rel) || !isPlatformExtractablePath(e.rel)) {
              throw gitError("INVALID_PATH", `unsafe or unextractable tree entry path: ${e.rel}`);
            }
          }
          if (selected.length === 0) return { files: [], totalBytes: 0 };

          const createdDirs = new Set<string>();
          const files: string[] = [];
          let totalBytes = 0;

          for (const e of selected) {
            const parts = e.rel.split("/");
            let relDir = "";
            let curDir = destReal;
            for (let i = 0; i < parts.length - 1; i++) {
              const seg = parts[i]!;
              relDir = relDir === "" ? seg : `${relDir}/${seg}`;
              curDir = path.join(curDir, seg);
              if (!createdDirs.has(relDir)) {
                try {
                  await fs.mkdir(curDir);
                } catch (err) {
                  if ((err as NodeJS.ErrnoException).code === "EEXIST") {
                    throw gitError("INVALID_PATH", `directory path or case collision at ${relDir}`);
                  }
                  throw gitError("IO_ERROR", `cannot create directory ${relDir}`, err);
                }
                createdDirs.add(relDir);
              }
            }
            const target = path.join(curDir, parts[parts.length - 1]!);
            const mode = e.mode === "100755" ? 0o777 : 0o666;
            const bytes = await batch.streamBlobToFile(e.oid, target, mode);
            totalBytes += bytes;
            files.push(e.rel);
          }

          if (lockOwned) {
            lockOwned = false;
            try {
              await fs.unlink(lockPath);
            } catch (err) {
              if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
                throw gitError("IO_ERROR", `cannot remove extraction lock ${lockPath}`, err);
              }
            }
          }
          return { files, totalBytes };
        } finally {
          if (lockOwned) {
            await fs.unlink(lockPath).catch(() => undefined);
          }
        }
      });
    },

    async commit(input: GitCommitInput): Promise<string> {
      const refName = input.ref;
      const parentOid = input.parent;
      const prefix = input.prefix;
      const beforeMoveRef = input.beforeMoveRef;
      const prepared = await runAdmitted(async () => {
        if (!isValidRefName(refName)) {
          throw gitError("INVALID_REF", `invalid ref name: ${refName}`);
        }
        if (prefix !== "" && !isSafeRelPath(prefix)) {
          throw gitError("INVALID_PATH", `unsafe prefix: ${prefix}`);
        }
        if (parentOid !== null) {
          if (!isHexOid(parentOid)) {
            throw gitError("INVALID_OID", `invalid parent oid: ${parentOid}`);
          }
          const pObj = await batch.read(parentOid, "commit");
          if (pObj === null) {
            throw gitError("PARENT_NOT_FOUND", `parent ${parentOid} is not in repository`);
          }
          if ("wrongType" in pObj) {
            throw gitError(
              "INVALID_OID",
              `parent ${parentOid} is a ${pObj.wrongType}, not a commit`,
            );
          }
        }

        const readTreeEntries = async (oid: string | null): Promise<RawTreeEntry[]> => {
          if (oid === null) return [];
          const obj = await batch.read(oid, "tree");
          if (obj === null || "wrongType" in obj) {
            throw gitError("REPO_CORRUPT", `tree ${oid} is missing`);
          }
          return parseTree(oid, obj.body);
        };

        const writeTreeObject = async (entries: RawTreeEntry[]): Promise<string> => {
          const sorted = [...entries].sort((a, b) => {
            const aTree = a.mode === "40000" || a.mode === "040000";
            const bTree = b.mode === "40000" || b.mode === "040000";
            const ab = aTree ? Buffer.concat([a.nameBytes, Buffer.from("/")]) : a.nameBytes;
            const bb = bTree ? Buffer.concat([b.nameBytes, Buffer.from("/")]) : b.nameBytes;
            return Buffer.compare(ab, bb);
          });
          const chunks: Buffer[] = [];
          for (const e of sorted) {
            const mode = e.mode === "040000" ? "40000" : e.mode;
            chunks.push(
              Buffer.from(`${mode} `, "ascii"),
              e.nameBytes,
              Buffer.from([0]),
              Buffer.from(e.oid, "hex"),
            );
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
            const nameBytes = Buffer.from(name, "utf8");
            if (val instanceof Map) {
              const sub = await writeBuildNode(val);
              if (sub !== null) entries.push({ mode: "40000", nameBytes, oid: sub });
            } else {
              entries.push({ mode: val.mode, nameBytes, oid: val.oid });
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

        const keyOf = (b: Buffer) => b.toString("hex");

        const applyPatchTree = async (
          baseOid: string | null,
          upserts: ReadonlyArray<{ rel: string; oid: string; mode: GitFileMode }>,
          removes: readonly string[],
        ): Promise<string | null> => {
          const entries = new Map<string, RawTreeEntry>();
          for (const e of await readTreeEntries(baseOid)) entries.set(keyOf(e.nameBytes), e);

          // 1. Apply ALL removals against the original tree FIRST (S1 Major #1).
          const removeByHead = new Map<string, { nameBytes: Buffer; rest: string[] }>();
          for (const rel of removes) {
            const slash = rel.indexOf("/");
            if (slash === -1) {
              entries.delete(keyOf(Buffer.from(rel, "utf8")));
            } else {
              const nameBytes = Buffer.from(rel.slice(0, slash), "utf8");
              const k = keyOf(nameBytes);
              const existing = removeByHead.get(k);
              if (existing) existing.rest.push(rel.slice(slash + 1));
              else removeByHead.set(k, { nameBytes, rest: [rel.slice(slash + 1)] });
            }
          }
          for (const [k, { nameBytes, rest }] of removeByHead) {
            const existing = entries.get(k);
            // Removing a descendant of a missing or non-tree entry is a no-op.
            if (
              existing === undefined ||
              (existing.mode !== "40000" && existing.mode !== "040000")
            ) {
              continue;
            }
            const nextOid = await applyPatchTree(existing.oid, [], rest);
            if (nextOid === null) entries.delete(k);
            else entries.set(k, { mode: "40000", nameBytes, oid: nextOid });
          }

          // 2. Apply ALL upserts on top of the post-removal tree.
          const upsertByHead = new Map<
            string,
            { nameBytes: Buffer; items: Array<{ rel: string; oid: string; mode: GitFileMode }> }
          >();
          for (const f of upserts) {
            const slash = f.rel.indexOf("/");
            if (slash === -1) {
              const nameBytes = Buffer.from(f.rel, "utf8");
              entries.set(keyOf(nameBytes), { mode: f.mode, nameBytes, oid: f.oid });
            } else {
              const nameBytes = Buffer.from(f.rel.slice(0, slash), "utf8");
              const k = keyOf(nameBytes);
              const item = { rel: f.rel.slice(slash + 1), oid: f.oid, mode: f.mode };
              const existing = upsertByHead.get(k);
              if (existing) existing.items.push(item);
              else upsertByHead.set(k, { nameBytes, items: [item] });
            }
          }
          for (const [k, { nameBytes, items }] of upsertByHead) {
            const existing = entries.get(k);
            const childBase =
              existing !== undefined && (existing.mode === "40000" || existing.mode === "040000")
                ? existing.oid
                : null;
            const nextOid = await applyPatchTree(childBase, items, []);
            if (nextOid === null) entries.delete(k);
            else entries.set(k, { mode: "40000", nameBytes, oid: nextOid });
          }

          return entries.size === 0 ? null : writeTreeObject([...entries.values()]);
        };

        const spliceTree = async (
          baseOid: string | null,
          prefixSegs: readonly string[],
          newSubtreeOid: string | null,
          allowReplaceTerminalFile: boolean,
        ): Promise<string | null> => {
          if (prefixSegs.length === 0) return newSubtreeOid;
          const headBytes = Buffer.from(prefixSegs[0]!, "utf8");
          const headKey = keyOf(headBytes);
          const entries = new Map<string, RawTreeEntry>();
          for (const e of await readTreeEntries(baseOid)) entries.set(keyOf(e.nameBytes), e);
          const existing = entries.get(headKey);
          const isExistingTree =
            existing !== undefined && (existing.mode === "40000" || existing.mode === "040000");

          if (existing !== undefined && !isExistingTree) {
            const isTerminal = prefixSegs.length === 1;
            if (isTerminal && allowReplaceTerminalFile) {
              if (newSubtreeOid === null) entries.delete(headKey);
              else
                entries.set(headKey, { mode: "40000", nameBytes: headBytes, oid: newSubtreeOid });
              return entries.size === 0 ? null : writeTreeObject([...entries.values()]);
            }
            // Deleting a nonexistent subtree under a file is a no-op; writing under a file is refused.
            if (newSubtreeOid === null) return baseOid;
            throw gitError(
              "INVALID_PATH",
              `prefix ${prefix} conflicts with existing file ${prefixSegs[0]}`,
            );
          }

          const childBase = isExistingTree ? existing!.oid : null;
          const nextChild = await spliceTree(
            childBase,
            prefixSegs.slice(1),
            newSubtreeOid,
            allowReplaceTerminalFile,
          );
          if (nextChild === null) entries.delete(headKey);
          else entries.set(headKey, { mode: "40000", nameBytes: headBytes, oid: nextChild });
          return entries.size === 0 ? null : writeTreeObject([...entries.values()]);
        };

        const parentRootTree = parentOid !== null ? await subtreeOid(parentOid, "") : null;
        const prefixSegs = prefix === "" ? [] : prefix.split("/");
        let nextSubtree: string | null;
        const allowReplaceTerminalFile = input.change.kind === "replace";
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
          const existingSubtree = parentOid !== null ? await subtreeOid(parentOid, prefix) : null;
          nextSubtree = await applyPatchTree(existingSubtree, hashed, input.change.remove);
        }

        const spliced = await spliceTree(
          parentRootTree,
          prefixSegs,
          nextSubtree,
          allowReplaceTerminalFile,
        );
        const treeOid = spliced ?? (await writeTreeObject([]));

        // Serialize commit directly via hash-object so identities (e.g. "Example Jr.") match gix byte-for-byte.
        const when = `${Math.trunc(input.when.seconds)} ${zoneOf(input.when.offset)}`;
        const commitLines = [`tree ${treeOid}`];
        if (parentOid !== null) commitLines.push(`parent ${parentOid}`);
        commitLines.push(
          `author ${sanitizeIdentField(input.author.name)} <${sanitizeIdentField(input.author.email)}> ${when}`,
          `committer ${sanitizeIdentField(input.committer.name)} <${sanitizeIdentField(input.committer.email)}> ${when}`,
        );
        const commitPayload = Buffer.concat([
          Buffer.from(`${commitLines.join("\n")}\n\n`, "utf8"),
          Buffer.from(input.message, "utf8"),
        ]);
        const ct = await runGit(git, gitdir, ["hash-object", "-w", "-t", "commit", "--stdin"], {
          input: commitPayload,
        });
        return { commit: ct.stdout.toString("utf8").trim(), tree: treeOid };
      });

      if (beforeMoveRef !== undefined) {
        await beforeMoveRef.call(input, prepared);
      }

      await runAdmitted(() => updateRefCas(git, gitdir, refName, prepared.commit, parentOid));
      return prepared.commit;
    },

    close(): Promise<void> {
      closed = true;
      if (closing === null) {
        closing = Promise.allSettled([...activeOps]).then(() => batch.close());
      }
      return closing;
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
      // Reject split commondir directly without parsing newline-sensitive path output from git.
      const hasCommondir = await fs.lstat(path.join(gitdir, "commondir")).then(
        () => true,
        () => false,
      );
      if (hasCommondir) {
        throw gitError("IO_ERROR", `split commondir repository is not supported: ${gitdir}`);
      }
      // Preflight config non-blockingly so a FIFO at `config` cannot hang `git rev-parse`.
      const cfgFh = await openRegularFileNonblock(path.join(gitdir, "config"), "config").catch(
        (err) => {
          throw gitError("IO_ERROR", `cannot inspect config in ${gitdir}`, err);
        },
      );
      await cfgFh?.close().catch(() => undefined);
      const check = await runGit(git, gitdir, ["rev-parse", "--show-object-format"], {
        allowNonZero: true,
        timeoutMs: OPEN_PROBE_TIMEOUT_MS,
      });
      if (check.status !== 0) {
        throw gitError("IO_ERROR", `${gitdir} is not a valid git repository: ${check.stderr}`);
      }
      const fmt = check.stdout.toString("utf8").trim();
      if (fmt !== "sha1") {
        throw gitError("IO_ERROR", `unsupported object format in ${gitdir}: ${fmt || "unknown"}`);
      }
      const refFmt = await runGit(git, gitdir, ["rev-parse", "--show-ref-format"], {
        allowNonZero: true,
        timeoutMs: OPEN_PROBE_TIMEOUT_MS,
      });
      const backend = refFmt.status === 0 ? refFmt.stdout.toString("utf8").trim() : "";
      // Older Git (< 2.45) echoes unknown `--show-ref-format` with exit 0; fall back to probing `reftable/`.
      if (refFmt.status === 0 && backend !== "" && !backend.startsWith("--")) {
        if (backend !== "files") {
          throw gitError("IO_ERROR", `unsupported ref storage format in ${gitdir}: ${backend}`);
        }
      } else {
        const hasReftable = await fs.lstat(path.join(gitdir, "reftable")).then(
          () => true,
          () => false,
        );
        if (hasReftable) {
          throw gitError("IO_ERROR", `unsupported ref storage format in ${gitdir}: reftable`);
        }
      }
      return openCliRepo(git, gitdir);
    },
  };
}

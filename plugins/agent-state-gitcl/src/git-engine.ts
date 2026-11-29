/**
 * Hardened pure-plumbing `GitEngine` / `GitRepo` over Git CLI.
 *
 * Guarantees:
 * - Zero hand-written Git file/tree/commit/packed-refs parsers: uses canonical Git plumbing
 *   (`symbolic-ref`, `rev-parse`, `show-ref`, `ls-tree -z`, `rev-list`, `cat-file --batch`,
 *   `cat-file --batch-check`, `hash-object --no-filters`, `update-index`, `write-tree`, `update-ref`).
 * - True streaming direct-to-FS extraction (`BatchCatFile.streamBlobToFile`) with atomic
 *   `.penguin-extract.lock` destination reservation and non-recursive `mkdir` case-collision checks.
 * - Safe FD-based disk hashing (`O_NOFOLLOW | O_NONBLOCK` on Unix + before/after fstat/lstat checks)
 *   so swapped FIFOs or symlinks never hang Git or silently change source bytes.
 * - `AsyncLocalStorage` hook scope prevents `close()` deadlock from `beforeMoveRef` while draining
 *   all admitted operations and retired batch child processes before resolving `close()`.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  GitCommitFile,
  GitCommitInput,
  GitEngine,
  GitEngineHost,
  GitError,
  GitErrorCode,
  GitExtractTreeOptions,
  GitExtractTreeResult,
  GitFileMode,
  GitHistoryEntry,
  GitIdentity,
  GitRepo,
  GitTreeEntry,
  GitWalkHistoryOptions,
} from "@prismshadow/penguin-core/plugin";
import { probeGit, type GitProgram } from "./binary.js";
import { spawn } from "node:child_process";
import { isolatedEnv, runGit, startGit } from "./git.js";

const ZERO_OID = "0".repeat(40);
const OID_RE = /^[0-9a-f]{40}$/;
const MAX_BATCH_HEADER_BYTES = 1024;
/**
 * Strictly validate 40 raw ASCII hex bytes (accepting valid uppercase hex and rejecting ANY byte
 * with high bit set that `Buffer.toString("ascii")` would silently mask, R6 Major #22).
 */
function parseStrictHexOidBytes(buf: Buffer, start = 0, len = 40): string | null {
  if (start < 0 || len !== 40 || start + len > buf.length) return null;
  let out = "";
  for (let i = start; i < start + len; i += 1) {
    const b = buf[i]!;
    if (b >= 0x30 && b <= 0x39) {
      out += String.fromCharCode(b);
    } else if (b >= 0x61 && b <= 0x66) {
      out += String.fromCharCode(b);
    } else if (b >= 0x41 && b <= 0x46) {
      out += String.fromCharCode(b + 0x20);
    } else {
      return null;
    }
  }
  return out;
}

function isGitError(err: unknown): err is GitError {
  return err instanceof Error && typeof (err as { code?: unknown }).code === "string";
}

async function fsyncDirBestEffort(dir: string): Promise<void> {
  if (process.platform === "win32") return;
  let dh: fs.FileHandle | null = null;
  try {
    dh = await fs.open(dir, "r");
    await dh.sync();
  } catch {
    // Some filesystems do not support fsync on directory FDs.
  } finally {
    await dh?.close().catch(() => undefined);
  }
}

interface PackedRefEntry {
  nameBytes: Buffer;
  oid: string;
}

/**
 * Strict Git `packed-refs` raw byte parser (R5 Major #13 & Minor #22):
 * - Rejects unterminated final records (no trailing LF).
 * - Rejects CRLF, malformed headers, orphan `^` peeled lines, or non-40-hex OIDs.
 * - Preserves raw ref-name bytes so exact and namespace comparisons are byte-exact.
 */
const MAX_LOOSE_REF_BYTES = 64 * 1024;
const MAX_PACKED_REFS_BYTES = 32 * 1024 * 1024;
const EXTRACT_LOCK_NAME = ".git";

/**
 * Open a regular metadata file with `O_NONBLOCK | O_NOFOLLOW`, verify `fstat` is a regular file,
 * and read at most `maxBytes` so a FIFO or symlink can never hang commit/close (R9 Plugin Major #5).
 */
async function readRegularFileNoBlock(
  filePath: string,
  maxBytes: number,
  nonRegularErrCode: GitErrorCode,
  label: string,
): Promise<Buffer | null> {
  if (process.platform === "win32") {
    let lst: fsSync.Stats;
    try {
      lst = await fs.lstat(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw gitError("IO_ERROR", `cannot lstat ${label}: ${(err as Error).message}`, err);
    }
    if (lst.isSymbolicLink() || !lst.isFile()) {
      throw gitError(nonRegularErrCode, `${label} is not a regular file`);
    }
  }
  const openFlags =
    process.platform === "win32"
      ? "r"
      : fsSync.constants.O_RDONLY |
        (fsSync.constants.O_NONBLOCK ?? 0) |
        (fsSync.constants.O_NOFOLLOW ?? 0);
  let fh: fs.FileHandle;
  try {
    fh = await fs.open(filePath, openFlags);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return null;
    if (code === "ELOOP" || code === "EISDIR") {
      throw gitError(nonRegularErrCode, `${label} is not a regular file`, err);
    }
    throw gitError("IO_ERROR", `cannot open ${label}: ${(err as Error).message}`, err);
  }
  try {
    const st = await fh.stat();
    if (!st.isFile()) {
      throw gitError(nonRegularErrCode, `${label} is not a regular file`);
    }
    if (st.size > maxBytes) {
      throw gitError(nonRegularErrCode, `${label} exceeds maximum size`);
    }
    const chunks: Buffer[] = [];
    let total = 0;
    const scratch = Buffer.allocUnsafe(Math.min(Math.max(st.size || 4096, 4096), 65536));
    while (true) {
      const { bytesRead } = await fh.read(scratch, 0, scratch.length, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > maxBytes) {
        throw gitError(nonRegularErrCode, `${label} exceeds maximum size`);
      }
      chunks.push(Buffer.from(scratch.subarray(0, bytesRead)));
    }
    return Buffer.concat(chunks, total);
  } finally {
    await fh.close().catch(() => undefined);
  }
}

async function readPackedRefsStrict(
  gitdir: string,
  errCode: GitErrorCode = "REPO_CORRUPT",
): Promise<PackedRefEntry[]> {
  const raw = await readRegularFileNoBlock(
    path.join(gitdir, "packed-refs"),
    MAX_PACKED_REFS_BYTES,
    errCode,
    "packed-refs",
  );
  if (raw === null) return [];
  if (raw.length === 0) return [];
  if (raw[raw.length - 1] !== 0x0a) {
    throw gitError(errCode, "malformed packed-refs: unterminated final record");
  }
  const entries: PackedRefEntry[] = [];
  let pos = 0;
  let lineIndex = 0;
  let prevWasRef = false;
  while (pos < raw.length) {
    const nl = raw.indexOf(0x0a, pos);
    const line = raw.subarray(pos, nl);
    pos = nl + 1;
    if (line.length === 0) {
      throw gitError(errCode, "malformed packed-refs: empty line");
    }
    if (line[line.length - 1] === 0x0d) {
      throw gitError(errCode, "malformed packed-refs: unexpected CR byte");
    }
    if (lineIndex === 0 && line[0] === 0x23 /* '#' */) {
      if (!line.subarray(0, 17).equals(Buffer.from("# pack-refs with:"))) {
        throw gitError(errCode, "malformed packed-refs: invalid header line");
      }
      prevWasRef = false;
      lineIndex += 1;
      continue;
    }
    lineIndex += 1;
    if (line[0] === 0x5e /* '^' */) {
      if (!prevWasRef || line.length !== 41) {
        throw gitError(errCode, "malformed packed-refs: invalid peeled line");
      }
      const peeledOid = parseStrictHexOidBytes(line, 1, 40);
      if (peeledOid === null) {
        throw gitError(errCode, "malformed packed-refs: invalid peeled oid");
      }
      prevWasRef = false;
      continue;
    }
    if (line.length < 42 || line[40] !== 0x20) {
      throw gitError(errCode, "malformed packed-refs: expected '<oid> <refname>'");
    }
    const oid = parseStrictHexOidBytes(line, 0, 40);
    if (oid === null) {
      throw gitError(errCode, "malformed packed-refs: invalid oid");
    }
    const nameBytes = line.subarray(41);
    if (nameBytes.length === 0 || nameBytes.includes(0)) {
      throw gitError(errCode, "malformed packed-refs: empty or NUL ref name");
    }
    entries.push({ nameBytes: Buffer.from(nameBytes), oid });
    prevWasRef = true;
  }
  return entries;
}

function packedRefConflictsBytes(other: Buffer, refBytes: Buffer): boolean {
  if (other.equals(refBytes)) return true;
  if (
    other.length > refBytes.length &&
    other.subarray(0, refBytes.length).equals(refBytes) &&
    other[refBytes.length] === 0x2f
  ) {
    return true;
  }
  if (
    refBytes.length > other.length &&
    refBytes.subarray(0, other.length).equals(other) &&
    refBytes[other.length] === 0x2f
  ) {
    return true;
  }
  return false;
}

async function acquirePackedRefsLock(gitdir: string): Promise<string> {
  const lockPath = path.join(gitdir, "packed-refs.lock");
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const fh = await fs.open(lockPath, "wx");
      try {
        await fh.close();
      } catch (closeErr) {
        await fs.rm(lockPath, { force: true }).catch(() => undefined);
        throw closeErr;
      }
      return lockPath;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") {
        if (attempt + 1 === 100) {
          throw gitError("CAS_CONFLICT", "packed-refs is locked by a concurrent writer");
        }
        await new Promise((r) => setTimeout(r, 5));
        continue;
      }
      throw gitError("IO_ERROR", `cannot lock packed-refs: ${(err as Error).message}`, err);
    }
  }
  throw gitError("CAS_CONFLICT", "packed-refs is locked");
}

interface PinnedRefParents {
  created: string[];
  /** Base path for leaf operations: `/proc/self/fd/<fd>` on Linux, else the parent dir path. */
  leafBase: string;
  /** Verify all pinned ancestors still match `(dev, ino)` on non-proc Unix platforms. */
  assertPinned: () => Promise<void>;
  /** Release pinned directory handles (always call in finally). */
  close: () => Promise<void>;
}

async function openPinnedDirFd(dirPath: string): Promise<{
  fh: fs.FileHandle;
  dev: number | bigint;
  ino: number | bigint;
  procPath: string | null;
}> {
  const fh = await fs.open(
    dirPath,
    fsSync.constants.O_RDONLY |
      (fsSync.constants.O_DIRECTORY ?? 0) |
      (fsSync.constants.O_NOFOLLOW ?? 0),
  );
  try {
    const st = await fh.stat();
    if (!st.isDirectory()) {
      throw Object.assign(new Error("not a directory"), { code: "ENOTDIR" });
    }
    let procPath: string | null = null;
    if (process.platform === "linux") {
      const candidate = `/proc/self/fd/${fh.fd}`;
      const ok = await fs
        .stat(candidate)
        .then((pst) => pst.dev === st.dev && pst.ino === st.ino)
        .catch(() => false);
      if (ok) procPath = candidate;
    }
    return { fh, dev: st.dev, ino: st.ino, procPath };
  } catch (err) {
    await fh.close().catch(() => undefined);
    throw err;
  }
}

async function createAndPinRefParentDirs(
  gitdir: string,
  refSegs: readonly string[],
  refName: string,
): Promise<PinnedRefParents> {
  const created: string[] = [];
  const pinned: Array<{
    path: string;
    fh: fs.FileHandle;
    dev: number | bigint;
    ino: number | bigint;
  }> = [];
  let curBase = gitdir;
  let curLogical = gitdir;
  try {
    if (process.platform !== "win32") {
      const rootFh = await fs.open(
        gitdir,
        fsSync.constants.O_RDONLY | (fsSync.constants.O_DIRECTORY ?? 0),
      );
      try {
        const rst = await rootFh.stat();
        pinned.push({ path: gitdir, fh: rootFh, dev: rst.dev, ino: rst.ino });
        if (process.platform === "linux") {
          const candidate = `/proc/self/fd/${rootFh.fd}`;
          const ok = await fs
            .stat(candidate)
            .then((pst) => pst.dev === rst.dev && pst.ino === rst.ino)
            .catch(() => false);
          if (ok) curBase = candidate;
        }
      } catch (err) {
        await rootFh.close().catch(() => undefined);
        throw err;
      }
    }

    for (let i = 0; i < refSegs.length - 1; i += 1) {
      const seg = refSegs[i]!;
      const stepPath = path.join(curBase, seg);
      curLogical = path.join(curLogical, seg);
      if (process.platform === "win32") {
        try {
          const st = await fs.lstat(curLogical);
          if (st.isSymbolicLink() || !st.isDirectory()) {
            throw gitError("CAS_CONFLICT", `ref namespace conflict for ${refName}`);
          }
        } catch (err) {
          const code = (err as NodeJS.ErrnoException).code;
          if (code !== "ENOENT") {
            if (isGitError(err)) throw err;
            if (code === "ENOTDIR") {
              throw gitError("CAS_CONFLICT", `ref namespace conflict for ${refName}`, err);
            }
            throw gitError(
              "IO_ERROR",
              `cannot stat ref parent ${curLogical}: ${(err as Error).message}`,
              err,
            );
          }
          try {
            await fs.mkdir(curLogical);
            created.push(curLogical);
          } catch (me) {
            const mc = (me as NodeJS.ErrnoException).code;
            if (mc === "EEXIST") {
              const st = await fs.lstat(curLogical);
              if (st.isSymbolicLink() || !st.isDirectory()) {
                throw gitError("CAS_CONFLICT", `ref namespace conflict for ${refName}`);
              }
            } else if (mc === "ENOTDIR") {
              throw gitError("CAS_CONFLICT", `ref namespace conflict for ${refName}`, me);
            } else {
              throw gitError(
                "IO_ERROR",
                `cannot create ref parent ${curLogical}: ${(me as Error).message}`,
                me,
              );
            }
          }
        }
        curBase = curLogical;
        continue;
      }

      let opened;
      try {
        opened = await openPinnedDirFd(stepPath);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "ENOENT") {
          try {
            await fs.mkdir(stepPath);
            created.push(curLogical);
          } catch (me) {
            const mc = (me as NodeJS.ErrnoException).code;
            if (mc !== "EEXIST") {
              if (mc === "ENOTDIR") {
                throw gitError("CAS_CONFLICT", `ref namespace conflict for ${refName}`, me);
              }
              throw gitError(
                "IO_ERROR",
                `cannot create ref parent ${curLogical}: ${(me as Error).message}`,
                me,
              );
            }
          }
          try {
            opened = await openPinnedDirFd(stepPath);
          } catch (oe) {
            const oc = (oe as NodeJS.ErrnoException).code;
            if (oc === "ENOTDIR" || oc === "ELOOP") {
              throw gitError("CAS_CONFLICT", `ref namespace conflict for ${refName}`, oe);
            }
            throw gitError(
              "IO_ERROR",
              `cannot open ref parent ${curLogical}: ${(oe as Error).message}`,
              oe,
            );
          }
        } else if (code === "ENOTDIR" || code === "ELOOP") {
          throw gitError("CAS_CONFLICT", `ref namespace conflict for ${refName}`, err);
        } else {
          throw gitError(
            "IO_ERROR",
            `cannot open ref parent ${curLogical}: ${(err as Error).message}`,
            err,
          );
        }
      }
      pinned.push({ path: curLogical, fh: opened.fh, dev: opened.dev, ino: opened.ino });
      curBase = opened.procPath ?? curLogical;
    }

    const usesProcFd = curBase.startsWith("/proc/self/fd/");
    return {
      created,
      leafBase: curBase,
      async assertPinned() {
        if (usesProcFd || pinned.length === 0) return;
        for (const p of pinned) {
          const cur = await fs.lstat(p.path).catch((err) => {
            throw gitError("IO_ERROR", `ref parent ${p.path} disappeared during CAS`, err);
          });
          if (!cur.isDirectory() || cur.dev !== p.dev || cur.ino !== p.ino) {
            throw gitError("CAS_CONFLICT", `ref parent ${p.path} changed during CAS`);
          }
        }
      },
      async close() {
        for (const p of pinned.reverse()) {
          await p.fh.close().catch(() => undefined);
        }
      },
    };
  } catch (err) {
    for (const p of pinned.reverse()) {
      await p.fh.close().catch(() => undefined);
    }
    for (const dir of created.reverse()) {
      await fs.rmdir(dir).catch(() => undefined);
    }
    throw err;
  }
}

async function dirHasOnlyEmptySubdirs(dir: string): Promise<boolean> {
  let base = dir;
  let pinFh: fs.FileHandle | null = null;
  if (process.platform !== "win32") {
    try {
      const opened = await openPinnedDirFd(dir);
      pinFh = opened.fh;
      base = opened.procPath ?? dir;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ELOOP" || code === "ENOTDIR") return false;
      throw gitError("IO_ERROR", `cannot open ref dir ${dir}: ${(err as Error).message}`, err);
    }
  }
  try {
    const entries = await fs.readdir(base, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        if (!(await dirHasOnlyEmptySubdirs(path.join(base, entry.name)))) return false;
      } else {
        return false;
      }
    }
    return true;
  } finally {
    await pinFh?.close().catch(() => undefined);
  }
}

async function removeEmptyDirTreeNoFollow(dir: string): Promise<void> {
  let base = dir;
  let pinFh: fs.FileHandle | null = null;
  if (process.platform !== "win32") {
    try {
      const opened = await openPinnedDirFd(dir);
      pinFh = opened.fh;
      base = opened.procPath ?? dir;
    } catch (err) {
      throw gitError(
        "CAS_CONFLICT",
        `ref directory changed during removal: ${(err as Error).message}`,
        err,
      );
    }
  }
  try {
    for (const entry of await fs.readdir(base, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) {
        throw gitError(
          "CAS_CONFLICT",
          `unexpected non-directory entry during empty ref dir removal`,
        );
      }
      await removeEmptyDirTreeNoFollow(path.join(base, entry.name));
    }
  } finally {
    await pinFh?.close().catch(() => undefined);
  }
  await fs.rmdir(dir);
}

type LooseRefUnderLock =
  | { kind: "absent" }
  | { kind: "directory" }
  | { kind: "symbolic" }
  | { kind: "invalid" }
  | { kind: "object"; oid: string };

async function readLooseRefUnderLock(refPath: string): Promise<LooseRefUnderLock> {
  if (process.platform === "win32") {
    let st;
    try {
      st = await fs.lstat(refPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return { kind: "absent" };
      throw gitError(
        "IO_ERROR",
        `cannot stat loose ref ${refPath}: ${(err as Error).message}`,
        err,
      );
    }
    if (st.isSymbolicLink()) return { kind: "invalid" };
    if (st.isDirectory()) return { kind: "directory" };
    if (!st.isFile()) return { kind: "invalid" };
  }
  const openFlags =
    process.platform === "win32"
      ? "r"
      : fsSync.constants.O_RDONLY |
        (fsSync.constants.O_NONBLOCK ?? 0) |
        (fsSync.constants.O_NOFOLLOW ?? 0);
  let fh: fs.FileHandle;
  try {
    fh = await fs.open(refPath, openFlags);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { kind: "absent" };
    if (code === "ELOOP") return { kind: "invalid" };
    if (code === "EISDIR") return { kind: "directory" };
    throw gitError("IO_ERROR", `cannot open loose ref ${refPath}: ${(err as Error).message}`, err);
  }
  let raw: Buffer;
  try {
    const st = await fh.stat();
    if (st.isDirectory()) return { kind: "directory" };
    if (!st.isFile() || st.size > MAX_LOOSE_REF_BYTES) return { kind: "invalid" };
    const chunks: Buffer[] = [];
    let total = 0;
    const scratch = Buffer.allocUnsafe(4096);
    while (true) {
      const { bytesRead } = await fh.read(scratch, 0, scratch.length, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > MAX_LOOSE_REF_BYTES) return { kind: "invalid" };
      chunks.push(Buffer.from(scratch.subarray(0, bytesRead)));
    }
    raw = Buffer.concat(chunks, total);
  } finally {
    await fh.close().catch(() => undefined);
  }
  // Canonical Git loose-ref parsing accepts `ref: ...` or a 40-hex OID followed by optional
  // ASCII whitespace (`[ \t\r\n]*`).
  if (raw.subarray(0, 4).equals(Buffer.from("ref:"))) {
    return { kind: "symbolic" };
  }
  if (raw.length < 40) return { kind: "invalid" };
  const hex = parseStrictHexOidBytes(raw, 0, 40);
  if (hex === null) return { kind: "invalid" };
  for (let i = 40; i < raw.length; i += 1) {
    const b = raw[i]!;
    if (b !== 0x20 && b !== 0x09 && b !== 0x0d && b !== 0x0a) {
      return { kind: "invalid" };
    }
  }
  return { kind: "object", oid: hex };
}
const RESERVED_WIN_NAMES = new Set([
  "CON",
  "PRN",
  "AUX",
  "NUL",
  "COM1",
  "COM2",
  "COM3",
  "COM4",
  "COM5",
  "COM6",
  "COM7",
  "COM8",
  "COM9",
  "LPT1",
  "LPT2",
  "LPT3",
  "LPT4",
  "LPT5",
  "LPT6",
  "LPT7",
  "LPT8",
  "LPT9",
]);

// `ignoreBOM: true` preserves leading U+FEFF bytes verbatim in Git filenames (Major #14).
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function gitError(code: GitErrorCode, message: string, cause?: unknown): GitError {
  return Object.assign(new Error(message, cause !== undefined ? { cause } : undefined), { code });
}

function decodeStrictUtf8(
  buf: Uint8Array,
  context: string,
  code: GitErrorCode = "INVALID_PATH",
): string {
  try {
    return UTF8_DECODER.decode(buf);
  } catch (err) {
    throw gitError(code, `non-UTF-8 bytes in ${context}`, err);
  }
}

function stripSingleTrailingNewline(s: string): string {
  if (s.endsWith("\r\n")) return s.slice(0, -2);
  if (s.endsWith("\n")) return s.slice(0, -1);
  return s;
}

function isSafeRelPath(rel: string): boolean {
  if (rel.length === 0 || rel.startsWith("/") || rel.endsWith("/")) return false;
  for (let i = 0; i < rel.length; i += 1) {
    const ch = rel.charCodeAt(i);
    if (ch === 0 || ch === 0x5c || ch === 0x3a) return false;
  }
  for (const seg of rel.split("/")) {
    if (seg.length === 0 || seg === "." || seg === "..") return false;
    if (seg.endsWith(" ") || seg.endsWith(".")) return false;
    // Reject `.git` (case-insensitive) so `update-index` never silently ignores entries (Major #18).
    if (seg.toLowerCase() === ".git") return false;
    const stem = (seg.split(".")[0] ?? seg).toUpperCase();
    if (RESERVED_WIN_NAMES.has(stem)) return false;
  }
  return true;
}

function isWin32ExtractablePath(rel: string): boolean {
  if (process.platform !== "win32") return true;
  for (let i = 0; i < rel.length; i += 1) {
    const ch = rel.charCodeAt(i);
    if (
      ch < 0x20 ||
      ch === 0x3c || // <
      ch === 0x3e || // >
      ch === 0x22 || // "
      ch === 0x7c || // |
      ch === 0x3f || // ?
      ch === 0x2a // *
    ) {
      return false;
    }
  }
  return true;
}

function validateIdentity(who: GitIdentity, role: string): void {
  for (const [field, val] of [
    ["name", who.name],
    ["email", who.email],
  ] as const) {
    if (val.length === 0 || /[\0\r\n<>]/.test(val)) {
      throw gitError(
        "INVALID_PATH",
        `invalid ${role} ${field}: must be non-empty and free of NUL/CR/LF/< / >`,
      );
    }
  }
}

function joinPrefix(prefix: string, rel: string): string {
  return prefix === "" ? rel : `${prefix}/${rel}`;
}

function zoneOf(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const abs = Math.abs(Math.trunc(offsetMinutes));
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${sign}${hh}${mm}`;
}

function classifyUpdateRefError(refName: string, stderr: string, status: number): GitError {
  const detail = stderr || `exit ${status}`;
  // Replace exact `'${refName}'` BEFORE generic quote-stripping so apostrophes inside valid ref
  // names (e.g. `refs/heads/o'connor`) do not break diagnostic matching (Minor #5).
  const strippedRef = detail.split(`'${refName}'`).join("''");
  const normalized = strippedRef.replace(/'[^']*'/g, "''");
  if (
    /: (?:Permission denied|Read-only file system|No space left on device|Input\/output error|Too many open files)\b/i.test(
      strippedRef,
    ) ||
    /Permission denied|Read-only file system|No space left on device|Input\/output error|Too many open files/i.test(
      normalized,
    )
  ) {
    return gitError("IO_ERROR", `ref storage error for ${refName}: ${detail}`);
  }
  if (/not a valid refname|invalid ref|bad ref|refname '' is not valid/i.test(normalized)) {
    return gitError("INVALID_REF", `invalid ref ${refName}: ${detail}`);
  }
  if (
    /cannot lock ref '': (?:is at [0-9a-f]+ but expected|reference already exists|dangling symref already exists|reference is missing|unable to resolve reference|'.*' exists)/i.test(
      strippedRef,
    ) ||
    /Unable to create '.*': File exists/i.test(strippedRef) ||
    /cannot create '': (?:'.*' exists|reference already exists)/i.test(strippedRef) ||
    /is at [0-9a-f]+ but expected [0-9a-f]+/i.test(normalized) ||
    /unable to resolve reference ''/i.test(normalized)
  ) {
    return gitError("CAS_CONFLICT", `ref update refused for ${refName}: ${detail}`);
  }
  return gitError("IO_ERROR", `ref storage error for ${refName}: ${detail}`);
}

const closedChildren = new WeakSet<ChildProcessWithoutNullStreams>();

function trackChildClose(child: ChildProcessWithoutNullStreams): void {
  child.once("close", () => {
    closedChildren.add(child);
  });
}

/** Gracefully shut down a child process and ALWAYS wait until `close` fires (drains stdio + zombies, Minor #2). */
function terminateAndDrainChild(child: ChildProcessWithoutNullStreams): Promise<void> {
  if (closedChildren.has(child)) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(killTimer);
      resolve();
    };
    child.once("close", finish);
    try {
      child.stdout?.resume();
    } catch {
      // ignore
    }
    try {
      child.stderr?.resume();
    } catch {
      // ignore
    }
    try {
      child.stdin?.end();
    } catch {
      // ignore
    }
    const destroyStdio = () => {
      try {
        child.stdin?.destroy();
      } catch {
        // ignore
      }
      try {
        child.stdout?.destroy();
      } catch {
        // ignore
      }
      try {
        child.stderr?.destroy();
      } catch {
        // ignore
      }
    };
    if (child.exitCode !== null || child.signalCode !== null) {
      destroyStdio();
    } else {
      child.once("exit", destroyStdio);
    }
    const killTimer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
      destroyStdio();
    }, 1500);
    killTimer.unref();
  });
}

interface BatchInfoResult {
  oid: string;
  type: string;
  size: number;
}

/**
 * Persistent `git cat-file --batch-check` helper for zero-subprocess metadata/tree-OID lookups
 * (eliminates N+1 subprocesses in `walkHistory` and `resolveSubtreeOid`, Minor #1).
 */
class BatchCheck {
  private readonly git: GitProgram;
  private readonly gitdir: string;
  private child: ChildProcessWithoutNullStreams | null = null;
  private generation = 0;
  private closed = false;
  private buf: Buffer = Buffer.alloc(0);
  private readonly retired = new Set<Promise<void>>();
  private pending: {
    resolve: (v: BatchInfoResult | null) => void;
    reject: (err: Error) => void;
  } | null = null;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(git: GitProgram, gitdir: string) {
    this.git = git;
    this.gitdir = gitdir;
  }

  private retire(gen: number, err?: Error): void {
    if (gen !== this.generation) return;
    this.generation += 1;
    const proc = this.child;
    this.child = null;
    this.buf = Buffer.alloc(0);
    const p = this.pending;
    this.pending = null;
    if (p) p.reject(err ?? gitError("IO_ERROR", "cat-file --batch-check terminated"));
    if (proc) {
      const drain = terminateAndDrainChild(proc);
      this.retired.add(drain);
      void drain.finally(() => this.retired.delete(drain));
    }
  }

  private ensureChild(): { child: ChildProcessWithoutNullStreams; gen: number } {
    if (this.closed) throw gitError("IO_ERROR", "GitRepo has been closed");
    if (this.child !== null) return { child: this.child, gen: this.generation };
    const gen = ++this.generation;
    const child = startGit(this.git, this.gitdir, ["cat-file", "--batch-check"]);
    trackChildClose(child);
    this.child = child;
    this.buf = Buffer.alloc(0);

    const onFail = (err: Error) =>
      this.retire(gen, gitError("IO_ERROR", `cat-file --batch-check failed: ${err.message}`, err));
    child.on("error", onFail);
    child.on("close", (code, signal) => {
      if (gen !== this.generation) return;
      this.retire(
        gen,
        gitError(
          "IO_ERROR",
          `cat-file --batch-check exited unexpectedly (${signal ?? `code ${code}`})`,
        ),
      );
    });
    if (!child.stdin || !child.stdout || !child.stderr) {
      const pipeErr = gitError(
        "IO_ERROR",
        "cat-file --batch-check spawn did not initialize stdio pipes",
      );
      this.retire(gen, pipeErr);
      throw pipeErr;
    }
    child.stdin.on("error", onFail);
    child.stdout.on("error", onFail);
    child.stderr.on("error", onFail);
    child.stderr.resume();
    child.stdout.on("data", (chunk: Buffer) => {
      if (gen !== this.generation) return;
      this.buf = this.buf.length === 0 ? chunk : Buffer.concat([this.buf, chunk]);
      this.drain(gen);
    });
    return { child, gen };
  }

  private drain(gen: number): void {
    const p = this.pending;
    if (p === null) return;
    const nl = this.buf.indexOf(0x0a);
    if (nl === -1) {
      if (this.buf.length > MAX_BATCH_HEADER_BYTES) {
        this.retire(gen, gitError("REPO_CORRUPT", "cat-file --batch-check header exceeded limit"));
      }
      return;
    }
    const line = this.buf.subarray(0, nl).toString("utf8");
    this.buf = this.buf.subarray(nl + 1);
    if (line.endsWith(" missing") || line.endsWith(" ambiguous")) {
      this.pending = null;
      p.resolve(null);
      return;
    }
    const parts = line.split(" ");
    if (parts.length === 2 && OID_RE.test(parts[0]!) && parts[1] === "submodule") {
      this.pending = null;
      p.resolve({ oid: parts[0]!, type: "submodule", size: 0 });
      return;
    }
    if (parts.length !== 3 || !OID_RE.test(parts[0]!)) {
      // Keep `this.pending` intact so `retire()` rejects it cleanly (Minor #1).
      this.retire(gen, gitError("REPO_CORRUPT", `unexpected batch-check header: ${line}`));
      return;
    }
    const size = Number(parts[2]);
    if (!Number.isSafeInteger(size) || size < 0) {
      this.retire(gen, gitError("REPO_CORRUPT", `invalid batch-check size: ${line}`));
      return;
    }
    this.pending = null;
    p.resolve({ oid: parts[0]!, type: parts[1]!, size });
  }

  query(spec: string): Promise<BatchInfoResult | null> {
    if (spec.includes("\n") || spec.includes("\r") || spec.includes("\0")) {
      return Promise.reject(gitError("INVALID_PATH", `invalid object spec: ${spec}`));
    }
    const next = this.tail.then(
      () => this.querySerialized(spec),
      () => this.querySerialized(spec),
    );
    this.tail = next.catch(() => undefined);
    return next;
  }

  private querySerialized(spec: string): Promise<BatchInfoResult | null> {
    return new Promise((resolve, reject) => {
      let handle: { child: ChildProcessWithoutNullStreams; gen: number };
      try {
        handle = this.ensureChild();
      } catch (err) {
        reject(err);
        return;
      }
      this.pending = { resolve, reject };
      handle.child.stdin.write(`${spec}\n`);
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    this.retire(this.generation, gitError("IO_ERROR", "GitRepo has been closed"));
    if (this.retired.size > 0) {
      await Promise.allSettled([...this.retired]);
    }
  }
}

/**
 * Streaming `git cat-file --batch` helper.
 * Streams blob bytes directly to disk chunks (`streamBlobToFile`) with stdout pause/resume
 * backpressure so peak JS memory is O(chunk) regardless of blob size (Major #10).
 */
class BatchCatFile {
  private readonly git: GitProgram;
  private readonly gitdir: string;
  private child: ChildProcessWithoutNullStreams | null = null;
  private generation = 0;
  private closed = false;
  private buf: Buffer = Buffer.alloc(0);
  private readonly retired = new Set<Promise<void>>();
  private active: {
    state: "header" | "body" | "lf";
    remaining: number;
    totalSize: number;
    targetPath: string;
    mode: number;
    fh: fs.FileHandle | null;
    pendingIo: Promise<void> | null;
    writing: boolean;
    resolve: (bytes: number) => void;
    reject: (err: Error) => void;
  } | null = null;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(git: GitProgram, gitdir: string) {
    this.git = git;
    this.gitdir = gitdir;
  }

  private retire(gen: number, err?: Error): void {
    if (gen !== this.generation) return;
    this.generation += 1;
    const proc = this.child;
    this.child = null;
    this.buf = Buffer.alloc(0);
    const act = this.active;
    this.active = null;
    if (act) {
      const doneErr = err ?? gitError("IO_ERROR", "cat-file --batch terminated");
      const cleanup = (async () => {
        // Wait for any in-flight `fs.open`, `fh.write`, or `fh.close` to settle BEFORE rejecting
        // so extractTree's `finally` never unlinks the reservation while file I/O is pending (Minor #3).
        if (act.pendingIo !== null) {
          await act.pendingIo.catch(() => undefined);
          act.pendingIo = null;
        }
        const fh = act.fh;
        act.fh = null;
        if (fh) {
          await fh.close().catch(() => undefined);
        }
      })().finally(() => {
        act.reject(doneErr);
      });
      this.retired.add(cleanup);
      void cleanup.finally(() => this.retired.delete(cleanup));
    }
    if (proc) {
      const drain = terminateAndDrainChild(proc);
      this.retired.add(drain);
      void drain.finally(() => this.retired.delete(drain));
    }
  }

  private ensureChild(): { child: ChildProcessWithoutNullStreams; gen: number } {
    if (this.closed) throw gitError("IO_ERROR", "GitRepo has been closed");
    if (this.child !== null) return { child: this.child, gen: this.generation };
    const gen = ++this.generation;
    const child = startGit(this.git, this.gitdir, ["cat-file", "--batch"]);
    trackChildClose(child);
    this.child = child;
    this.buf = Buffer.alloc(0);

    const onFail = (err: Error) =>
      this.retire(gen, gitError("IO_ERROR", `cat-file --batch failed: ${err.message}`, err));
    child.on("error", onFail);
    child.on("close", (code, signal) => {
      if (gen !== this.generation) return;
      this.retire(
        gen,
        gitError("IO_ERROR", `cat-file --batch exited unexpectedly (${signal ?? `code ${code}`})`),
      );
    });
    if (!child.stdin || !child.stdout || !child.stderr) {
      const pipeErr = gitError("IO_ERROR", "cat-file --batch spawn did not initialize stdio pipes");
      this.retire(gen, pipeErr);
      throw pipeErr;
    }
    // Always attach pipe error handlers and drain stderr so EPIPE/pipe faults settle active work
    // cleanly as IO_ERROR instead of crashing Node (R6 Major #19).
    child.stdin.on("error", onFail);
    child.stdout.on("error", onFail);
    child.stderr.on("error", onFail);
    child.stderr.resume();
    child.stdout.on("data", (chunk: Buffer) => {
      if (gen !== this.generation) return;
      try {
        this.buf = this.buf.length === 0 ? chunk : Buffer.concat([this.buf, chunk]);
        this.pump(gen);
      } catch (err) {
        this.retire(
          gen,
          gitError("IO_ERROR", `cat-file --batch stream error: ${(err as Error).message}`, err),
        );
      }
    });
    return { child, gen };
  }

  /**
   * Stream a Git commit object's header block (up to `\n\n`, capped at `maxHeaderBytes`) while
   * draining and discarding arbitrarily large commit message bodies in O(1) memory (R6 Minor #29).
   */
  readCommitHeader(
    spec: string,
    maxHeaderBytes = 256 * 1024,
  ): Promise<{ type: string; header: Buffer } | null> {
    const task = this.tail.then(
      () =>
        new Promise<{ type: string; header: Buffer } | null>((resolve, reject) => {
          if (this.closed) {
            reject(gitError("IO_ERROR", "GitRepo has been closed"));
            return;
          }
          let child: ChildProcessWithoutNullStreams;
          let gen: number;
          try {
            ({ child, gen } = this.ensureChild());
          } catch (err) {
            reject(err);
            return;
          }
          if (gen !== this.generation) {
            reject(gitError("IO_ERROR", "cat-file --batch failed to start"));
            return;
          }
          const headerChunks: Buffer[] = [];
          let headerBytes = 0;
          let headerDone = false;
          let prevEndedWithLf = false;
          let objType = "";
          let remaining = 0;
          let state: "header" | "body" | "lf" = "header";
          let settled = false;
          const origOnData = child.stdout.listeners("data")[0] as
            ((chunk: Buffer) => void) | undefined;
          const cleanup = () => {
            child.stdout.off("data", onData);
            child.off("close", onClose);
            child.off("error", onErr);
            child.stdin.off("error", onErr);
            child.stdout.off("error", onErr);
            child.stderr.off("error", onErr);
            if (origOnData) child.stdout.on("data", origOnData);
          };
          const failLocal = (err: Error) => {
            if (settled) return;
            settled = true;
            cleanup();
            this.retire(gen, err);
            reject(err);
          };
          const onClose = () =>
            failLocal(gitError("IO_ERROR", "cat-file --batch closed during readCommitHeader"));
          const onErr = (err: Error) =>
            failLocal(gitError("IO_ERROR", `cat-file --batch failed: ${err.message}`, err));
          const onData = (chunk: Buffer) => {
            if (settled || gen !== this.generation) return;
            this.buf = this.buf.length === 0 ? chunk : Buffer.concat([this.buf, chunk]);
            while (!settled) {
              if (state === "header") {
                const nl = this.buf.indexOf(0x0a);
                if (nl === -1) {
                  if (this.buf.length > MAX_BATCH_HEADER_BYTES) {
                    failLocal(gitError("REPO_CORRUPT", "cat-file --batch header exceeded limit"));
                  }
                  return;
                }
                const line = this.buf.subarray(0, nl).toString("utf8");
                this.buf = this.buf.subarray(nl + 1);
                if (line.endsWith(" missing")) {
                  settled = true;
                  cleanup();
                  resolve(null);
                  return;
                }
                const parts = line.split(" ");
                if (parts.length !== 3 || !OID_RE.test(parts[0]!)) {
                  failLocal(
                    gitError("REPO_CORRUPT", `unexpected cat-file --batch header: ${line}`),
                  );
                  return;
                }
                const size = Number(parts[2]);
                if (!Number.isSafeInteger(size) || size < 0) {
                  failLocal(
                    gitError("REPO_CORRUPT", `invalid object size ${parts[2]} for ${spec}`),
                  );
                  return;
                }
                objType = parts[1]!;
                remaining = size;
                headerDone = objType !== "commit";
                state = "body";
              }
              if (state === "body") {
                if (remaining === 0) {
                  state = "lf";
                } else {
                  if (this.buf.length === 0) return;
                  const take = Math.min(remaining, this.buf.length);
                  const slice = this.buf.subarray(0, take);
                  this.buf = this.buf.subarray(take);
                  remaining -= take;
                  if (!headerDone) {
                    // Check for `\n\n` boundary across chunk seams without buffering message body.
                    if (prevEndedWithLf && slice.length > 0 && slice[0] === 0x0a) {
                      headerDone = true;
                    } else {
                      const sep = slice.indexOf(Buffer.from("\n\n"));
                      const keep = sep === -1 ? slice : slice.subarray(0, sep);
                      headerBytes += keep.length;
                      if (headerBytes > maxHeaderBytes) {
                        failLocal(
                          gitError(
                            "REPO_CORRUPT",
                            `commit header exceeded ${maxHeaderBytes} bytes for ${spec}`,
                          ),
                        );
                        return;
                      }
                      if (keep.length > 0) headerChunks.push(Buffer.from(keep));
                      if (sep !== -1) {
                        headerDone = true;
                      } else {
                        prevEndedWithLf = slice[slice.length - 1] === 0x0a;
                      }
                    }
                  }
                  if (remaining > 0) return;
                  state = "lf";
                }
              }
              if (state === "lf") {
                if (this.buf.length === 0) return;
                const lf = this.buf[0];
                this.buf = this.buf.subarray(1);
                if (lf !== 0x0a) {
                  failLocal(
                    gitError("REPO_CORRUPT", `cat-file --batch missing trailing LF for ${spec}`),
                  );
                  return;
                }
                settled = true;
                cleanup();
                const header =
                  headerChunks.length === 1
                    ? headerChunks[0]!
                    : Buffer.concat(headerChunks, headerBytes);
                resolve({ type: objType, header });
                return;
              }
            }
          };
          if (origOnData) child.stdout.off("data", origOnData);
          child.stdout.on("data", onData);
          child.once("close", onClose);
          child.once("error", onErr);
          child.stdin.once("error", onErr);
          child.stdout.once("error", onErr);
          child.stderr.once("error", onErr);
          if (this.buf.length > 0) {
            const existing = this.buf;
            this.buf = Buffer.alloc(0);
            onData(existing);
          }
          if (!settled) {
            child.stdin.write(`${spec}\n`);
          }
        }),
    );
    this.tail = task.catch(() => undefined);
    return task;
  }

  private pump(gen: number): void {
    const act = this.active;
    if (act === null || act.writing || gen !== this.generation) return;
    const proc = this.child;
    if (proc === null) return;

    if (act.state === "header") {
      const nl = this.buf.indexOf(0x0a);
      if (nl === -1) {
        if (this.buf.length > MAX_BATCH_HEADER_BYTES) {
          this.retire(gen, gitError("REPO_CORRUPT", "cat-file header exceeded max size"));
        }
        return;
      }
      const line = this.buf.subarray(0, nl).toString("utf8");
      this.buf = this.buf.subarray(nl + 1);
      if (line.endsWith(" missing")) {
        this.active = null;
        act.reject(gitError("REPO_CORRUPT", `missing blob object: ${line}`));
        return;
      }
      const parts = line.split(" ");
      if (parts.length !== 3 || !OID_RE.test(parts[0]!)) {
        this.retire(gen, gitError("REPO_CORRUPT", `unexpected cat-file header: ${line}`));
        return;
      }
      if (parts[1] !== "blob") {
        // Retire child so unread non-blob payload never desynchronizes future reads.
        this.retire(gen, gitError("REPO_CORRUPT", `expected blob object, got ${parts[1]}`));
        return;
      }
      const size = Number(parts[2]);
      if (!Number.isSafeInteger(size) || size < 0) {
        this.retire(gen, gitError("REPO_CORRUPT", `invalid cat-file size: ${line}`));
        return;
      }
      act.totalSize = size;
      act.remaining = size;
      act.state = "body";
      act.writing = true;
      proc.stdout.pause();
      const openFlags =
        process.platform === "win32"
          ? "wx"
          : fsSync.constants.O_WRONLY |
            fsSync.constants.O_CREAT |
            fsSync.constants.O_EXCL |
            (fsSync.constants.O_NOFOLLOW ?? 0);
      const openTask = fs.open(act.targetPath, openFlags, act.mode).then(
        async (fh) => {
          if (gen !== this.generation || this.active !== act) {
            await fh.close().catch(() => undefined);
            return;
          }
          act.pendingIo = null;
          act.fh = fh;
          act.writing = false;
          proc.stdout.resume();
          this.pump(gen);
        },
        (err: NodeJS.ErrnoException) => {
          act.pendingIo = null;
          const mapped =
            err.code === "EEXIST"
              ? gitError("INVALID_PATH", `file case or path collision at ${act.targetPath}`, err)
              : gitError("IO_ERROR", `cannot create ${act.targetPath}: ${err.message}`, err);
          this.retire(gen, mapped);
        },
      );
      act.pendingIo = openTask;
      return;
    }

    if (act.state === "body") {
      if (act.remaining === 0) {
        act.state = "lf";
      } else if (this.buf.length > 0) {
        const take = Math.min(act.remaining, this.buf.length);
        const slice = this.buf.subarray(0, take);
        this.buf = this.buf.subarray(take);
        act.remaining -= take;
        act.writing = true;
        proc.stdout.pause();
        const fh = act.fh!;
        const writeTask = (async () => {
          let offset = 0;
          while (offset < slice.length) {
            const { bytesWritten } = await fh.write(slice, offset, slice.length - offset);
            if (bytesWritten <= 0) throw new Error("short write while extracting blob");
            offset += bytesWritten;
          }
        })().then(
          () => {
            if (gen !== this.generation || this.active !== act) return;
            act.pendingIo = null;
            act.writing = false;
            if (act.remaining === 0) act.state = "lf";
            proc.stdout.resume();
            this.pump(gen);
          },
          (err: Error) => {
            act.pendingIo = null;
            this.retire(
              gen,
              gitError("IO_ERROR", `cannot write ${act.targetPath}: ${err.message}`, err),
            );
          },
        );
        act.pendingIo = writeTask;
        return;
      } else {
        return;
      }
    }

    if (act.state === "lf") {
      if (this.buf.length < 1) return;
      if (this.buf[0] !== 0x0a) {
        this.retire(gen, gitError("REPO_CORRUPT", "missing trailing LF after cat-file body"));
        return;
      }
      this.buf = this.buf.subarray(1);
      const fh = act.fh;
      act.fh = null;
      const total = act.totalSize;
      if (fh) {
        // Retain ownership of `this.active` until `fh.close()` settles so close errors reject
        // the extraction cleanly rather than leaving it and `GitRepo.close()` hanging (Major #12).
        act.writing = true;
        proc.stdout.pause();
        const closeTask = fh.close().then(
          () => {
            if (gen !== this.generation || this.active !== act) return;
            act.pendingIo = null;
            this.active = null;
            if (this.child === proc) proc.stdout.resume();
            act.resolve(total);
          },
          (err: Error) => {
            if (gen !== this.generation || this.active !== act) return;
            act.pendingIo = null;
            this.retire(
              gen,
              gitError("IO_ERROR", `cannot close ${act.targetPath}: ${err.message}`, err),
            );
          },
        );
        act.pendingIo = closeTask;
      } else {
        this.active = null;
        act.resolve(total);
      }
    }
  }

  streamBlobToFile(oid: string, targetPath: string, mode: number): Promise<number> {
    if (!OID_RE.test(oid)) return Promise.reject(gitError("INVALID_OID", `invalid oid: ${oid}`));
    const next = this.tail.then(
      () => this.streamSerialized(oid, targetPath, mode),
      () => this.streamSerialized(oid, targetPath, mode),
    );
    this.tail = next.catch(() => undefined);
    return next;
  }

  private streamSerialized(oid: string, targetPath: string, mode: number): Promise<number> {
    return new Promise((resolve, reject) => {
      let handle: { child: ChildProcessWithoutNullStreams; gen: number };
      try {
        handle = this.ensureChild();
      } catch (err) {
        reject(err);
        return;
      }
      this.active = {
        state: "header",
        remaining: 0,
        totalSize: 0,
        targetPath,
        mode,
        fh: null,
        pendingIo: null,
        writing: false,
        resolve,
        reject,
      };
      handle.child.stdin.write(`${oid}\n`);
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    this.retire(this.generation, gitError("IO_ERROR", "GitRepo has been closed"));
    if (this.retired.size > 0) {
      await Promise.allSettled([...this.retired]);
    }
  }
}

/**
 * Safely stream a regular disk file directly into `git hash-object -w --no-filters --stdin`
 * using an already-opened file descriptor (`O_NOFOLLOW | O_NONBLOCK` on Unix) so swapped FIFOs
 * or symlinks never block Git or silently substitute bytes (Major #11).
 */
async function hashDiskFileSafely(
  git: GitProgram,
  gitdir: string,
  filePath: string,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) {
    throw gitError("IO_ERROR", `hash-object aborted for ${filePath}`);
  }
  let preLstat;
  try {
    preLstat = await fs.lstat(filePath);
  } catch (err) {
    throw gitError("IO_ERROR", `cannot stat ${filePath}: ${(err as Error).message}`, err);
  }
  if (!preLstat.isFile()) {
    throw gitError("INVALID_PATH", `source path is not a regular file: ${filePath}`);
  }

  const openFlags =
    process.platform === "win32"
      ? fsSync.constants.O_RDONLY
      : fsSync.constants.O_RDONLY |
        (fsSync.constants.O_NOFOLLOW ?? 0) |
        (fsSync.constants.O_NONBLOCK ?? 0);

  let fh: fs.FileHandle;
  try {
    fh = await fs.open(filePath, openFlags);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ELOOP" || code === "ENXIO") {
      throw gitError("INVALID_PATH", `source path is a symlink or special file: ${filePath}`, err);
    }
    throw gitError("IO_ERROR", `cannot open ${filePath}: ${(err as Error).message}`, err);
  }

  try {
    const fdBefore = await fh.stat();
    if (!fdBefore.isFile()) {
      throw gitError("INVALID_PATH", `source path is not a regular file: ${filePath}`);
    }
    if (
      fdBefore.dev !== preLstat.dev ||
      fdBefore.ino !== preLstat.ino ||
      fdBefore.size !== preLstat.size ||
      fdBefore.mtimeMs !== preLstat.mtimeMs
    ) {
      throw gitError("SOURCE_CHANGED", `source changed during open: ${filePath}`);
    }

    // Stream directly from the already-opened, fstat-verified `fh.fd` as Git's stdin on BOTH
    // Unix AND Windows (`hash-object -w --stdin --no-filters`, zero pathname reopen, zero JS
    // buffering, R6 Major #20) with `core.fsync=objects,reference` enabled (R6 Major #24).
    const NULL_CONFIG = process.platform === "win32" ? "NUL" : "/dev/null";
    const hashArgs = [
      "--git-dir",
      gitdir,
      "--literal-pathspecs",
      "--no-replace-objects",
      "-c",
      "core.autocrlf=false",
      "-c",
      "core.safecrlf=false",
      "-c",
      "core.eol=lf",
      "-c",
      "core.protectNTFS=false",
      "-c",
      `core.hooksPath=${NULL_CONFIG}`,
      "-c",
      "commit.gpgsign=false",
      "-c",
      "i18n.commitEncoding=utf-8",
      "-c",
      "core.fsync=objects,reference",
      "-c",
      "core.fsyncMethod=batch",
      "-c",
      "gc.auto=0",
      "hash-object",
      "-w",
      "--stdin",
      "--no-filters",
    ];
    if (signal?.aborted) {
      throw gitError("IO_ERROR", `hash-object aborted for ${filePath}`);
    }
    const oid = await new Promise<string>((resolve, reject) => {
      const child = spawn(git.program, hashArgs, {
        env: isolatedEnv(git),
        windowsHide: true,
        stdio: [fh.fd, "pipe", "pipe"],
      });
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      let settled = false;
      let closed = false;
      let pendingErr: Error | null = null;
      const destroyStdio = () => {
        try {
          child.stdout?.destroy();
        } catch {
          // ignore
        }
        try {
          child.stderr?.destroy();
        } catch {
          // ignore
        }
      };
      const onAbort = () => {
        fail(gitError("IO_ERROR", `hash-object aborted for ${filePath}`));
      };
      const cleanupAbort = () => {
        signal?.removeEventListener("abort", onAbort);
      };
      const fail = (err: Error) => {
        if (pendingErr === null) pendingErr = err;
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        destroyStdio();
        if (closed || child.pid === undefined) {
          cleanupAbort();
          if (settled) return;
          settled = true;
          reject(pendingErr);
        }
      };
      // Register child error/exit/close listeners BEFORE AbortSignal so an already-aborted signal
      // can NEVER miss `close` and hang `hashDiskFileSafely` / `close()` (R8 Plugin Major #2/#3).
      let postExitTimer: ReturnType<typeof setTimeout> | null = null;
      const clearPostExitTimer = () => {
        if (postExitTimer !== null) {
          clearTimeout(postExitTimer);
          postExitTimer = null;
        }
      };
      child.on("error", fail);
      child.once("exit", () => {
        if (pendingErr !== null) {
          destroyStdio();
          return;
        }
        postExitTimer = setTimeout(() => {
          postExitTimer = null;
          if (!closed) {
            fail(
              gitError(
                "IO_ERROR",
                `hash-object stdio pipe remained open after child exit for ${filePath}`,
              ),
            );
          }
        }, 250);
        postExitTimer.unref?.();
      });
      child.on("close", (code, exitSignal) => {
        closed = true;
        clearPostExitTimer();
        cleanupAbort();
        if (settled) return;
        settled = true;
        if (pendingErr !== null) {
          reject(pendingErr);
          return;
        }
        if (exitSignal !== null || code !== 0) {
          const msg = Buffer.concat(stderr).toString("utf8").trim();
          reject(
            gitError(
              "IO_ERROR",
              `hash-object failed for ${filePath}: ${msg || exitSignal || `exit ${code}`}`,
            ),
          );
          return;
        }
        const out = Buffer.concat(stdout).toString("ascii").trim();
        if (!OID_RE.test(out)) {
          reject(gitError("IO_ERROR", `hash-object returned invalid oid: ${out}`));
          return;
        }
        resolve(out);
      });
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }
      if (!child.stdout || !child.stderr) {
        fail(gitError("IO_ERROR", `hash-object spawn missing stdio pipes for ${filePath}`));
        return;
      }
      child.stdout.on("error", fail);
      child.stderr.on("error", fail);
      child.stdout.on("data", (c: Buffer) => stdout.push(c));
      child.stderr.on("data", (c: Buffer) => stderr.push(c));
    });

    const fdAfter = await fh.stat();
    if (
      !fdAfter.isFile() ||
      fdAfter.size !== fdBefore.size ||
      fdAfter.mtimeMs !== fdBefore.mtimeMs
    ) {
      throw gitError("SOURCE_CHANGED", `source file modified during hash: ${filePath}`);
    }
    let postLstat;
    try {
      postLstat = await fs.lstat(filePath);
    } catch (err) {
      throw gitError("SOURCE_CHANGED", `source disappeared during hash: ${filePath}`, err);
    }
    if (
      !postLstat.isFile() ||
      postLstat.dev !== fdBefore.dev ||
      postLstat.ino !== fdBefore.ino ||
      postLstat.size !== fdBefore.size ||
      postLstat.mtimeMs !== fdBefore.mtimeMs
    ) {
      throw gitError("SOURCE_CHANGED", `source path replaced during hash: ${filePath}`);
    }
    return oid;
  } finally {
    await fh.close().catch(() => undefined);
  }
}

function parseLsTreeZ(buf: Buffer, withSize: boolean, stripPrefix: string): GitTreeEntry[] {
  const entries: GitTreeEntry[] = [];
  let pos = 0;
  while (pos < buf.length) {
    const nul = buf.indexOf(0, pos);
    if (nul === -1) break;
    const record = buf.subarray(pos, nul);
    pos = nul + 1;
    if (record.length === 0) continue;
    const tab = record.indexOf(0x09);
    if (tab === -1) {
      throw gitError("REPO_CORRUPT", "malformed git ls-tree -z record (missing TAB)");
    }
    const header = record.subarray(0, tab).toString("ascii");
    const parts = header.trim().split(/\s+/);
    const mode = parts[0];
    const type = parts[1];
    const oid = parts[2];
    // Filter ignored entries (submodules/symlinks/trees) BEFORE decoding UTF-8 names (Minor #4).
    if (type !== "blob" || (mode !== "100644" && mode !== "100755")) continue;
    if (!oid || !OID_RE.test(oid)) {
      throw gitError("REPO_CORRUPT", `invalid oid in ls-tree output: ${header}`);
    }
    const rawRel = decodeStrictUtf8(record.subarray(tab + 1), "ls-tree path");
    const rel =
      stripPrefix !== "" && rawRel.startsWith(`${stripPrefix}/`)
        ? rawRel.slice(stripPrefix.length + 1)
        : rawRel;
    const entry: GitTreeEntry = { rel, oid, mode: mode as GitFileMode };
    if (withSize) {
      const sizeNum = Number(parts[3]);
      if (!Number.isSafeInteger(sizeNum) || sizeNum < 0) {
        throw gitError("REPO_CORRUPT", `invalid blob size in ls-tree -l: ${header}`);
      }
      entry.size = sizeNum;
    }
    entries.push(entry);
  }
  return entries;
}

function openPlumbingRepo(git: GitProgram, gitdir: string): GitRepo {
  const hookScope = new AsyncLocalStorage<ReadonlySet<symbol>>();
  const activeHooks = new Set<symbol>();
  const batchCheck = new BatchCheck(git, gitdir);
  const batchCat = new BatchCatFile(git, gitdir);
  let closing = false;
  let closed = false;
  let inFlight = 0;
  let closePromise: Promise<void> | null = null;
  const drainWaiters: Array<() => void> = [];
  const closeAbort = new AbortController();
  const runRepoGit = (
    args: string[],
    opts: { input?: Uint8Array; env?: NodeJS.ProcessEnv; allowNonZero?: boolean } = {},
  ) => runGit(git, gitdir, args, { ...opts, signal: closeAbort.signal });

  const notifyDrained = () => {
    if (inFlight === 0 && drainWaiters.length > 0) {
      const list = drainWaiters.splice(0);
      for (const resolve of list) resolve();
    }
  };

  async function runAdmitted<T>(fn: () => Promise<T>): Promise<T> {
    if (closed || closing) {
      throw gitError("IO_ERROR", "GitRepo has been closed");
    }
    inFlight += 1;
    try {
      return await fn();
    } finally {
      inFlight -= 1;
      notifyDrained();
    }
  }

  /**
   * Resolve subtree OID at `prefix` under `commitOid`, distinguishing legitimate absence (`null`)
   * from repository corruption (`REPO_CORRUPT`) (Major #17).
   */
  async function resolveSubtreeOid(commitOid: string, prefix: string): Promise<string | null> {
    const commitInfo = await batchCheck.query(commitOid);
    if (commitInfo === null) return null;
    if (commitInfo.type !== "commit") {
      throw gitError("INVALID_OID", `${commitOid} is not a commit (${commitInfo.type})`);
    }
    const rootTree = await batchCheck.query(`${commitOid}^{tree}`);
    if (rootTree === null || rootTree.type !== "tree") {
      throw gitError("REPO_CORRUPT", `commit ${commitOid} references missing or non-tree root`);
    }
    if (prefix === "") return rootTree.oid;

    let curTree = rootTree.oid;
    for (const seg of prefix.split("/")) {
      const ls = await runRepoGit(["ls-tree", "-z", curTree, "--", seg], {
        allowNonZero: true,
      });
      if (ls.status !== 0) {
        throw gitError("REPO_CORRUPT", `git ls-tree failed on ${curTree}: ${ls.stderr}`);
      }
      if (ls.stdout.length === 0) return null;
      const nul = ls.stdout.indexOf(0);
      const record = nul === -1 ? ls.stdout : ls.stdout.subarray(0, nul);
      const tab = record.indexOf(0x09);
      if (tab === -1) {
        throw gitError("REPO_CORRUPT", `malformed ls-tree entry in ${curTree}`);
      }
      const header = record.subarray(0, tab).toString("ascii").trim().split(/\s+/);
      const name = decodeStrictUtf8(record.subarray(tab + 1), "ls-tree segment");
      if (name !== seg) return null;
      const type = header[1];
      const oid = header[2];
      if (type !== "tree") return null;
      if (!oid || !OID_RE.test(oid)) {
        throw gitError("REPO_CORRUPT", `invalid subtree oid in ${curTree}`);
      }
      const subInfo = await batchCheck.query(oid);
      if (subInfo === null || subInfo.type !== "tree") {
        throw gitError("REPO_CORRUPT", `subtree ${oid} at ${prefix} is missing or corrupt`);
      }
      curTree = oid;
    }
    return curTree;
  }

  async function listTreeInternal(
    commitOid: string,
    prefix: string,
    opts?: { withSize?: boolean },
  ): Promise<GitTreeEntry[] | null> {
    if (!OID_RE.test(commitOid)) {
      throw gitError("INVALID_OID", `invalid commitOid: ${commitOid}`);
    }
    if (prefix !== "" && !isSafeRelPath(prefix)) {
      throw gitError("INVALID_PATH", `unsafe prefix: ${prefix}`);
    }
    const treeOid = await resolveSubtreeOid(commitOid, prefix);
    if (treeOid === null) return null;

    const withSize = opts?.withSize === true;
    const args = withSize
      ? ["ls-tree", "-z", "-r", "-l", treeOid]
      : ["ls-tree", "-z", "-r", treeOid];
    const ls = await runRepoGit(args, { allowNonZero: true });
    if (ls.status !== 0) {
      throw gitError("REPO_CORRUPT", `git ls-tree failed on ${treeOid}: ${ls.stderr}`);
    }
    return parseLsTreeZ(ls.stdout, withSize, "");
  }

  async function hashCommitFiles(
    files: readonly GitCommitFile[],
  ): Promise<Array<{ rel: string; oid: string; mode: GitFileMode }>> {
    for (const f of files) {
      if (!isSafeRelPath(f.rel)) throw gitError("INVALID_PATH", `unsafe file path: ${f.rel}`);
    }
    const results: Array<{ rel: string; oid: string; mode: GitFileMode }> = [];
    for (const f of files) {
      const mode: GitFileMode = f.mode ?? "100644";
      if (f.source.kind === "file") {
        const oid = await hashDiskFileSafely(git, gitdir, f.source.path, closeAbort.signal);
        results.push({ rel: f.rel, oid, mode });
      } else {
        const res = await runRepoGit(["hash-object", "-w", "--no-filters", "--stdin"], {
          input: f.source.body,
        });
        results.push({ rel: f.rel, oid: res.stdout.toString("ascii").trim(), mode });
      }
    }
    return results;
  }

  return {
    resolveHead(): Promise<{ ref: string; commit: string | null }> {
      return runAdmitted(async () => {
        const sym = await runRepoGit(["symbolic-ref", "HEAD"], { allowNonZero: true });
        if (sym.status !== 0) {
          throw gitError(
            "INVALID_REF",
            `HEAD is detached, unreadable, or corrupt in ${gitdir}: ${sym.stderr}`,
          );
        }
        // Strip ONLY the trailing protocol newline, preserving any valid trailing Unicode spaces (Major #14).
        const ref = stripSingleTrailingNewline(
          decodeStrictUtf8(sym.stdout, "symbolic-ref HEAD", "INVALID_REF"),
        );
        if (!ref.startsWith("refs/")) {
          throw gitError("INVALID_REF", `HEAD points to non-ref target: ${ref}`);
        }

        // Use exact non-DWIM `show-ref --verify -- <ref>` so an unborn `refs/heads/main` can
        // never resolve to `refs/heads/refs/heads/main` (Major #13).
        const resolveExactCommit = async (): Promise<string | null> => {
          const shown = await runRepoGit(["show-ref", "--verify", "--", ref], {
            allowNonZero: true,
          });
          if (shown.status !== 0) return null;
          const line = stripSingleTrailingNewline(
            decodeStrictUtf8(shown.stdout, "show-ref --verify"),
          );
          const sp = line.indexOf(" ");
          if (sp === -1 || line.slice(sp + 1) !== ref) {
            throw gitError("INVALID_REF", `unexpected show-ref output for ${ref}: ${line}`);
          }
          const rawOid = line.slice(0, sp);
          if (!OID_RE.test(rawOid)) {
            throw gitError("INVALID_REF", `ref ${ref} resolved to invalid oid ${rawOid}`);
          }
          // Peel annotated tags (if any) strictly by OID (no ref DWIM).
          const peeled = await runRepoGit(
            ["rev-parse", "--verify", "--quiet", `${rawOid}^{commit}`],
            { allowNonZero: true },
          );
          if (peeled.status !== 0) {
            throw gitError("INVALID_REF", `ref ${ref} (${rawOid}) does not resolve to a commit`);
          }
          const oid = stripSingleTrailingNewline(peeled.stdout.toString("ascii"));
          if (!OID_RE.test(oid)) {
            throw gitError("INVALID_REF", `ref ${ref} peeled to invalid oid ${oid}`);
          }
          return oid;
        };

        const first = await resolveExactCommit();
        if (first !== null) return { ref, commit: first };

        // Distinguish unborn branch vs broken loose/packed ref vs concurrent first-commit race.
        // A directory at `loosePath` means only nested refs/dirs exist — never a corrupt exact ref (R5 Minor #21).
        const checkLooseAndRetry = async (): Promise<{ ref: string; commit: string } | null> => {
          const loosePath = path.join(gitdir, ...ref.split("/"));
          let looseExists = false;
          try {
            const st = await fs.lstat(loosePath);
            if (!st.isDirectory()) {
              looseExists = true;
            }
          } catch (err) {
            const code = (err as NodeJS.ErrnoException).code;
            if (code !== "ENOENT") {
              throw gitError(
                "IO_ERROR",
                `cannot stat loose ref ${ref}: ${(err as Error).message}`,
                err,
              );
            }
          }
          if (looseExists) {
            // A concurrent first commit may have published the loose ref just before lstat: retry!
            const retried = await resolveExactCommit();
            if (retried !== null) return { ref, commit: retried };
            throw gitError("INVALID_REF", `loose ref ${ref} exists but is invalid or empty`);
          }
          return null;
        };

        const existsRes = await runRepoGit(["show-ref", "--exists", ref], {
          allowNonZero: true,
        });
        if (existsRes.status === 2) {
          const raced = await checkLooseAndRetry();
          if (raced !== null) return raced;
          return { ref, commit: null };
        }
        if (existsRes.status === 0) {
          const retried = await resolveExactCommit();
          if (retried !== null) return { ref, commit: retried };
          throw gitError("INVALID_REF", `ref ${ref} exists but does not resolve to a valid commit`);
        }
        // Only fall back to strict packed-refs inspection when `show-ref --exists` is genuinely
        // unsupported by an older Git (< 2.43); any other nonzero exit is an error (R5 Minor #22).
        if (!/unknown option.*exists|usage: git show-ref/i.test(existsRes.stderr)) {
          throw gitError(
            "INVALID_REF",
            `cannot inspect ref ${ref}: ${existsRes.stderr || `exit ${existsRes.status}`}`,
          );
        }
        const retried = await resolveExactCommit();
        if (retried !== null) return { ref, commit: retried };
        const raced = await checkLooseAndRetry();
        if (raced !== null) return raced;
        const packedEntries = await readPackedRefsStrict(gitdir, "INVALID_REF");
        const refBytes = Buffer.from(ref, "utf8");
        if (packedEntries.some((entry) => entry.nameBytes.equals(refBytes))) {
          const retriedPacked = await resolveExactCommit();
          if (retriedPacked !== null) return { ref, commit: retriedPacked };
          throw gitError(
            "INVALID_REF",
            `packed ref ${ref} exists but its target commit is invalid`,
          );
        }
        return { ref, commit: null };
      });
    },

    listTree(
      commitOid: string,
      prefix: string,
      opts?: { withSize?: boolean },
    ): Promise<GitTreeEntry[] | null> {
      return runAdmitted(() => listTreeInternal(commitOid, prefix, opts));
    },

    walkHistory(opts: GitWalkHistoryOptions): Promise<GitHistoryEntry[]> {
      return runAdmitted(async () => {
        if (!OID_RE.test(opts.fromCommit)) {
          throw gitError("INVALID_OID", `invalid fromCommit: ${opts.fromCommit}`);
        }
        if (opts.prefix !== "" && !isSafeRelPath(opts.prefix)) {
          throw gitError("INVALID_PATH", `unsafe prefix: ${opts.prefix}`);
        }
        if (opts.limit === 0 || opts.maxWalk === 0) return [];

        // Load shallow boundary commits via bounded non-blocking regular-file read so a FIFO
        // at `$GIT_DIR/shallow` can never hang walkHistory() or close() (R10 Plugin Major #6).
        const shallowSet = new Set<string>();
        const shallowRaw = await readRegularFileNoBlock(
          path.join(gitdir, "shallow"),
          MAX_PACKED_REFS_BYTES,
          "REPO_CORRUPT",
          "shallow",
        );
        if (shallowRaw !== null) {
          for (const line of shallowRaw.toString("utf8").split(/\r?\n/)) {
            const trimmed = line.trim();
            if (OID_RE.test(trimmed)) shallowSet.add(trimmed);
          }
        }

        type CommitNode = {
          commit: string;
          rootTree: string;
          firstParent: string | null;
          committerLine: string | null;
        };

        const parseCommitterTime = (node: CommitNode): number => {
          if (node.committerLine === null) {
            throw gitError("REPO_CORRUPT", `commit ${node.commit} missing committer header`);
          }
          const m = /\s(-?\d+)\s+[+-]\d{4}$/.exec(node.committerLine);
          if (!m) {
            throw gitError("REPO_CORRUPT", `invalid committer line in commit ${node.commit}`);
          }
          const ts = Number(m[1]);
          if (!Number.isSafeInteger(ts)) {
            throw gitError("REPO_CORRUPT", `invalid committer timestamp in commit ${node.commit}`);
          }
          return ts;
        };

        const readCommit = async (
          oid: string,
          missingIsNull: boolean,
        ): Promise<CommitNode | null> => {
          const obj = await batchCat.readCommitHeader(oid);
          if (obj === null) {
            if (missingIsNull) return null;
            throw gitError("REPO_CORRUPT", `missing commit object ${oid}`);
          }
          if (obj.type !== "commit") {
            throw gitError(
              missingIsNull ? "INVALID_OID" : "REPO_CORRUPT",
              `object ${oid} is ${obj.type}, expected commit`,
            );
          }
          const headerLines = obj.header.toString("utf8").split("\n");
          let rootTree: string | null = null;
          let firstParent: string | null = null;
          let committerLine: string | null = null;
          for (const line of headerLines) {
            if (line.startsWith("tree ") && rootTree === null) {
              const cand = line.slice(5);
              if (!OID_RE.test(cand)) {
                throw gitError("REPO_CORRUPT", `invalid tree oid in commit ${oid}: ${cand}`);
              }
              rootTree = cand;
            } else if (line.startsWith("parent ") && firstParent === null) {
              const cand = line.slice(7);
              if (!OID_RE.test(cand)) {
                throw gitError("REPO_CORRUPT", `invalid parent oid in commit ${oid}: ${cand}`);
              }
              firstParent = cand;
            } else if (line.startsWith("committer ")) {
              committerLine = line;
            }
          }
          if (rootTree === null) {
            throw gitError("REPO_CORRUPT", `commit ${oid} missing tree header`);
          }
          if (shallowSet.has(oid)) {
            firstParent = null;
          }
          return { commit: oid, rootTree, firstParent, committerLine };
        };

        // Resolve subtree OIDs via persistent batch-check (O(1) subprocesses instead of O(N)).
        const subtreeAt = async (row: {
          commit: string;
          rootTree: string;
        }): Promise<string | null> => {
          if (opts.prefix === "") {
            const info = await batchCheck.query(row.rootTree);
            if (info === null || info.type !== "tree") {
              throw gitError("REPO_CORRUPT", `root tree ${row.rootTree} missing for ${row.commit}`);
            }
            return row.rootTree;
          }
          const rootInfo = await batchCheck.query(row.rootTree);
          if (rootInfo === null || rootInfo.type !== "tree") {
            throw gitError("REPO_CORRUPT", `root tree ${row.rootTree} missing for ${row.commit}`);
          }
          if (opts.prefix.includes("\n") || opts.prefix.includes("\r")) {
            return resolveSubtreeOid(row.commit, opts.prefix);
          }
          const sub = await batchCheck.query(`${row.rootTree}:${opts.prefix}`);
          if (sub === null || sub.type !== "tree") {
            return resolveSubtreeOid(row.commit, opts.prefix);
          }
          return sub.oid;
        };

        // Lazy first-parent traversal strictly stopping at subtree disappearance, `limit`, or
        // `maxWalk` so missing ancestors beyond the contract boundary are never read (R5 Minor #24).
        const start = await readCommit(opts.fromCommit, true);
        if (start === null) return [];
        const startTree = await subtreeAt(start);
        if (startTree === null) return [];

        const out: GitHistoryEntry[] = [];
        let curr: CommitNode = start;
        let currTree: string | null = startTree;
        let oldestVisited: CommitNode = start;

        for (let step = 0; step < opts.maxWalk && out.length < opts.limit; step += 1) {
          if (currTree === null) break;
          oldestVisited = curr;
          const currTime = parseCommitterTime(curr);
          if (curr.firstParent === null) {
            out.push({
              commit: curr.commit,
              tree: currTree,
              committerTime: currTime,
            });
            break;
          }
          const parent = (await readCommit(curr.firstParent, false))!;
          const parentTree = await subtreeAt(parent);
          if (parentTree !== currTree) {
            out.push({
              commit: curr.commit,
              tree: currTree,
              committerTime: currTime,
            });
          }
          if (parentTree === null) break;
          curr = parent;
          currTree = parentTree;
        }

        if (out.length === 0) {
          out.push({
            commit: oldestVisited.commit,
            tree: startTree,
            committerTime: parseCommitterTime(oldestVisited),
          });
        }
        return out;
      });
    },

    extractTree(opts: GitExtractTreeOptions): Promise<GitExtractTreeResult> {
      return runAdmitted(async () => {
        if (!OID_RE.test(opts.commitOid)) {
          throw gitError("INVALID_OID", `invalid commitOid: ${opts.commitOid}`);
        }
        if (opts.prefix !== "" && !isSafeRelPath(opts.prefix)) {
          throw gitError("INVALID_PATH", `unsafe prefix: ${opts.prefix}`);
        }
        let filterSet: Set<string> | null = null;
        if (opts.onlyPaths !== undefined) {
          filterSet = new Set();
          for (const p of opts.onlyPaths) {
            if (!isSafeRelPath(p)) throw gitError("INVALID_PATH", `unsafe onlyPath: ${p}`);
            filterSet.add(p);
          }
        }

        // Pin `destDir` directly with O_DIRECTORY | O_NOFOLLOW FIRST (creating only on ENOENT) so
        // there is no pre-pin lstat/realpath gap, reserve Git-forbidden `.git` inside that inode,
        // and keep only an O(depth) stack of active ancestor dir fds (R10 Majors #1, #2, #7).
        type PinnedDirEntry = {
          rel: string;
          fh: fs.FileHandle;
          path: string;
          dev: number | bigint;
          ino: number | bigint;
          base: string;
        };
        let rootPin: PinnedDirEntry | null = null;
        let rootLogical = opts.destDir;
        let rootBase = opts.destDir;
        if (process.platform === "win32") {
          let destStat = null;
          try {
            destStat = await fs.lstat(opts.destDir);
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
              throw gitError("IO_ERROR", `cannot lstat ${opts.destDir}: ${(err as Error).message}`);
            }
          }
          if (destStat !== null) {
            if (!destStat.isDirectory() || destStat.isSymbolicLink()) {
              throw gitError(
                "DEST_NOT_EMPTY",
                `${opts.destDir} exists and is not a real directory`,
              );
            }
          } else {
            await fs.mkdir(opts.destDir, { recursive: true });
          }
          rootLogical = opts.destDir;
          rootBase = opts.destDir;
        } else {
          let rootOpened;
          try {
            rootOpened = await openPinnedDirFd(opts.destDir);
          } catch (err) {
            const code = (err as NodeJS.ErrnoException).code;
            if (code === "ENOENT") {
              await fs.mkdir(opts.destDir, { recursive: true });
              try {
                rootOpened = await openPinnedDirFd(opts.destDir);
              } catch (err2) {
                const c2 = (err2 as NodeJS.ErrnoException).code;
                if (c2 === "ELOOP" || c2 === "ENOTDIR") {
                  throw gitError(
                    "DEST_NOT_EMPTY",
                    `${opts.destDir} exists and is not a real directory`,
                    err2,
                  );
                }
                throw gitError(
                  "IO_ERROR",
                  `cannot pin ${opts.destDir}: ${(err2 as Error).message}`,
                  err2,
                );
              }
            } else if (code === "ELOOP" || code === "ENOTDIR") {
              throw gitError(
                "DEST_NOT_EMPTY",
                `${opts.destDir} exists and is not a real directory`,
                err,
              );
            } else {
              throw gitError(
                "IO_ERROR",
                `cannot pin ${opts.destDir}: ${(err as Error).message}`,
                err,
              );
            }
          }
          rootLogical = opts.destDir;
          rootBase = rootOpened.procPath ?? opts.destDir;
          rootPin = {
            rel: "",
            fh: rootOpened.fh,
            path: rootLogical,
            dev: rootOpened.dev,
            ino: rootOpened.ino,
            base: rootBase,
          };
        }

        const lockPath = path.join(rootBase, EXTRACT_LOCK_NAME);
        let lockOwned = false;
        const lockOpenFlags =
          process.platform === "win32"
            ? "wx"
            : fsSync.constants.O_WRONLY |
              fsSync.constants.O_CREAT |
              fsSync.constants.O_EXCL |
              (fsSync.constants.O_NOFOLLOW ?? 0);
        const activeStack: PinnedDirEntry[] = [];
        const closeStackDownTo = async (keepLen: number) => {
          while (activeStack.length > keepLen) {
            const popped = activeStack.pop()!;
            await popped.fh.close().catch(() => undefined);
          }
        };
        const assertStackPinned = async () => {
          if (rootPin === null || rootPin.base.startsWith("/proc/self/fd/")) return;
          for (const p of [rootPin, ...activeStack]) {
            const st = await fs.lstat(p.path).catch((err) => {
              throw gitError("IO_ERROR", `directory ${p.path} disappeared during extraction`, err);
            });
            if (!st.isDirectory() || st.dev !== p.dev || st.ino !== p.ino) {
              throw gitError(
                "DEST_NOT_EMPTY",
                `directory ${p.path} was replaced during extraction`,
              );
            }
          }
        };

        try {
          try {
            const lockFh = await fs.open(lockPath, lockOpenFlags, 0o600);
            lockOwned = true;
            await lockFh.close();
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code === "EEXIST") {
              throw gitError("DEST_NOT_EMPTY", `${opts.destDir} is currently locked or not empty`);
            }
            throw gitError(
              "IO_ERROR",
              `cannot lock ${opts.destDir}: ${(err as Error).message}`,
              err,
            );
          }

          const existing = await fs.readdir(rootBase);
          if (existing.some((name) => name !== EXTRACT_LOCK_NAME)) {
            throw gitError("DEST_NOT_EMPTY", `${opts.destDir} is not empty`);
          }

          const listed = await listTreeInternal(opts.commitOid, opts.prefix, { withSize: false });
          if (listed === null || listed.length === 0) {
            return { files: [], totalBytes: 0 };
          }
          const selected =
            filterSet === null ? listed : listed.filter((e) => filterSet!.has(e.rel));
          if (selected.length === 0) {
            return { files: [], totalBytes: 0 };
          }

          // Preflight ALL selected paths against destination platform constraints BEFORE writing (Minor #5).
          for (const entry of selected) {
            if (!isSafeRelPath(entry.rel) || !isWin32ExtractablePath(entry.rel)) {
              throw gitError(
                "INVALID_PATH",
                `unsafe or unextractable tree entry path: ${entry.rel}`,
              );
            }
          }

          // `listTreeInternal` yields Git's depth-first tree order, so every directory subtree is
          // already visited contiguously by our O(depth) active directory fd stack (Major #7).

          const files: string[] = [];
          let totalBytes = 0;
          const createdDirs = new Set<string>();

          for (const entry of selected) {
            const parts = entry.rel.split("/");
            const dirParts = parts.slice(0, -1);
            // Pop stack entries that are not prefixes of the current entry's parent chain.
            let common = 0;
            while (common < activeStack.length && common < dirParts.length) {
              const expectedRel = dirParts.slice(0, common + 1).join("/");
              if (activeStack[common]!.rel !== expectedRel) break;
              common += 1;
            }
            await closeStackDownTo(common);

            let parentBase =
              activeStack.length > 0 ? activeStack[activeStack.length - 1]!.base : rootBase;
            let curLogical =
              activeStack.length > 0 ? activeStack[activeStack.length - 1]!.path : rootLogical;
            for (let i = common; i < dirParts.length; i += 1) {
              const part = dirParts[i]!;
              const nextRel = dirParts.slice(0, i + 1).join("/");
              curLogical = path.join(curLogical, part);
              const nextStepPath = path.join(parentBase, part);
              if (!createdDirs.has(nextRel)) {
                await assertStackPinned();
                try {
                  await fs.mkdir(nextStepPath);
                } catch (err) {
                  if ((err as NodeJS.ErrnoException).code === "EEXIST") {
                    throw gitError(
                      "INVALID_PATH",
                      `directory case or path collision at ${nextRel}`,
                    );
                  }
                  throw gitError(
                    "IO_ERROR",
                    `cannot create directory ${nextRel}: ${(err as Error).message}`,
                    err,
                  );
                }
                createdDirs.add(nextRel);
              }
              if (process.platform !== "win32") {
                const opened = await openPinnedDirFd(nextStepPath).catch((err) => {
                  throw gitError(
                    "IO_ERROR",
                    `cannot pin directory ${nextRel}: ${(err as Error).message}`,
                    err,
                  );
                });
                const pushed: PinnedDirEntry = {
                  rel: nextRel,
                  fh: opened.fh,
                  path: curLogical,
                  dev: opened.dev,
                  ino: opened.ino,
                  base: opened.procPath ?? curLogical,
                };
                activeStack.push(pushed);
                parentBase = pushed.base;
              } else {
                parentBase = curLogical;
              }
            }
            await assertStackPinned();
            const target = path.join(parentBase, parts[parts.length - 1]!);
            const mode = entry.mode === "100755" ? 0o777 : 0o666;
            const bytes = await batchCat.streamBlobToFile(entry.oid, target, mode);
            totalBytes += bytes;
            files.push(entry.rel);
          }

          return { files, totalBytes };
        } finally {
          await closeStackDownTo(0);
          if (lockOwned) {
            await fs.rm(lockPath, { force: true }).catch(() => undefined);
          }
          await rootPin?.fh.close().catch(() => undefined);
        }
      });
    },

    commit(input: GitCommitInput): Promise<string> {
      return runAdmitted(async () => {
        // Snapshot mutable operands upfront so beforeMoveRef cannot alter CAS target/parent (Major #2).
        const refName = String(input.ref);
        const expectedParent = input.parent === null ? null : String(input.parent);
        const prefix = String(input.prefix);
        const message = String(input.message);
        const author: GitIdentity = {
          name: String(input.author.name),
          email: String(input.author.email),
        };
        const committer: GitIdentity = {
          name: String(input.committer.name),
          email: String(input.committer.email),
        };
        const whenSeconds = input.when.seconds;
        const whenOffset = input.when.offset;
        const change = input.change;
        const beforeMoveRef = input.beforeMoveRef;

        if (expectedParent !== null && !OID_RE.test(expectedParent)) {
          throw gitError("INVALID_OID", `invalid parent oid: ${expectedParent}`);
        }
        if (prefix !== "" && !isSafeRelPath(prefix)) {
          throw gitError("INVALID_PATH", `unsafe prefix: ${prefix}`);
        }
        if (!refName.startsWith("refs/")) {
          throw gitError("INVALID_REF", `invalid ref name: ${refName}`);
        }
        // Validate full refname with Git's canonical validator BEFORE any hook or filesystem path
        // work (rejects `.lock` suffix, `..`, `@{`, control chars, etc., R5 Major #12).
        const refFmt = await runRepoGit(["check-ref-format", refName], {
          allowNonZero: true,
        });
        if (refFmt.status !== 0) {
          throw gitError("INVALID_REF", `invalid ref name: ${refName}`);
        }
        if (!Number.isFinite(whenSeconds) || whenSeconds < 0) {
          throw gitError("INVALID_PATH", `invalid commit timestamp: ${whenSeconds}`);
        }
        validateIdentity(author, "author");
        validateIdentity(committer, "committer");

        const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-gitcl-idx-"));
        const tmpIndex = path.join(tmpDir, "index");
        const indexEnv: NodeJS.ProcessEnv = { GIT_INDEX_FILE: tmpIndex };
        let treeOid: string;
        let commitOid: string;

        try {
          if (expectedParent !== null) {
            const parentInfo = await batchCheck.query(expectedParent);
            if (parentInfo === null) {
              throw gitError("PARENT_NOT_FOUND", `parent ${expectedParent} is not in repository`);
            }
            if (parentInfo.type !== "commit") {
              throw gitError(
                "INVALID_OID",
                `parent ${expectedParent} is not a commit (${parentInfo.type})`,
              );
            }
            const parentTreeInfo = await batchCheck.query(`${expectedParent}^{tree}`);
            if (parentTreeInfo === null || parentTreeInfo.type !== "tree") {
              throw gitError("REPO_CORRUPT", `parent ${expectedParent} has no valid tree`);
            }
          }
          if (change.kind === "graft") {
            if (change.tree !== null) {
              if (!OID_RE.test(change.tree)) {
                throw gitError("INVALID_OID", `invalid graft tree oid: ${change.tree}`);
              }
              const graftInfo = await batchCheck.query(change.tree);
              if (graftInfo === null || graftInfo.type !== "tree") {
                throw gitError("INVALID_OID", `graft oid ${change.tree} is not a tree`);
              }
            }
            type RawTreeEntry = { mode: string; type: string; oid: string; name: Buffer };
            const readDirectTreeEntries = async (tOid: string | null): Promise<RawTreeEntry[]> => {
              if (tOid === null) return [];
              const ls = await runRepoGit(["ls-tree", "-z", tOid]);
              const entries: RawTreeEntry[] = [];
              let pos = 0;
              while (pos < ls.stdout.length) {
                const nul = ls.stdout.indexOf(0, pos);
                if (nul === -1) break;
                const tab = ls.stdout.indexOf(0x09, pos);
                if (tab === -1 || tab >= nul) {
                  throw gitError("REPO_CORRUPT", `malformed ls-tree output for tree ${tOid}`);
                }
                const meta = ls.stdout.subarray(pos, tab).toString("ascii").split(" ");
                const mode = meta[0];
                const type = meta[1];
                const oid = meta[2];
                const name = ls.stdout.subarray(tab + 1, nul);
                if (!mode || !type || !oid) {
                  throw gitError("REPO_CORRUPT", `malformed ls-tree metadata for tree ${tOid}`);
                }
                entries.push({ mode, type, oid, name });
                pos = nul + 1;
              }
              return entries;
            };
            const writeTreeWithMktree = async (entries: RawTreeEntry[]): Promise<string> => {
              const chunks: Buffer[] = [];
              for (const e of entries) {
                chunks.push(
                  Buffer.from(`${e.mode} ${e.type} ${e.oid}\t`, "ascii"),
                  e.name,
                  Buffer.from([0]),
                );
              }
              const mk = await runRepoGit(["mktree", "-z"], {
                input: chunks.length > 0 ? Buffer.concat(chunks) : Buffer.alloc(0),
              });
              return mk.stdout.toString("ascii").trim();
            };

            if (prefix === "") {
              treeOid = change.tree !== null ? change.tree : await writeTreeWithMktree([]);
            } else {
              let baseRootTreeOid: string | null = null;
              if (expectedParent !== null) {
                const baseTreeInfo = await batchCheck.query(`${expectedParent}^{tree}`);
                if (baseTreeInfo === null || baseTreeInfo.type !== "tree") {
                  throw gitError(
                    "REPO_CORRUPT",
                    `cannot resolve parent tree for ${expectedParent}`,
                  );
                }
                baseRootTreeOid = baseTreeInfo.oid;
              }
              const segs = prefix.split("/");
              const levels: RawTreeEntry[][] = [];
              let curTreeOid: string | null = baseRootTreeOid;
              let noopDelete = false;
              for (let i = 0; i < segs.length; i += 1) {
                const entries = await readDirectTreeEntries(curTreeOid);
                levels.push(entries);
                if (i < segs.length - 1) {
                  const segBuf = Buffer.from(segs[i]!, "utf8");
                  const match = entries.find((e) => e.name.equals(segBuf));
                  if (!match) {
                    if (change.tree === null) {
                      noopDelete = true;
                      break;
                    }
                    curTreeOid = null;
                  } else if (match.type !== "tree") {
                    if (change.tree !== null) {
                      throw gitError(
                        "INVALID_PATH",
                        `scoped edit under ${prefix} conflicts with tracked file at ${segs.slice(0, i + 1).join("/")}`,
                      );
                    }
                    noopDelete = true;
                    break;
                  } else {
                    curTreeOid = match.oid;
                  }
                }
              }
              if (noopDelete) {
                treeOid = baseRootTreeOid ?? (await writeTreeWithMktree([]));
              } else {
                // Attach the exact `change.tree` OID directly at `prefix` and rebuild only O(depth)
                // ancestor trees via `git mktree -z` without ever expanding `change.tree` children.
                let childOid: string | null = change.tree;
                for (let i = segs.length - 1; i >= 0; i -= 1) {
                  const segBuf = Buffer.from(segs[i]!, "utf8");
                  const filtered = levels[i]!.filter((e) => !e.name.equals(segBuf));
                  if (childOid !== null) {
                    filtered.push({
                      mode: "040000",
                      type: "tree",
                      oid: childOid,
                      name: segBuf,
                    });
                  }
                  if (filtered.length === 0 && i > 0) {
                    childOid = null;
                  } else {
                    childOid = await writeTreeWithMktree(filtered);
                  }
                }
                treeOid = childOid ?? (await writeTreeWithMktree([]));
              }
            }
          } else {
            const loadParent =
              expectedParent !== null && !(change.kind === "replace" && prefix === "");
            if (loadParent) {
              const rt = await runRepoGit(["read-tree", expectedParent!], {
                env: indexEnv,
                allowNonZero: true,
              });
              if (rt.status !== 0) {
                throw gitError(
                  "REPO_CORRUPT",
                  `cannot read parent tree ${expectedParent}: ${rt.stderr}`,
                );
              }
            }

            const indexChunks: Buffer[] = [];
            const pushRawDelete = (rawPath: Buffer) => {
              indexChunks.push(Buffer.from(`0 ${ZERO_OID}\t`, "ascii"), rawPath, Buffer.from([0]));
            };
            const pushUtf8Line = (line: string) => {
              indexChunks.push(Buffer.from(line, "utf8"));
            };
            let cachedIndexEntries: Buffer[] | null = null;
            const getRawIndexEntries = async (): Promise<Buffer[]> => {
              if (cachedIndexEntries !== null) return cachedIndexEntries;
              const ls = await runRepoGit(["ls-files", "-z"], { env: indexEnv });
              const rawList: Buffer[] = [];
              let pos = 0;
              while (pos < ls.stdout.length) {
                const nul = ls.stdout.indexOf(0, pos);
                if (nul === -1) break;
                const raw = ls.stdout.subarray(pos, nul);
                pos = nul + 1;
                if (raw.length > 0) rawList.push(raw);
              }
              cachedIndexEntries = rawList;
              return rawList;
            };
            const listIndexedUnder = async (targetPrefix: string): Promise<Buffer[]> => {
              const targetBuf = Buffer.from(targetPrefix, "utf8");
              const slashBuf = Buffer.from(`${targetPrefix}/`, "utf8");
              const out: Buffer[] = [];
              // Keep raw path bytes without decoding UTF-8 so deleting/replacing a validly named
              // subtree with non-UTF-8 descendants succeeds identically to native gix (Minor #7).
              for (const raw of await getRawIndexEntries()) {
                const exact = raw.length === targetBuf.length && raw.equals(targetBuf);
                const under =
                  raw.length > slashBuf.length && raw.subarray(0, slashBuf.length).equals(slashBuf);
                if (exact || under) {
                  out.push(raw);
                }
              }
              return out;
            };
            const assertNoTrackedAncestorFile = async (includeSelf: boolean): Promise<void> => {
              if (!loadParent || prefix === "") return;
              const segs = prefix.split("/");
              const limit = includeSelf ? segs.length : segs.length - 1;
              if (limit <= 0) return;
              const ancestors: Array<{ name: string; buf: Buffer }> = [];
              let acc = "";
              for (let i = 0; i < limit; i += 1) {
                acc = acc === "" ? segs[i]! : `${acc}/${segs[i]!}`;
                ancestors.push({ name: acc, buf: Buffer.from(acc, "utf8") });
              }
              for (const raw of await getRawIndexEntries()) {
                for (const anc of ancestors) {
                  if (raw.length === anc.buf.length && raw.equals(anc.buf)) {
                    throw gitError(
                      "INVALID_PATH",
                      `scoped edit under ${prefix} conflicts with tracked file at ${anc.name}`,
                    );
                  }
                }
              }
            };

            if (change.kind === "replace") {
              if (loadParent && prefix !== "") {
                for (const raw of await listIndexedUnder(prefix)) {
                  pushRawDelete(raw);
                }
              }
              if (change.files !== null && change.files.length > 0) {
                await assertNoTrackedAncestorFile(false);
                const hashed = await hashCommitFiles(change.files);
                for (const f of hashed) {
                  pushUtf8Line(`${f.mode} ${f.oid}\t${joinPrefix(prefix, f.rel)}\0`);
                }
              }
            } else {
              for (const rel of change.remove) {
                if (!isSafeRelPath(rel))
                  throw gitError("INVALID_PATH", `unsafe remove path: ${rel}`);
                const full = joinPrefix(prefix, rel);
                const matching = loadParent ? await listIndexedUnder(full) : [];
                if (matching.length > 0) {
                  for (const raw of matching) pushRawDelete(raw);
                } else {
                  pushUtf8Line(`0 ${ZERO_OID}\t${full}\0`);
                }
              }
              if (change.upsert.length > 0) await assertNoTrackedAncestorFile(true);
              const hashed = await hashCommitFiles(change.upsert);
              for (const f of hashed) {
                pushUtf8Line(`${f.mode} ${f.oid}\t${joinPrefix(prefix, f.rel)}\0`);
              }
            }

            if (indexChunks.length > 0) {
              const ui = await runRepoGit(["update-index", "--replace", "-z", "--index-info"], {
                input: Buffer.concat(indexChunks),
                env: indexEnv,
              });
              // Never silently publish a commit if Git ignored any requested path (Major #18).
              if (/Ignoring path/i.test(ui.stderr)) {
                throw gitError("INVALID_PATH", `git update-index ignored path: ${ui.stderr}`);
              }
            }

            const wt = await runRepoGit(["write-tree"], { env: indexEnv });
            treeOid = wt.stdout.toString("ascii").trim();
          }

          // Write commit object via `hash-object -t commit -w --stdin` so valid identities like
          // `Example Inc.` are preserved verbatim identically to gix and fast-import (Major #20).
          const stamp = `${Math.trunc(whenSeconds)} ${zoneOf(whenOffset)}`;
          const headerLines = [
            `tree ${treeOid}`,
            ...(expectedParent !== null ? [`parent ${expectedParent}`] : []),
            `author ${author.name} <${author.email}> ${stamp}`,
            `committer ${committer.name} <${committer.email}> ${stamp}`,
            "",
          ];
          const commitPayload = Buffer.concat([
            Buffer.from(`${headerLines.join("\n")}\n`, "utf8"),
            Buffer.from(message, "utf8"),
          ]);
          const ct = await runRepoGit(["hash-object", "-t", "commit", "-w", "--stdin"], {
            input: commitPayload,
          });
          commitOid = ct.stdout.toString("ascii").trim();
          if (!OID_RE.test(commitOid)) {
            throw gitError("IO_ERROR", `hash-object returned invalid commit oid: ${commitOid}`);
          }
        } finally {
          await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
        }

        if (beforeMoveRef !== undefined) {
          const frozenSnapshot = Object.freeze({ commit: commitOid, tree: treeOid });
          const token = Symbol("beforeMoveRef");
          activeHooks.add(token);
          const nextHooks = new Set(hookScope.getStore());
          nextHooks.add(token);
          try {
            await hookScope.run(nextHooks, () => beforeMoveRef(frozenSnapshot));
          } finally {
            activeHooks.delete(token);
          }
        }

        // Perform BOTH creation CAS and non-null CAS atomically under Git's files-backend
        // lockfile protocol matching `agent-state-gix` byte-for-byte:
        // - Null-parent acquires `packed-refs.lock` BEFORE `<ref>.lock` (matching `git pack-refs --prune`
        //   lock order, R5 Major #11) and scans raw `packed-refs` BEFORE creating parent dirs so
        //   broken packed refs are never treated as absent (R5 Major #13) and failed creations leave
        //   no stray empty dirs (R5 Major #16).
        // - Non-null CAS inspects the raw loose ref UNDER `<ref>.lock` so a symref pointing to
        //   `expectedParent` is ALWAYS rejected with `CAS_CONFLICT` (never silently overwritten like
        //   `git update-ref --no-deref`, R5 Major #14) and packed refs behind empty dirs succeed.
        // Pin `gitdir` FIRST so packed-refs lock, packed-refs reads, loose-ref publication, and
        // cleanup all bind to the exact same repository directory inode (R10 Plugin Major #3).
        let casRootFh: fs.FileHandle | null = null;
        let casGitDir = gitdir;
        if (process.platform !== "win32") {
          try {
            const rootOpened = await openPinnedDirFd(gitdir);
            casRootFh = rootOpened.fh;
            casGitDir = rootOpened.procPath ?? gitdir;
          } catch (err) {
            throw gitError(
              "IO_ERROR",
              `cannot pin gitdir ${gitdir}: ${(err as Error).message}`,
              err,
            );
          }
        }
        const refSegs = refName.split("/");
        const refPath = path.join(casGitDir, ...refSegs);
        const refBytes = Buffer.from(refName, "utf8");
        let packedLockPath: string | null = null;
        let pinnedParents: PinnedRefParents | null = null;
        let createdDirs: string[] = [];
        let lockFh: fs.FileHandle | null = null;
        let activeRefPath = refPath;
        let lockPath = `${refPath}.lock`;
        let lockAcquired = false;
        let published = false;
        const leafSeg = refSegs[refSegs.length - 1]!;
        const refLockFlags =
          process.platform === "win32"
            ? "wx"
            : fsSync.constants.O_WRONLY |
              fsSync.constants.O_CREAT |
              fsSync.constants.O_EXCL |
              (fsSync.constants.O_NOFOLLOW ?? 0);
        try {
          if (expectedParent === null) {
            packedLockPath = await acquirePackedRefsLock(casGitDir);
            const packed = await readPackedRefsStrict(casGitDir, "REPO_CORRUPT");
            for (const entry of packed) {
              if (packedRefConflictsBytes(entry.nameBytes, refBytes)) {
                throw gitError(
                  "CAS_CONFLICT",
                  `ref ${refName} conflicts with existing packed ref ${entry.nameBytes.toString("utf8")}`,
                );
              }
            }
          }

          pinnedParents = await createAndPinRefParentDirs(casGitDir, refSegs, refName);
          createdDirs = pinnedParents.created;
          activeRefPath = path.join(pinnedParents.leafBase, leafSeg);
          lockPath = path.join(pinnedParents.leafBase, `${leafSeg}.lock`);
          await pinnedParents.assertPinned();
          try {
            lockFh = await fs.open(lockPath, refLockFlags, 0o666);
            lockAcquired = true;
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code === "EEXIST") {
              throw gitError("CAS_CONFLICT", `ref ${refName} is locked`);
            }
            throw gitError("IO_ERROR", `cannot lock ${refName}: ${(err as Error).message}`, err);
          }

          await pinnedParents.assertPinned();
          const loose = await readLooseRefUnderLock(activeRefPath);
          let removeEmptyDir = false;
          if (expectedParent === null) {
            if (loose.kind === "directory") {
              if (!(await dirHasOnlyEmptySubdirs(activeRefPath))) {
                throw gitError(
                  "CAS_CONFLICT",
                  `ref ${refName} conflicts with existing nested loose ref`,
                );
              }
              removeEmptyDir = true;
            } else if (loose.kind !== "absent") {
              throw gitError("CAS_CONFLICT", `ref ${refName} already exists (expected absent)`);
            }
          } else {
            if (loose.kind === "object") {
              if (loose.oid !== expectedParent) {
                throw gitError(
                  "CAS_CONFLICT",
                  `ref ${refName} is at ${loose.oid} but expected ${expectedParent}`,
                );
              }
            } else if (loose.kind === "symbolic") {
              throw gitError(
                "CAS_CONFLICT",
                `ref ${refName} is symbolic (expected direct ref ${expectedParent})`,
              );
            } else if (loose.kind === "invalid") {
              throw gitError(
                "CAS_CONFLICT",
                `loose ref ${refName} is invalid (expected ${expectedParent})`,
              );
            } else if (loose.kind === "directory") {
              if (!(await dirHasOnlyEmptySubdirs(activeRefPath))) {
                throw gitError(
                  "CAS_CONFLICT",
                  `ref ${refName} is a directory (expected ${expectedParent})`,
                );
              }
              const packed = await readPackedRefsStrict(casGitDir, "REPO_CORRUPT");
              const found = packed.find((entry) => entry.nameBytes.equals(refBytes));
              if (!found) {
                throw gitError(
                  "CAS_CONFLICT",
                  `ref ${refName} is a directory (expected ${expectedParent})`,
                );
              }
              if (found.oid !== expectedParent) {
                throw gitError(
                  "CAS_CONFLICT",
                  `packed ref ${refName} is at ${found.oid} but expected ${expectedParent}`,
                );
              }
              removeEmptyDir = true;
            } else {
              const packed = await readPackedRefsStrict(casGitDir, "REPO_CORRUPT");
              const found = packed.find((entry) => entry.nameBytes.equals(refBytes));
              if (!found) {
                throw gitError(
                  "CAS_CONFLICT",
                  `ref ${refName} is missing (expected ${expectedParent})`,
                );
              }
              if (found.oid !== expectedParent) {
                throw gitError(
                  "CAS_CONFLICT",
                  `packed ref ${refName} is at ${found.oid} but expected ${expectedParent}`,
                );
              }
            }
          }

          // Write and fsync the lockfile BEFORE removing pre-existing empty loose dirs so write/ENOSPC
          // failures never mutate the existing hierarchy, and restore removed dirs if rename fails (R6 #24 & #27).
          await lockFh.writeFile(`${commitOid}\n`, "ascii");
          await lockFh.sync();
          await lockFh.close();
          lockFh = null;
          await pinnedParents.assertPinned();
          if (removeEmptyDir) {
            await removeEmptyDirTreeNoFollow(activeRefPath);
          }
          await pinnedParents.assertPinned();
          await fs.rename(lockPath, activeRefPath);
          await fsyncDirBestEffort(pinnedParents.leafBase);
          published = true;
        } finally {
          if (lockFh !== null) {
            await lockFh.close().catch(() => undefined);
          }
          if (!published) {
            if (lockAcquired) {
              await fs.rm(lockPath, { force: true }).catch(() => undefined);
            }
          }
          if (pinnedParents !== null) {
            await pinnedParents.close();
          }
          if (!published) {
            for (const dir of createdDirs.reverse()) {
              await fs.rmdir(dir).catch(() => undefined);
            }
          }
          if (packedLockPath !== null) {
            await fs.rm(packedLockPath, { force: true }).catch(() => undefined);
          }
          if (casRootFh !== null) {
            await casRootFh.close().catch(() => undefined);
          }
        }
        return commitOid;
      });
    },

    close(): Promise<void> {
      const inheritedHooks = hookScope.getStore();
      if (inheritedHooks !== undefined) {
        for (const tok of inheritedHooks) {
          if (activeHooks.has(tok)) {
            return Promise.reject(
              gitError("IO_ERROR", "cannot close GitRepo from inside beforeMoveRef hook"),
            );
          }
        }
      }
      if (closePromise !== null) return closePromise;
      closing = true;
      closePromise = (async () => {
        if (inFlight > 0) {
          const drained = new Promise<void>((resolve) => drainWaiters.push(resolve));
          let graceTimer: ReturnType<typeof setTimeout> | null = null;
          const graceExpired = await Promise.race([
            drained.then(() => false),
            new Promise<boolean>((resolve) => {
              graceTimer = setTimeout(() => resolve(true), 2000);
              graceTimer.unref();
            }),
          ]);
          if (graceTimer !== null) clearTimeout(graceTimer);
          if (graceExpired && inFlight > 0) {
            // Cancel stalled subprocesses and close batch helpers so close() can never hang forever (R7 Major #12).
            closeAbort.abort();
            await Promise.allSettled([batchCheck.close(), batchCat.close()]);
            if (inFlight > 0) {
              await drained;
            }
          }
        }
        closed = true;
        closeAbort.abort();
        await Promise.allSettled([batchCheck.close(), batchCat.close()]);
      })();
      return closePromise;
    },
  };
}

async function assertSupportedFilesSha1Repo(git: GitProgram, gitdir: string): Promise<void> {
  // Reject `.git` redirection pointer files so open() never keeps a file path as gitdir (R8 Plugin Minor #1).
  let dirStat;
  try {
    dirStat = await fs.stat(gitdir);
  } catch (err) {
    throw gitError("IO_ERROR", `cannot open bare repository ${gitdir}`, err);
  }
  if (!dirStat.isDirectory()) {
    throw gitError("IO_ERROR", `cannot open bare repository ${gitdir}: not a directory`);
  }
  // Reject linked-worktree / split `commondir` layouts so manual ref CAS and Git always operate
  // on the exact same ref namespace (R9 Plugin Major #4).
  let hasCommonDir = false;
  try {
    await fs.lstat(path.join(gitdir, "commondir"));
    hasCommonDir = true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw gitError(
        "IO_ERROR",
        `cannot inspect commondir for ${gitdir}: ${(err as Error).message}`,
        err,
      );
    }
  }
  if (hasCommonDir) {
    throw gitError("IO_ERROR", `split gitdir (commondir) is not supported: ${gitdir}`);
  }
  // Let Git itself validate the repository layout (HEAD, objects/, refs/) instead of
  // hand-checking only `HEAD` (R7 Minor #18), while still accepting minimal bare repos created
  // without a `config` file (matching `gix::open_opts` and offline `packed.mjs`).
  const repoCheck = await runGit(git, gitdir, ["rev-parse", "--git-dir"], {
    allowNonZero: true,
  });
  if (repoCheck.status !== 0) {
    throw gitError(
      "IO_ERROR",
      `cannot open bare repository ${gitdir}: ${repoCheck.stderr || "not a git repository"}`,
    );
  }
  // Reject unsupported ref backends (e.g. reftable) and non-SHA-1 object formats upfront at open()
  // so manual files-backend CAS can never silently write invisible loose refs (R6 Major #23).
  // `git config --get` documents status 1 for absent key; any other nonzero status is a real error.
  const refFmt = await runGit(
    git,
    gitdir,
    ["config", "--local", "--get", "extensions.refStorage"],
    {
      allowNonZero: true,
    },
  );
  if (refFmt.status !== 0 && refFmt.status !== 1) {
    throw gitError(
      "IO_ERROR",
      `cannot read extensions.refStorage in ${gitdir}: ${refFmt.stderr || `exit ${refFmt.status}`}`,
    );
  }
  const refStorage = refFmt.status === 0 ? refFmt.stdout.toString("utf8").trim().toLowerCase() : "";
  if (refStorage !== "" && refStorage !== "files") {
    throw gitError("IO_ERROR", `unsupported repository ref storage backend: ${refStorage}`);
  }
  const hasReftableDir = await fs
    .lstat(path.join(gitdir, "reftable"))
    .then((st) => st.isDirectory())
    .catch(() => false);
  if (hasReftableDir) {
    throw gitError("IO_ERROR", `unsupported reftable repository at ${gitdir}`);
  }
  const objFmt = await runGit(
    git,
    gitdir,
    ["config", "--local", "--get", "extensions.objectFormat"],
    { allowNonZero: true },
  );
  if (objFmt.status !== 0 && objFmt.status !== 1) {
    throw gitError(
      "IO_ERROR",
      `cannot read extensions.objectFormat in ${gitdir}: ${objFmt.stderr || `exit ${objFmt.status}`}`,
    );
  }
  const objectFormat =
    objFmt.status === 0 ? objFmt.stdout.toString("utf8").trim().toLowerCase() : "";
  if (objectFormat !== "" && objectFormat !== "sha1") {
    throw gitError("IO_ERROR", `unsupported repository object format: ${objectFormat}`);
  }
}

export function gitclGitEngine(git: GitProgram, version: string): GitEngine {
  return {
    name: `git ${version} (cli plumbing)`,
    async open(gitdir: string): Promise<GitRepo> {
      await assertSupportedFilesSha1Repo(git, gitdir);
      return openPlumbingRepo(git, gitdir);
    },
  };
}

export async function openGitclGitEngine(host: GitEngineHost): Promise<GitEngine> {
  const say = (line: string) => host.log(`[agent-state-gitcl] ${line}`);
  const found = await probeGit();
  if (found === null) {
    throw new Error("no git on this host's PATH");
  }
  say(`git ${found.version} from the PATH (plumbing)`);
  return gitclGitEngine(found.git, found.version);
}

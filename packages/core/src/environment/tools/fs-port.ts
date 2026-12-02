/**
 * The file-system port of the file tools. read_file, edit_file and write_file do their
 * file-system work through this interface rather than through `node:fs` directly, so that
 * the same tool code runs against two implementations: the harness process itself
 * (`localFsPort`), and a helper process the Session's sandbox confines exactly as it
 * confines a command (see fs-worker.ts). Which one a call gets is the Environment's
 * decision, made from the Session's confiner at every call: an unconfined Session works
 * in-process, a confined one through the helper.
 *
 * The surface is the handful of primitives the three tools need, spelled so both sides
 * can carry them over a JSON line: plain stat facts instead of a `Stats` object, bytes
 * instead of file handles, a fetch that answers with the body already read. Errors keep
 * their `code` (ENOENT, EISDIR, EROFS…) on both sides, since the tools diagnose from it.
 */
import { constants as fsConstants } from "node:fs";
import {
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  readlink,
  realpath,
  stat,
  type FileHandle,
} from "node:fs/promises";
import { atomicWriteFile } from "../../internal/atomic-write.js";

export interface FsStat {
  isFile: boolean;
  isDirectory: boolean;
  size: number;
  /** The permission bits, for an overwrite that keeps them. */
  mode: number;
  dev?: number;
  ino?: number;
  nlink?: number;
}

export interface FsDirent {
  name: string;
  isFile: boolean;
  isDirectory: boolean;
}

/** What a URL read comes back with: the response's status and type, and its whole body. */
export interface FsFetchResult {
  ok: boolean;
  status: number;
  contentType: string | null;
  bytes: Buffer;
}

export interface FsFileIdentity {
  dev: number;
  ino: number;
}

export interface FsReadOptions {
  /** Refuse a symbolic link standing at `target` itself with `ELOOP` (links were already expanded). */
  noFollow?: boolean;
  /**
   * Canonical realpath verified before opening. When set, the opened descriptor's `(dev, ino)`
   * and post-open `realpath(target)` must still match, closing a parent-directory swap race.
   */
  expectedRealPath?: string;
  /**
   * `(dev, ino)` identity of `target` captured during authorization; if the entry is replaced
   * before `open` / `stat` (e.g. swapped for a hard link to a protected store), fail closed.
   */
  expectedIdentity?: FsFileIdentity;
  /**
   * File identities `(dev, ino)` of known protected stores; if the opened descriptor matches
   * any of them (e.g. a hard link planted after resolution), the read fails closed.
   */
  forbiddenIdentities?: readonly FsFileIdentity[];
  signal?: AbortSignal;
}

export interface FsWriteAtomicOptions {
  mode?: number;
  followSymlinks?: boolean;
  expectedParentRealPath?: string;
  verifiedAncestorRealPath?: string;
  verifiedAncestorIdentity?: FsFileIdentity;
  missingParentSegments?: readonly string[];
  onStageReady?: () => Promise<void> | void;
  signal?: AbortSignal;
}

export interface FsPort {
  stat(target: string, opts?: FsReadOptions): Promise<FsStat>;
  /** The whole file; the caller has checked the size. */
  readFile(target: string, opts?: FsReadOptions): Promise<Buffer>;
  /** Up to `length` bytes from `position`; fewer at the end of the file, none past it. */
  readRange(
    target: string,
    position: number,
    length: number,
    opts?: FsReadOptions,
  ): Promise<Buffer>;
  readdir(target: string, signal?: AbortSignal): Promise<FsDirent[]>;
  realpath(target: string, signal?: AbortSignal): Promise<string>;
  readlink(target: string, signal?: AbortSignal): Promise<string>;
  /**
   * Optional single-call scan for a secret store / stage in `workspaceRoot` matching `(dev, ino)`.
   * Returning `undefined` delegates to the caller's `readdir` walk.
   */
  findHardlinkedSecretStore?(
    workspaceRoot: string,
    dev: number,
    ino: number,
    signal?: AbortSignal,
  ): Promise<string | null | undefined>;
  /** Creates the directory and its missing parents. */
  mkdir(target: string, signal?: AbortSignal): Promise<void>;
  /** Writes atomically (temp file + rename); `followSymlinks` lands the content where a link points (see atomic-write.ts). */
  writeFileAtomic(target: string, content: Buffer, opts: FsWriteAtomicOptions): Promise<void>;
  /** Downloads `url` whole; `maxBytes` caps the body, a declared or actual size beyond it rejects with code `ETOOBIG`. */
  fetch(url: string, opts: { maxBytes: number; signal?: AbortSignal }): Promise<FsFetchResult>;
}

/** The port a file tool works through: the primitives, and whether they run in the sandboxed helper — which decides how a refused effect is worded. */
export interface ToolFs extends FsPort {
  readonly sandboxed: boolean;
}

const HAS_O_NOFOLLOW = "O_NOFOLLOW" in fsConstants && fsConstants.O_NOFOLLOW !== 0;

function abortError(): Error {
  return Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
}

async function withSignal<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal === undefined) return work();
  if (signal.aborted) throw abortError();
  let onAbort: () => void = () => undefined;
  try {
    const out = await Promise.race([
      work(),
      new Promise<never>((_resolve, reject) => {
        onAbort = () => reject(abortError());
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
    if (signal.aborted) throw abortError();
    return out;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

function eloopAt(target: string): Error & { code: string } {
  return Object.assign(new Error(`Too many levels of symbolic links: "${target}"`), {
    code: "ELOOP",
  });
}

function matchesForbiddenIdentity(
  dev: number,
  ino: number,
  forbidden?: readonly FsFileIdentity[],
): boolean {
  if (!forbidden || forbidden.length === 0) return false;
  if (dev === 0 && ino === 0) return false;
  return forbidden.some((id) => id.dev === dev && id.ino === ino);
}

function mismatchesExpectedIdentity(
  dev: number | undefined,
  ino: number | undefined,
  expected?: FsFileIdentity,
): boolean {
  if (!expected) return false;
  if (expected.dev === 0 && expected.ino === 0) return true;
  if (typeof dev !== "number" || typeof ino !== "number") return true;
  if (dev === 0 && ino === 0) return true;
  return dev !== expected.dev || ino !== expected.ino;
}

async function openForRead(target: string, opts?: FsReadOptions): Promise<FileHandle> {
  const noFollow = opts?.noFollow === true;
  const expectedRealPath = opts?.expectedRealPath;
  const expectedIdentity = opts?.expectedIdentity;
  const forbidden = opts?.forbiddenIdentities;
  const hasForbidden = forbidden !== undefined && forbidden.length > 0;
  if (
    !noFollow &&
    expectedRealPath === undefined &&
    expectedIdentity === undefined &&
    !hasForbidden
  ) {
    return open(target, "r");
  }

  const before = !HAS_O_NOFOLLOW && noFollow ? await lstat(target) : null;
  if (before?.isSymbolicLink()) throw eloopAt(target);

  const fd =
    HAS_O_NOFOLLOW && noFollow
      ? await open(target, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW)
      : await open(target, "r");
  try {
    const needStat =
      before !== null ||
      expectedRealPath !== undefined ||
      expectedIdentity !== undefined ||
      hasForbidden;
    const fdStat = needStat ? await fd.stat() : null;
    if (before !== null && fdStat !== null) {
      if (before.dev !== fdStat.dev || before.ino !== fdStat.ino) throw eloopAt(target);
    }
    if (fdStat !== null && mismatchesExpectedIdentity(fdStat.dev, fdStat.ino, expectedIdentity)) {
      throw eloopAt(target);
    }
    if (fdStat !== null && matchesForbiddenIdentity(fdStat.dev, fdStat.ino, forbidden)) {
      throw eloopAt(target);
    }
    if (expectedRealPath !== undefined && fdStat !== null) {
      const postReal = await realpath(target);
      const postStat = await lstat(postReal);
      if (
        postReal !== expectedRealPath ||
        postStat.isSymbolicLink() ||
        postStat.dev !== fdStat.dev ||
        postStat.ino !== fdStat.ino
      ) {
        throw eloopAt(target);
      }
    }
    return fd;
  } catch (err) {
    await fd.close().catch(() => undefined);
    throw err;
  }
}

/** The port over this process's own file system: what an unconfined Session works through. */
export const localFsPort: ToolFs = {
  sandboxed: false,
  async stat(target, opts) {
    return withSignal(async () => {
      const st = opts?.noFollow ? await lstat(target) : await stat(target);
      if (opts?.noFollow && st.isSymbolicLink()) throw eloopAt(target);
      if (mismatchesExpectedIdentity(st.dev, st.ino, opts?.expectedIdentity)) {
        throw eloopAt(target);
      }
      if (matchesForbiddenIdentity(st.dev, st.ino, opts?.forbiddenIdentities)) {
        throw eloopAt(target);
      }
      if (opts?.expectedRealPath !== undefined) {
        const postReal = await realpath(target);
        if (postReal !== opts.expectedRealPath) throw eloopAt(target);
      }
      return {
        isFile: st.isFile(),
        isDirectory: st.isDirectory(),
        size: st.size,
        mode: st.mode,
        dev: st.dev,
        ino: st.ino,
        nlink: st.nlink,
      };
    }, opts?.signal);
  },
  async readFile(target, opts) {
    return withSignal(async () => {
      const hasForbidden = (opts?.forbiddenIdentities?.length ?? 0) > 0;
      if (
        !opts?.noFollow &&
        opts?.expectedRealPath === undefined &&
        opts?.expectedIdentity === undefined &&
        !hasForbidden
      ) {
        return readFile(target, opts?.signal ? { signal: opts.signal } : {});
      }
      const fd = await openForRead(target, opts);
      try {
        return await fd.readFile(opts?.signal ? { signal: opts.signal } : {});
      } finally {
        await fd.close();
      }
    }, opts?.signal);
  },
  async readRange(target, position, length, opts) {
    return withSignal(async () => {
      const fd = await openForRead(target, opts);
      try {
        const buf = Buffer.alloc(length);
        const { bytesRead } = await fd.read(buf, 0, length, position);
        return buf.subarray(0, bytesRead);
      } finally {
        await fd.close();
      }
    }, opts?.signal);
  },
  async readdir(target, signal) {
    return withSignal(async () => {
      const entries = await readdir(target, { withFileTypes: true });
      return entries.map((e) => ({
        name: e.name,
        isFile: e.isFile(),
        isDirectory: e.isDirectory(),
      }));
    }, signal);
  },
  realpath: (target, signal) => withSignal(() => realpath(target), signal),
  readlink: (target, signal) => withSignal(() => readlink(target), signal),
  mkdir: (target, signal) =>
    withSignal(async () => {
      await mkdir(target, { recursive: true });
    }, signal),
  writeFileAtomic: (target, content, opts) => atomicWriteFile(target, content, opts),
  async fetch(url, opts) {
    const res = await fetch(url, opts.signal ? { signal: opts.signal } : {});
    const declared = Number(res.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > opts.maxBytes) throw tooBig(declared);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > opts.maxBytes) throw tooBig(bytes.length);
    return { ok: res.ok, status: res.status, contentType: res.headers.get("content-type"), bytes };
  },
};

/**
 * A port that decides which port it is on first use: the Environment hands every tool call
 * one of these, and only a tool that touches a file — the first `sandboxed` read or
 * primitive — makes it ask the Session's confiner, so a command or an MCP call never
 * consults the confiner on the file tools' behalf. What `resolve` throws (a policy no
 * backend can enforce) surfaces from that first use, as the tool's failure.
 */
export function lazyToolFs(resolve: () => ToolFs): ToolFs {
  let resolved: ToolFs | null = null;
  const get = (): ToolFs => (resolved ??= resolve());
  return {
    get sandboxed() {
      return get().sandboxed;
    },
    stat: (target, opts) => get().stat(target, opts),
    readFile: (target, opts) => get().readFile(target, opts),
    readRange: (target, position, length, opts) => get().readRange(target, position, length, opts),
    readdir: (target, signal) => get().readdir(target, signal),
    realpath: (target, signal) => get().realpath(target, signal),
    readlink: (target, signal) => get().readlink(target, signal),
    findHardlinkedSecretStore: (workspaceRoot, dev, ino, signal) => {
      const p = get();
      if (p.findHardlinkedSecretStore) {
        return p.findHardlinkedSecretStore(workspaceRoot, dev, ino, signal);
      }
      return Promise.resolve(undefined);
    },
    mkdir: (target, signal) => get().mkdir(target, signal),
    writeFileAtomic: (target, content, opts) => get().writeFileAtomic(target, content, opts),
    fetch: (url, opts) => get().fetch(url, opts),
  };
}

/** The error a fetch past `maxBytes` rejects with: `size` is what was declared or read. */
export function tooBig(size: number): Error & { code: string; size: number } {
  return Object.assign(new Error(`response body of ${size} bytes exceeds the limit`), {
    code: "ETOOBIG",
    size,
  });
}

/** The `code` of a file-system error, or undefined. */
export function errorCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

/**
 * An error as a tool reports it. Under a confining sandbox the kernel answers a refused
 * effect with a permission error the model would otherwise read as the file's own — so
 * when the port is the sandboxed one, those codes name the sandbox.
 */
export function describeFsError(err: unknown, sandboxed: boolean): string {
  const message = err instanceof Error ? err.message : String(err);
  const code = errorCode(err);
  if (sandboxed && (code === "EROFS" || code === "EACCES" || code === "EPERM")) {
    return `${message} — refused by this session's sandbox, which does not allow that here.`;
  }
  return message;
}

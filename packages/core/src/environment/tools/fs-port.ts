/**
 * The file-system port of the file and workspace inspection tools. `read_file`, `list_files`,
 * `search_files`, `edit_file`, and `write_file` do their file-system work through this interface
 * rather than through `node:fs` directly, so that the same tool code runs against two
 * implementations: the harness process itself (`localFsPort`), and a helper process the Session's
 * sandbox confines exactly as it confines a command (see fs-worker.ts). Which one a call gets is
 * the Environment's decision, made from the Session's confiner at every call: an unconfined
 * Session works in-process, a confined one through the helper.
 *
 * The surface carries both low-level file primitives and bounded workspace walks (`listFiles`,
 * `searchFiles`) so confined directory traversal and content search execute inside the confined
 * helper process without O(files) cross-process RPC round-trips.
 */
import { constants as fsConstants } from "node:fs";
import path from "node:path";
import * as fsPromises from "node:fs/promises";
import vm from "node:vm";
import { atomicWriteFile } from "../../internal/atomic-write.js";
import { createGlobKit } from "./glob.js";
import { createGitignoreKit } from "./gitignore.js";
import {
  createInspectionOps,
  type ListFilesRequest,
  type ListFilesResponse,
  type SearchFilesRequest,
  type SearchFilesResponse,
} from "./inspection-ops.js";
import { createRegexKit } from "./safe-regex.js";
import { createSecretStoreKit } from "./secret-store.js";

const { lstat, mkdir, open, opendir, readdir, readlink, realpath, stat } = fsPromises;

export interface FsStat {
  isFile: boolean;
  isDirectory: boolean;
  size: number;
  /** The permission bits, for an overwrite that keeps them. */
  mode: number;
}

export interface FsDirent {
  name: string;
  isFile: boolean;
  isDirectory: boolean;
  /** Present and `true` when the directory entry itself is a symbolic link. */
  isSymbolicLink?: true;
}

/** What a URL read comes back with: the response's status and type, and its whole body. */
export interface FsFetchResult {
  ok: boolean;
  status: number;
  contentType: string | null;
  bytes: Buffer;
}

export interface FsPort {
  stat(target: string): Promise<FsStat>;
  /** The whole file; the caller has checked the size. */
  readFile(target: string): Promise<Buffer>;
  /** Up to `length` bytes from `position`; fewer at the end of the file, none past it. */
  readRange(target: string, position: number, length: number): Promise<Buffer>;
  readdir(target: string, maxEntries?: number): Promise<FsDirent[]>;
  realpath(target: string): Promise<string>;
  readlink(target: string): Promise<string>;
  /** Creates the directory and its missing parents. */
  mkdir(target: string): Promise<void>;
  /** Writes atomically (temp file + rename); `followSymlinks` lands the content where a link points (see atomic-write.ts). */
  writeFileAtomic(
    target: string,
    content: Buffer,
    opts: { mode?: number; followSymlinks?: boolean },
  ): Promise<void>;
  /** Downloads `url` whole; `maxBytes` caps the body, a declared or actual size beyond it rejects with code `ETOOBIG`. */
  fetch(url: string, opts: { maxBytes: number; signal?: AbortSignal }): Promise<FsFetchResult>;
  /** Bounded directory listing / path globbing inside the executing filesystem namespace. */
  listFiles(req: ListFilesRequest, signal?: AbortSignal): Promise<ListFilesResponse>;
  /** Bounded regular-file content search inside the executing filesystem namespace. */
  searchFiles(req: SearchFilesRequest, signal?: AbortSignal): Promise<SearchFilesResponse>;
}

/** The port a file tool works through: the primitives, and whether they run in the sandboxed helper — which decides how a refused effect is worded. */
export interface ToolFs extends FsPort {
  readonly sandboxed: boolean;
}

const localSecretKit = createSecretStoreKit(path);
const localSecretAdapter = { realpath, readlink };
const SAFE_READ_FLAGS =
  process.platform === "win32"
    ? "r"
    : fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);

async function openVerifiedLocalRead(target: string) {
  const preSecret = await localSecretKit.secretStoreHit(localSecretAdapter, target);
  if (preSecret !== null) {
    throw Object.assign(new Error(`Refusing to read ${preSecret}: secret store`), {
      code: "EACCES",
      secretName: preSecret,
    });
  }
  const real = await realpath(target);
  const realSecret = await localSecretKit.secretStoreHit(localSecretAdapter, real);
  if (realSecret !== null) {
    throw Object.assign(new Error(`Refusing to read ${realSecret}: secret store`), {
      code: "EACCES",
      secretName: realSecret,
    });
  }
  const preStat = await lstat(real, { bigint: true });
  if (preStat.isDirectory()) {
    throw Object.assign(new Error("EISDIR: illegal operation on a directory, read"), {
      code: "EISDIR",
    });
  }
  const fh = await open(real, SAFE_READ_FLAGS);
  try {
    const openedStat = await fh.stat({ bigint: true });
    if (openedStat.isDirectory()) {
      throw Object.assign(new Error("EISDIR: illegal operation on a directory, read"), {
        code: "EISDIR",
      });
    }
    if (preStat.ino !== 0n && (openedStat.dev !== preStat.dev || openedStat.ino !== preStat.ino)) {
      throw Object.assign(new Error("target changed concurrently while opening"), {
        code: "EAGAIN",
      });
    }
    const postReal = await realpath(real);
    const postSecret = await localSecretKit.secretStoreHit(localSecretAdapter, postReal);
    if (postSecret !== null) {
      throw Object.assign(new Error(`Refusing to read ${postSecret}: secret store`), {
        code: "EACCES",
        secretName: postSecret,
      });
    }
    const postStat = await lstat(postReal, { bigint: true });
    if (
      postReal !== real ||
      (postStat.ino !== 0n && (postStat.dev !== openedStat.dev || postStat.ino !== openedStat.ino))
    ) {
      throw Object.assign(new Error("target changed concurrently while opening"), {
        code: "EAGAIN",
      });
    }
    if (process.platform === "linux") {
      try {
        const procReal = await realpath(`/proc/self/fd/${fh.fd}`);
        const procSecret = await localSecretKit.secretStoreHit(localSecretAdapter, procReal);
        if (procSecret !== null) {
          throw Object.assign(new Error(`Refusing to read ${procSecret}: secret store`), {
            code: "EACCES",
            secretName: procSecret,
          });
        }
      } catch (err) {
        if ((err as { secretName?: unknown } | null)?.secretName !== undefined) throw err;
      }
    }
    return { fh, size: Number(openedStat.size) };
  } catch (err) {
    await fh.close().catch(() => undefined);
    throw err;
  }
}

const localGlobKit = createGlobKit();
const localInspectionOps = createInspectionOps({
  fs: fsPromises,
  fsConstants,
  path,
  processPlatform: process.platform,
  toLocal: (p) => p,
  fromLocal: (p) => p,
  globKit: localGlobKit,
  gitignoreKit: createGitignoreKit(localGlobKit),
  regexKit: createRegexKit(vm),
  secretStoreKit: localSecretKit,
});

/** The port over this process's own file system: what an unconfined Session works through. */
export const localFsPort: ToolFs = {
  sandboxed: false,
  async stat(target) {
    const st = await stat(target);
    return { isFile: st.isFile(), isDirectory: st.isDirectory(), size: st.size, mode: st.mode };
  },
  async readFile(target) {
    const { fh } = await openVerifiedLocalRead(target);
    try {
      return await fh.readFile();
    } finally {
      await fh.close();
    }
  },
  async readRange(target, position, length) {
    const { fh } = await openVerifiedLocalRead(target);
    try {
      const buf = Buffer.alloc(length);
      const { bytesRead } = await fh.read(buf, 0, length, position);
      return buf.subarray(0, bytesRead);
    } finally {
      await fh.close();
    }
  },
  async readdir(target, maxEntries) {
    const real = await realpath(target);
    let dirFh: Awaited<ReturnType<typeof open>> | null = null;
    try {
      let openPath = real;
      if (process.platform === "linux") {
        dirFh = await open(
          real,
          fsConstants.O_RDONLY |
            (fsConstants.O_DIRECTORY ?? 0) |
            (fsConstants.O_NOFOLLOW ?? 0) |
            (fsConstants.O_NONBLOCK ?? 0),
        );
        const fdPath = `/proc/self/fd/${dirFh.fd}`;
        try {
          await realpath(fdPath);
          openPath = fdPath;
        } catch {
          openPath = real;
        }
      }
      if (maxEntries !== undefined) {
        const out: FsDirent[] = [];
        const dir = await opendir(openPath);
        for await (const e of dir) {
          out.push({
            name: e.name,
            isFile: e.isFile(),
            isDirectory: e.isDirectory(),
            ...(e.isSymbolicLink() ? { isSymbolicLink: true as const } : {}),
          });
          if (out.length >= maxEntries) break;
        }
        return out;
      }
      const entries = await readdir(openPath, { withFileTypes: true });
      return entries.map((e) => ({
        name: e.name,
        isFile: e.isFile(),
        isDirectory: e.isDirectory(),
        ...(e.isSymbolicLink() ? { isSymbolicLink: true as const } : {}),
      }));
    } finally {
      if (dirFh !== null) await dirFh.close().catch(() => undefined);
    }
  },
  realpath: (target) => realpath(target),
  readlink: (target) => readlink(target),
  async mkdir(target) {
    await mkdir(target, { recursive: true });
  },
  writeFileAtomic: (target, content, opts) => atomicWriteFile(target, content, opts),
  async fetch(url, opts) {
    const res = await fetch(url, opts.signal ? { signal: opts.signal } : {});
    const declared = Number(res.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > opts.maxBytes) throw tooBig(declared);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > opts.maxBytes) throw tooBig(bytes.length);
    return { ok: res.ok, status: res.status, contentType: res.headers.get("content-type"), bytes };
  },
  listFiles: (req, signal) => localInspectionOps.listFiles(req, signal),
  searchFiles: (req, signal) => localInspectionOps.searchFiles(req, signal),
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
    stat: (target) => get().stat(target),
    readFile: (target) => get().readFile(target),
    readRange: (target, position, length) => get().readRange(target, position, length),
    readdir: (target, maxEntries) => get().readdir(target, maxEntries),
    realpath: (target) => get().realpath(target),
    readlink: (target) => get().readlink(target),
    mkdir: (target) => get().mkdir(target),
    writeFileAtomic: (target, content, opts) => get().writeFileAtomic(target, content, opts),
    fetch: (url, opts) => get().fetch(url, opts),
    listFiles: (req, signal) => get().listFiles(req, signal),
    searchFiles: (req, signal) => get().searchFiles(req, signal),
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

/** The path the write aimed at `target` lands on: the end of its symlink chain, through the port. */
export async function resolveWriteTargetThrough(fs: FsPort, target: string): Promise<string> {
  let current = target;
  for (let hop = 0; hop < MAX_SYMLINK_HOPS; hop += 1) {
    let link: string;
    try {
      link = await fs.readlink(current);
    } catch {
      return current;
    }
    current = path.resolve(path.dirname(current), link);
  }
  return current;
}

/** Symlink hops followed before a chain is called a loop (mirrors atomic-write.ts). */
const MAX_SYMLINK_HOPS = 40;

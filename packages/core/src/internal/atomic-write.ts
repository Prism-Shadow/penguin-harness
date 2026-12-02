/**
 * Atomic file replacement: the shared writer for every file the Harness keeps on disk.
 *
 * A plain `writeFile` truncates the target before it writes, so a crash or a full disk part-way
 * through leaves the file half-written. For a state file that is worse than losing the write —
 * a truncated `system_config.yaml` can still parse as YAML (the cut lands inside the
 * `system_prompt` block scalar) and the Agent then boots with everything after it silently
 * missing. Writing to a temporary file in the same directory and renaming it over the target
 * makes the replacement a single atomic step: a reader sees the old bytes or the new ones.
 */
import { randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import path from "node:path";
import {
  chmod,
  lstat,
  mkdir,
  open,
  readdir,
  readlink,
  realpath,
  rename,
  rmdir,
  unlink,
  type FileHandle,
} from "node:fs/promises";

/**
 * Cap on symlink hops when resolving a write target, matching the kernel's own `ELOOP`
 * budget (Linux allows 40): a link cycle has to end as an error rather than a hang.
 */
const MAX_SYMLINK_HOPS = 40;

/** Chunk size for interruptible staging writes (`atomicWriteFile`). */
const WRITE_CHUNK_BYTES = 256 * 1024;

const HAS_O_DIRECTORY = "O_DIRECTORY" in fsConstants && fsConstants.O_DIRECTORY !== 0;
const HAS_O_NOFOLLOW = "O_NOFOLLOW" in fsConstants && fsConstants.O_NOFOLLOW !== 0;
const LINUX_O_PATH =
  process.platform === "linux" && (process.arch === "x64" || process.arch === "arm64")
    ? 0o10000000
    : 0;
const DIR_OPEN_FLAGS =
  fsConstants.O_RDONLY |
  (HAS_O_DIRECTORY ? fsConstants.O_DIRECTORY : 0) |
  (HAS_O_NOFOLLOW ? fsConstants.O_NOFOLLOW : 0);
const DIR_PATH_FLAGS =
  LINUX_O_PATH !== 0
    ? LINUX_O_PATH |
      (HAS_O_DIRECTORY ? fsConstants.O_DIRECTORY : 0) |
      (HAS_O_NOFOLLOW ? fsConstants.O_NOFOLLOW : 0)
    : 0;

export interface AtomicWriteOptions {
  /**
   * Permission bits for the result. Rename replaces the inode, so an existing file's bits are
   * not inherited — pass them (or the intended mode for a secret) to keep them. Applied on the
   * open staging descriptor (`fchmod`), which the umask does not mask, so `0o600` really is `0o600`.
   */
  mode?: number;
  signal?: AbortSignal;
  /**
   * Write through a symlink standing at `target` — what a plain `writeFile` does, and what a
   * user who linked their config into a dotfiles repository expects (see
   * `resolveWriteTarget`). Left off, the rename replaces the link with a regular file: the
   * right behavior where the directory is model-writable and a link planted there would
   * carry the write outside it.
   */
  followSymlinks?: boolean;
  /**
   * Canonical realpath of `path.dirname(target)` verified by the caller. When set, the
   * parent directory is pinned and re-verified right before promotion so a concurrent
   * parent-directory symlink swap cannot redirect the rename.
   */
  expectedParentRealPath?: string;
  /**
   * Verified existing ancestor realpath (and optional `(dev, ino)` identity) plus missing
   * relative directory segments below it.
   */
  verifiedAncestorRealPath?: string;
  verifiedAncestorIdentity?: { dev: number; ino: number };
  missingParentSegments?: readonly string[];
  /**
   * Optional explicit suffix for `.${basename}.tmp-${stagingSuffix}` (defaults to
   * `${process.pid}-${randomHex}`). Exclusive (`wx`) creation refuses any pre-existing entry.
   */
  stagingSuffix?: string;
  /** Optional hook invoked once the exclusive staging file is flushed and closed, before rename. */
  onStageReady?: () => Promise<void> | void;
}

function abortError(): Error {
  return Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
}

function eloopError(target: string): Error & { code: string } {
  return Object.assign(new Error(`Too many levels of symbolic links: "${target}"`), {
    code: "ELOOP",
  });
}

function enotdirError(target: string): Error & { code: string } {
  return Object.assign(new Error(`ENOTDIR: not a directory, '${target}'`), { code: "ENOTDIR" });
}

async function assertStageOwned(
  stagePath: string,
  stageDev: number,
  stageIno: number,
  hasIdentity: boolean,
  rawTarget: string,
): Promise<void> {
  if (!hasIdentity || (stageDev === 0 && stageIno === 0)) throw eloopError(rawTarget);
  const lst = await lstat(stagePath);
  if (lst.isSymbolicLink() || !lst.isFile()) throw eloopError(rawTarget);
  if (lst.dev !== stageDev || lst.ino !== stageIno) {
    throw eloopError(rawTarget);
  }
}

async function unlinkIfOwned(
  stagePath: string,
  stageDev: number,
  stageIno: number,
  hasIdentity: boolean,
  beforeUnlink?: () => Promise<void>,
): Promise<boolean> {
  if (!hasIdentity || (stageDev === 0 && stageIno === 0)) return false;
  try {
    const lst = await lstat(stagePath);
    if (lst.isSymbolicLink() || !lst.isFile()) return false;
    if (lst.dev !== stageDev || lst.ino !== stageIno) {
      return false;
    }
    if (beforeUnlink !== undefined) await beforeUnlink();
    await unlink(stagePath);
    return true;
  } catch {
    return false;
  }
}

async function rmdirIfOwned(
  dirPath: string,
  dirDev: number,
  dirIno: number,
  hasIdentity: boolean,
): Promise<boolean> {
  if (!hasIdentity || (dirDev === 0 && dirIno === 0)) return false;
  try {
    const lst = await lstat(dirPath);
    if (lst.isSymbolicLink() || !lst.isDirectory()) return false;
    if (lst.dev !== dirDev || lst.ino !== dirIno) return false;
    await rmdir(dirPath);
    return true;
  } catch {
    return false;
  }
}

interface BoundDirectory {
  readonly realPath: string;
  readonly dev: number;
  readonly ino: number;
  readonly anchorPrefix: string | null;
  childPath(name: string): string;
  openChildDirectory(seg: string): Promise<BoundDirectory>;
  verify(destParentPath?: string): Promise<void>;
  locateOwnedSubdir(
    tmpDirName: string,
    stageDirDev: number,
    stageDirIno: number,
  ): Promise<string | null>;
  close(): Promise<void>;
}

async function openDirectoryHandle(targetDir: string): Promise<FileHandle | null> {
  if (!HAS_O_DIRECTORY) return null;
  if (DIR_PATH_FLAGS !== 0) {
    try {
      return await open(targetDir, DIR_PATH_FLAGS);
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      if (code === "ELOOP" || code === "ENOTDIR" || code === "ENOENT") throw err;
    }
  }
  try {
    return await open(targetDir, DIR_OPEN_FLAGS);
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code;
    // A write+search-only (`0o300`) directory denies `O_RDONLY` while still permitting known
    // entry creation/rename inside it.
    if (code === "EACCES" || code === "EPERM") return null;
    throw err;
  }
}

async function resolveKernelAnchorPrefix(
  dirFh: FileHandle | null,
  dev: number,
  ino: number,
): Promise<string | null> {
  if (process.platform === "linux" && dirFh !== null) {
    const procPath = `/proc/self/fd/${dirFh.fd}`;
    try {
      const st = await lstat(`${procPath}/.`);
      if (st.isDirectory() && st.dev === dev && st.ino === ino) return procPath;
    } catch {
      return null;
    }
  }
  if (process.platform === "darwin" && (dev !== 0 || ino !== 0)) {
    const volPath = `/.vol/${dev}/${ino}`;
    try {
      const vst = await lstat(volPath);
      if (vst.isDirectory() && vst.dev === dev && vst.ino === ino) return volPath;
    } catch {
      return null;
    }
  }
  return null;
}

async function buildBoundFromHandle(
  rawTarget: string,
  expectedRealDir: string,
  dirFh: FileHandle | null,
  dev: number,
  ino: number,
): Promise<BoundDirectory> {
  const anchorPrefix = await resolveKernelAnchorPrefix(dirFh, dev, ino);

  const verify = async (destParentPath?: string): Promise<void> => {
    const lst = await lstat(expectedRealDir);
    if (lst.isSymbolicLink() || !lst.isDirectory()) throw eloopError(rawTarget);
    if ((dev !== 0 || ino !== 0) && (lst.dev !== dev || lst.ino !== ino)) {
      throw eloopError(rawTarget);
    }
    const currentReal = await realpath(expectedRealDir);
    if (currentReal !== expectedRealDir) throw eloopError(rawTarget);
    if (destParentPath !== undefined && destParentPath !== expectedRealDir) {
      const destParentReal = await realpath(destParentPath);
      if (destParentReal !== expectedRealDir) throw eloopError(rawTarget);
    }
  };

  const childPath = (name: string): string =>
    anchorPrefix !== null ? `${anchorPrefix}/${name}` : path.join(expectedRealDir, name);

  const openChildDirectory = async (seg: string): Promise<BoundDirectory> => {
    const candidate = path.join(expectedRealDir, seg);
    if (anchorPrefix !== null) {
      const anchorChild = `${anchorPrefix}/${seg}`;
      const anchorLst = await lstat(anchorChild);
      if (anchorLst.isSymbolicLink() || !anchorLst.isDirectory()) throw eloopError(rawTarget);
      const childFh = await openDirectoryHandle(anchorChild);
      try {
        if (childFh !== null) {
          const childSt = await childFh.stat();
          if (
            !childSt.isDirectory() ||
            childSt.dev !== anchorLst.dev ||
            childSt.ino !== anchorLst.ino
          ) {
            throw eloopError(rawTarget);
          }
        }
        await verify();
        const pathLst = await lstat(candidate);
        if (
          pathLst.isSymbolicLink() ||
          !pathLst.isDirectory() ||
          pathLst.dev !== anchorLst.dev ||
          pathLst.ino !== anchorLst.ino
        ) {
          throw eloopError(rawTarget);
        }
        const nextReal = await realpath(candidate);
        if (path.dirname(nextReal) !== expectedRealDir) throw eloopError(rawTarget);
        const realLst = await lstat(nextReal);
        if (realLst.dev !== anchorLst.dev || realLst.ino !== anchorLst.ino) {
          throw eloopError(rawTarget);
        }
        return await buildBoundFromHandle(
          rawTarget,
          nextReal,
          childFh,
          anchorLst.dev,
          anchorLst.ino,
        );
      } catch (err) {
        if (childFh !== null) await childFh.close().catch(() => undefined);
        throw err;
      }
    }

    await verify();
    const childLst = await lstat(candidate);
    if (childLst.isSymbolicLink() || !childLst.isDirectory()) throw eloopError(rawTarget);
    const nextReal = await realpath(candidate);
    if (nextReal !== candidate) {
      const realLst = await lstat(nextReal);
      const sameInode =
        (childLst.dev !== 0 || childLst.ino !== 0) &&
        realLst.dev === childLst.dev &&
        realLst.ino === childLst.ino;
      if (!sameInode || path.dirname(nextReal) !== expectedRealDir) {
        throw eloopError(rawTarget);
      }
    }
    return bindVerifiedDirectory(rawTarget, nextReal, { dev: childLst.dev, ino: childLst.ino });
  };

  const locateOwnedSubdir = async (
    tmpDirName: string,
    stageDirDev: number,
    stageDirIno: number,
  ): Promise<string | null> => {
    if (stageDirDev === 0 && stageDirIno === 0) return null;
    if (anchorPrefix !== null) {
      const candidate = `${anchorPrefix}/${tmpDirName}`;
      try {
        const st = await lstat(candidate);
        if (
          !st.isSymbolicLink() &&
          st.isDirectory() &&
          st.dev === stageDirDev &&
          st.ino === stageDirIno
        ) {
          return candidate;
        }
      } catch {
        return null;
      }
      return null;
    }
    const checkParentCandidate = async (dirCandidate: string): Promise<string | null> => {
      try {
        const dirLst = await lstat(dirCandidate);
        if (dirLst.isSymbolicLink() || !dirLst.isDirectory()) return null;
        if ((dev !== 0 || ino !== 0) && (dirLst.dev !== dev || dirLst.ino !== ino)) {
          return null;
        }
        const sub = path.join(dirCandidate, tmpDirName);
        const subLst = await lstat(sub);
        if (
          !subLst.isSymbolicLink() &&
          subLst.isDirectory() &&
          subLst.dev === stageDirDev &&
          subLst.ino === stageDirIno
        ) {
          return sub;
        }
        return null;
      } catch {
        return null;
      }
    };
    const direct = await checkParentCandidate(expectedRealDir);
    if (direct !== null) return direct;
    if (dev === 0 && ino === 0) return null;
    const parentOfDir = path.dirname(expectedRealDir);
    if (parentOfDir === expectedRealDir) return null;
    try {
      const siblings = await readdir(parentOfDir);
      for (const sib of siblings) {
        const hit = await checkParentCandidate(path.join(parentOfDir, sib));
        if (hit !== null) return hit;
      }
    } catch {
      // Best-effort cleanup when kernel fd/volfs anchors are unavailable.
    }
    return null;
  };

  return {
    realPath: expectedRealDir,
    dev,
    ino,
    anchorPrefix,
    childPath,
    openChildDirectory,
    verify,
    locateOwnedSubdir,
    close: async () => {
      if (dirFh !== null) {
        const fh = dirFh;
        dirFh = null;
        await fh.close().catch(() => undefined);
      }
    },
  };
}

async function bindVerifiedDirectory(
  rawTarget: string,
  expectedRealDir: string,
  expectedIdentity?: { dev: number; ino: number },
): Promise<BoundDirectory> {
  const initialLst = await lstat(expectedRealDir);
  if (initialLst.isSymbolicLink() || !initialLst.isDirectory()) throw eloopError(rawTarget);
  if (
    expectedIdentity !== undefined &&
    ((expectedIdentity.dev === 0 && expectedIdentity.ino === 0) ||
      (initialLst.dev === 0 && initialLst.ino === 0) ||
      initialLst.dev !== expectedIdentity.dev ||
      initialLst.ino !== expectedIdentity.ino)
  ) {
    throw eloopError(rawTarget);
  }

  const dirFh = await openDirectoryHandle(expectedRealDir);
  if (dirFh !== null) {
    try {
      const fdSt = await dirFh.stat();
      if (!fdSt.isDirectory() || fdSt.dev !== initialLst.dev || fdSt.ino !== initialLst.ino) {
        throw eloopError(rawTarget);
      }
    } catch (err) {
      await dirFh.close().catch(() => undefined);
      throw err;
    }
  }

  try {
    const currentReal = await realpath(expectedRealDir);
    if (currentReal !== expectedRealDir) throw eloopError(rawTarget);
    return await buildBoundFromHandle(
      rawTarget,
      expectedRealDir,
      dirFh,
      initialLst.dev,
      initialLst.ino,
    );
  } catch (err) {
    if (dirFh !== null) await dirFh.close().catch(() => undefined);
    if ((err as { code?: unknown } | null)?.code === "ELOOP") throw err;
    throw eloopError(rawTarget);
  }
}

async function prepareVerifiedParent(
  rawTarget: string,
  ancestorRealPath: string,
  ancestorIdentity: { dev: number; ino: number } | undefined,
  missingSegments: readonly string[],
  signal?: AbortSignal,
): Promise<BoundDirectory> {
  let current = await bindVerifiedDirectory(rawTarget, ancestorRealPath, ancestorIdentity);
  try {
    for (const seg of missingSegments) {
      if (signal?.aborted) throw abortError();
      await current.verify();
      try {
        await mkdir(current.childPath(seg));
      } catch (err) {
        if ((err as { code?: unknown } | null)?.code !== "EEXIST") throw err;
      }
      const nextBound = await current.openChildDirectory(seg);
      await current.close();
      current = nextBound;
    }
    return current;
  } catch (err) {
    await current.close();
    throw err;
  }
}

async function resolveBoundParent(
  rawTarget: string,
  dest: string,
  opts: AtomicWriteOptions,
): Promise<BoundDirectory | null> {
  const destParent = path.dirname(dest);
  if (opts.verifiedAncestorRealPath !== undefined) {
    const bound = await prepareVerifiedParent(
      rawTarget,
      opts.verifiedAncestorRealPath,
      opts.verifiedAncestorIdentity,
      opts.missingParentSegments ?? [],
      opts.signal,
    );
    try {
      if (
        opts.expectedParentRealPath !== undefined &&
        bound.realPath !== opts.expectedParentRealPath
      ) {
        throw eloopError(rawTarget);
      }
      await bound.verify(destParent);
      return bound;
    } catch (err) {
      await bound.close();
      throw err;
    }
  }
  if (opts.expectedParentRealPath !== undefined) {
    const bound = await bindVerifiedDirectory(
      rawTarget,
      opts.expectedParentRealPath,
      opts.verifiedAncestorIdentity,
    );
    try {
      await bound.verify(destParent);
      return bound;
    } catch (err) {
      await bound.close();
      throw err;
    }
  }
  return null;
}

function makeTmpName(baseName: string, stagingSuffix?: string): string {
  const suffix = stagingSuffix ?? `${process.pid}-${randomBytes(8).toString("hex")}`;
  return `.${baseName}.tmp-${suffix}`;
}

const STAGE_ENTRY_NAME = "stage";

interface PrivateStage {
  readonly stageFilePath: string;
  readonly externalStagePath: string;
  readonly fh: FileHandle;
  closeIfNeededBeforeRename(): Promise<void>;
  verifyBeforePromote(): Promise<void>;
  removeFile(): Promise<void>;
  cleanup(committed: boolean): Promise<void>;
}

/**
 * Creates a private `0o700` staging directory `.${baseName}.tmp-${suffix}` (exclusively via
 * non-recursive `mkdir`, so any pre-existing file/dir/symlink rejects with `EEXIST`) and opens
 * `stage` inside it with `O_CREAT | O_EXCL` (`wx`), anchored via kernel fd / `volfs` where
 * available and retaining the open `FileHandle` on POSIX across promotion and failure cleanup so
 * the kernel cannot recycle `(stageDev, stageIno)` before `rename` or `unlink`.
 */
async function createPrivateStage(params: {
  rawTarget: string;
  stageParentBound: BoundDirectory | null;
  fallbackParentDir: string;
  tmpDirName: string;
  mode?: number;
  signal?: AbortSignal;
}): Promise<PrivateStage> {
  const { rawTarget, stageParentBound, fallbackParentDir, tmpDirName, mode, signal } = params;
  const rawStageDir =
    stageParentBound !== null
      ? stageParentBound.childPath(tmpDirName)
      : path.join(fallbackParentDir, tmpDirName);
  const externalStagePath = path.join(
    stageParentBound !== null ? stageParentBound.realPath : fallbackParentDir,
    tmpDirName,
    STAGE_ENTRY_NAME,
  );

  if (signal?.aborted) throw abortError();
  if (stageParentBound !== null && stageParentBound.anchorPrefix === null) {
    await stageParentBound.verify(fallbackParentDir);
  }

  await mkdir(rawStageDir, { mode: 0o700 });

  let stageDirDev = 0;
  let stageDirIno = 0;
  let hasDirIdentity = false;
  let stageDirFh: FileHandle | null = null;
  let stageDirAnchor: string | null = null;
  let fh: FileHandle | null = null;
  let stageDev = 0;
  let stageIno = 0;
  let hasFileIdentity = false;
  let stageFilePath = "";

  const closeFileHandle = async (): Promise<void> => {
    if (fh !== null) {
      const openFh = fh;
      fh = null;
      await openFh.close().catch(() => undefined);
    }
  };

  const closeBeforeWin32Unlink = process.platform === "win32" ? closeFileHandle : undefined;

  const cleanupInternal = async (committed: boolean): Promise<void> => {
    if (!committed && hasFileIdentity) {
      if (stageDirAnchor !== null) {
        await unlinkIfOwned(
          `${stageDirAnchor}/${STAGE_ENTRY_NAME}`,
          stageDev,
          stageIno,
          true,
          closeBeforeWin32Unlink,
        );
      } else {
        const locatedDir =
          stageParentBound !== null
            ? await stageParentBound.locateOwnedSubdir(tmpDirName, stageDirDev, stageDirIno)
            : rawStageDir;
        if (locatedDir !== null && hasDirIdentity) {
          const dLst = await lstat(locatedDir).catch(() => null);
          if (
            dLst !== null &&
            !dLst.isSymbolicLink() &&
            dLst.isDirectory() &&
            dLst.dev === stageDirDev &&
            dLst.ino === stageDirIno
          ) {
            await unlinkIfOwned(
              path.join(locatedDir, STAGE_ENTRY_NAME),
              stageDev,
              stageIno,
              true,
              closeBeforeWin32Unlink,
            );
          }
        }
      }
      hasFileIdentity = false;
    }
    await closeFileHandle();
    if (stageDirFh !== null) {
      const openDirFh = stageDirFh;
      stageDirFh = null;
      await openDirFh.close().catch(() => undefined);
    }
    if (hasDirIdentity) {
      const locatedDir =
        stageParentBound !== null
          ? await stageParentBound.locateOwnedSubdir(tmpDirName, stageDirDev, stageDirIno)
          : null;
      if (locatedDir !== null) {
        await rmdirIfOwned(locatedDir, stageDirDev, stageDirIno, true);
      } else {
        await rmdirIfOwned(rawStageDir, stageDirDev, stageDirIno, true);
      }
    }
  };

  try {
    const dirLst = await lstat(rawStageDir);
    if (dirLst.isSymbolicLink() || !dirLst.isDirectory()) throw eloopError(rawTarget);
    stageDirDev = dirLst.dev;
    stageDirIno = dirLst.ino;
    hasDirIdentity = stageDirDev !== 0 || stageDirIno !== 0;
    if (!hasDirIdentity) throw eloopError(rawTarget);

    stageDirFh = await openDirectoryHandle(rawStageDir);
    if (stageDirFh !== null) {
      const fdSt = await stageDirFh.stat();
      if (!fdSt.isDirectory() || fdSt.dev !== stageDirDev || fdSt.ino !== stageDirIno) {
        throw eloopError(rawTarget);
      }
    }
    stageDirAnchor = await resolveKernelAnchorPrefix(stageDirFh, stageDirDev, stageDirIno);
    if (process.platform !== "win32") {
      // Keep access owner-only while preserving an inherited setgid (`0o2000`) bit on shared dirs.
      await chmod(stageDirAnchor ?? rawStageDir, 0o700 | (dirLst.mode & 0o2000));
    }
    if (stageParentBound !== null && stageParentBound.anchorPrefix === null) {
      await stageParentBound.verify(fallbackParentDir);
    }

    stageFilePath =
      stageDirAnchor !== null
        ? `${stageDirAnchor}/${STAGE_ENTRY_NAME}`
        : path.join(rawStageDir, STAGE_ENTRY_NAME);
    if (signal?.aborted) throw abortError();
    fh = await open(stageFilePath, "wx", mode);
    const st = await fh.stat();
    stageDev = st.dev;
    stageIno = st.ino;
    hasFileIdentity = stageDev !== 0 || stageIno !== 0;
    if (!hasFileIdentity) throw eloopError(rawTarget);
    await assertStageOwned(stageFilePath, stageDev, stageIno, true, rawTarget);
  } catch (err) {
    await cleanupInternal(false);
    throw err;
  }

  return {
    stageFilePath,
    externalStagePath,
    get fh(): FileHandle {
      if (fh === null) throw new Error("staging file handle is already closed");
      return fh;
    },
    closeIfNeededBeforeRename: async () => {
      if (process.platform === "win32") {
        await closeFileHandle();
      }
    },
    verifyBeforePromote: async () => {
      if (stageDirAnchor === null) {
        const dirLst = await lstat(rawStageDir);
        if (
          dirLst.isSymbolicLink() ||
          !dirLst.isDirectory() ||
          dirLst.dev !== stageDirDev ||
          dirLst.ino !== stageDirIno
        ) {
          throw eloopError(rawTarget);
        }
      }
      await assertStageOwned(stageFilePath, stageDev, stageIno, hasFileIdentity, rawTarget);
    },
    removeFile: async () => {
      if (!hasFileIdentity) return;
      if (stageDirAnchor !== null) {
        await unlinkIfOwned(
          `${stageDirAnchor}/${STAGE_ENTRY_NAME}`,
          stageDev,
          stageIno,
          true,
          closeBeforeWin32Unlink,
        );
      } else {
        await unlinkIfOwned(stageFilePath, stageDev, stageIno, true, closeBeforeWin32Unlink);
      }
      hasFileIdentity = false;
      await closeFileHandle();
    },
    cleanup: cleanupInternal,
  };
}

/** Writes `content` to `target` atomically. The temp file is removed on failure when created here. */
export async function atomicWriteFile(
  target: string,
  content: string | Uint8Array,
  opts: AtomicWriteOptions = {},
): Promise<void> {
  if (opts.signal?.aborted) throw abortError();
  const dest = opts.followSymlinks === true ? await resolveWriteTarget(target) : target;
  const destParent = path.dirname(dest);
  const boundParent = await resolveBoundParent(target, dest, opts);
  const baseName = path.basename(dest);
  const tmpDirName = makeTmpName(baseName, opts.stagingSuffix);
  const finalDest = boundParent !== null ? boundParent.childPath(baseName) : dest;

  let stage: PrivateStage | null = null;
  let committed = false;
  try {
    stage = await createPrivateStage({
      rawTarget: target,
      stageParentBound: boundParent,
      fallbackParentDir: destParent,
      tmpDirName,
      ...(opts.mode !== undefined ? { mode: opts.mode } : {}),
      ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
    });
    const bytes = typeof content === "string" ? Buffer.from(content, "utf8") : content;
    let offset = 0;
    while (offset < bytes.byteLength) {
      if (opts.signal?.aborted) throw abortError();
      const len = Math.min(WRITE_CHUNK_BYTES, bytes.byteLength - offset);
      const { bytesWritten } = await stage.fh.write(bytes, offset, len);
      if (bytesWritten <= 0) throw new Error("failed to write bytes to temporary file");
      offset += bytesWritten;
    }
    if (opts.signal?.aborted) throw abortError();
    if (opts.mode !== undefined && process.platform !== "win32") {
      await stage.fh.chmod(opts.mode);
    }
    // Rename orders the directory entry, not the data behind it: flush blocks before rename.
    await stage.fh.sync();
    if (opts.onStageReady !== undefined) {
      await opts.onStageReady();
    }
    if (boundParent !== null) await boundParent.verify(destParent);
    if (opts.signal?.aborted) throw abortError();
    await stage.verifyBeforePromote();
    await stage.closeIfNeededBeforeRename();
    await rename(stage.stageFilePath, finalDest);
    committed = true;
  } finally {
    if (stage !== null) {
      await stage.cleanup(committed);
    }
    if (boundParent !== null) {
      await boundParent.close();
    }
  }
}

export interface AtomicStreamWriter {
  /** Path of the exclusive temporary file currently being written. */
  readonly tempPath: string;
  /** Writes every byte of `chunk` to the temporary file, handling short writes. */
  write(chunk: Uint8Array): Promise<void>;
}

export interface AtomicStreamOptions extends AtomicWriteOptions {
  /**
   * Directory for the temporary staging file (defaults to `path.dirname(dest)`). Must sit on
   * the same filesystem as `dest` so the final `rename` stays atomic.
   */
  tempDir?: string;
  /**
   * Runs after the handle is synced (`fsync`) and closed, BEFORE the atomic `rename` into
   * `target`. Throwing aborts the promotion and cleans up the temporary file.
   */
  verify?: (tempPath: string) => Promise<void>;
  /**
   * Optional wrapper around the final atomic promotion step (e.g., to hold a lock across
   * promotion and a dependent operation). Calling `commit()` performs the atomic `rename`
   * (or removes the temp file if `skipIfExists` finds `target` already present).
   */
  promote?: (commit: () => Promise<boolean>) => Promise<void>;
  /**
   * When true and `target` already exists at promotion time (e.g. immutable content-addressed
   * files), leaves `target` untouched and removes the temp file instead of overwriting it.
   */
  skipIfExists?: boolean;
}

/**
 * Streaming counterpart to `atomicWriteFile` for arbitrarily large files (such as multi-gigabyte
 * plugin tarballs): creates an exclusive (`wx`) temporary file, streams chunks through `produce`,
 * calls `fh.sync()` (matching `flush: true`) and closes the handle, runs optional `verify`, and
 * atomically renames into `target`. Cleans up the temporary file on any failure.
 */
export async function atomicWriteStream<T = void>(
  target: string,
  produce: (writer: AtomicStreamWriter) => Promise<T>,
  opts: AtomicStreamOptions = {},
): Promise<T> {
  if (opts.signal?.aborted) throw abortError();
  const dest = opts.followSymlinks === true ? await resolveWriteTarget(target) : target;
  const destParent = path.dirname(dest);
  const boundParent = await resolveBoundParent(target, dest, opts);
  const baseName = path.basename(dest);
  const tmpDirName = makeTmpName(baseName, opts.stagingSuffix);

  let stage: PrivateStage | null = null;
  let committed = false;
  let closedWriter = false;
  try {
    let fallbackParentDir = destParent;
    let stageParentBound: BoundDirectory | null = boundParent;
    if (opts.tempDir !== undefined) {
      await mkdir(opts.tempDir, { recursive: true });
      fallbackParentDir = opts.tempDir;
      stageParentBound = null;
    } else if (boundParent === null) {
      await mkdir(destParent, { recursive: true });
    }

    stage = await createPrivateStage({
      rawTarget: target,
      stageParentBound,
      fallbackParentDir,
      tmpDirName,
      ...(opts.mode !== undefined ? { mode: opts.mode } : {}),
      ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
    });
    const activeStage = stage;
    const writer: AtomicStreamWriter = {
      tempPath: activeStage.externalStagePath,
      write: async (chunk: Uint8Array) => {
        if (opts.signal?.aborted) throw abortError();
        if (closedWriter) throw new Error("atomic stream writer is already closed");
        let offset = 0;
        while (offset < chunk.byteLength) {
          if (opts.signal?.aborted) throw abortError();
          const { bytesWritten } = await activeStage.fh.write(
            chunk,
            offset,
            chunk.byteLength - offset,
          );
          if (bytesWritten <= 0) {
            throw new Error("failed to write bytes to temporary file");
          }
          offset += bytesWritten;
        }
      },
    };
    const result = await produce(writer);
    if (opts.signal?.aborted) throw abortError();
    if (opts.mode !== undefined && process.platform !== "win32") {
      await activeStage.fh.chmod(opts.mode);
    }
    await activeStage.fh.sync();
    closedWriter = true;
    if (opts.onStageReady !== undefined) {
      await opts.onStageReady();
    }
    if (opts.verify !== undefined) {
      await activeStage.verifyBeforePromote();
      await opts.verify(activeStage.externalStagePath);
    }
    const commit = async (): Promise<boolean> => {
      if (boundParent !== null) {
        await boundParent.verify(destParent);
      } else {
        await mkdir(destParent, { recursive: true });
      }
      if (opts.signal?.aborted) throw abortError();
      await activeStage.verifyBeforePromote();
      const finalDest = boundParent !== null ? boundParent.childPath(baseName) : dest;
      if (opts.skipIfExists === true) {
        try {
          const existing = await open(finalDest, "r");
          await existing.close();
          await activeStage.removeFile();
          committed = true;
          return false;
        } catch {
          // Target does not exist yet — promote atomically below.
        }
      }
      if (opts.signal?.aborted) throw abortError();
      await activeStage.verifyBeforePromote();
      await activeStage.closeIfNeededBeforeRename();
      await rename(activeStage.stageFilePath, finalDest);
      committed = true;
      return true;
    };
    if (opts.promote !== undefined) {
      await opts.promote(commit);
    } else {
      await commit();
    }
    return result;
  } finally {
    if (stage !== null) {
      await stage.cleanup(committed);
    }
    if (boundParent !== null) {
      await boundParent.close();
    }
  }
}

function splitNativeSegments(rest: string): string[] {
  return (process.platform === "win32" ? rest.split(/[\\/]+/) : rest.split(/\/+/)).filter(Boolean);
}

function appendNativeSegment(base: string, seg: string): string {
  if (base.length === 0) return seg;
  if (process.platform === "win32") {
    if (base.endsWith("\\") || base.endsWith("/") || /^[A-Za-z]:$/.test(base)) {
      return `${base}${seg}`;
    }
    return `${base}\\${seg}`;
  }
  return base.endsWith("/") ? `${base}${seg}` : `${base}/${seg}`;
}

/**
 * Resolves symlinks along `target` (both ancestor directory links and leaf links) within a
 * shared 40-hop budget using the host platform's exact separator and `..` directory rules.
 */
export async function resolveWriteTarget(target: string): Promise<string> {
  const cwd = process.cwd();
  const start = path.isAbsolute(target) ? target : appendNativeSegment(cwd, target);
  let { root } = path.parse(start);
  let cur = root;
  const queue = splitNativeSegments(start.slice(root.length));
  let hops = 0;
  while (queue.length > 0) {
    const seg = queue.shift()!;
    if (seg === ".") continue;
    if (seg === "..") {
      if (cur !== root) {
        const st = await lstat(cur);
        if (!st.isDirectory()) throw enotdirError(cur);
      }
      cur = cur === root ? root : path.dirname(cur);
      if (cur.length < root.length) cur = root;
      continue;
    }
    const nextCur = appendNativeSegment(cur, seg);
    let link: string;
    try {
      link = await readlink(nextCur);
    } catch {
      cur = nextCur;
      continue;
    }
    hops += 1;
    if (hops > MAX_SYMLINK_HOPS) throw eloopError(target);
    if (path.isAbsolute(link)) {
      const parsed = path.parse(link);
      root = parsed.root;
      cur = root;
      queue.unshift(...splitNativeSegments(link.slice(root.length)));
    } else if (process.platform === "win32" && (link.startsWith("\\") || link.startsWith("/"))) {
      const driveRoot = /^[A-Za-z]:[\\/]/.exec(root)?.[0] ?? root;
      cur = driveRoot;
      queue.unshift(...splitNativeSegments(link.slice(1)));
    } else {
      const rel = process.platform === "win32" ? link.replace(/^[A-Za-z]:/, "") : link;
      queue.unshift(...splitNativeSegments(rel));
    }
  }
  return cur;
}

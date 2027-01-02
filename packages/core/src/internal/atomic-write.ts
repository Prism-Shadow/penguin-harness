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
import path from "node:path";
import {
  chmod,
  mkdir,
  open,
  readlink,
  rename,
  rm,
  writeFile,
  type FileHandle,
} from "node:fs/promises";

/**
 * Cap on symlink hops when resolving a write target, matching the kernel's own `ELOOP`
 * budget (Linux allows 40): a link cycle has to end as an error rather than a hang.
 */
const MAX_SYMLINK_HOPS = 40;

export interface AtomicWriteOptions {
  /**
   * Permission bits for the result. Rename replaces the inode, so an existing file's bits are
   * not inherited — pass them (or the intended mode for a secret) to keep them. Applied with an
   * explicit chmod, which the umask does not mask, so `0o600` really is `0o600`.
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
}

const SKIP_FSYNC_KEY = Symbol.for("penguin.test.skipFsync");

function shouldFlush(): boolean {
  return !(globalThis as Record<symbol, unknown>)[SKIP_FSYNC_KEY];
}

/**
 * Test seam: skips `fsync` (`flush: true` / `fh.sync()`) for ephemeral temp-root tests while
 * preserving full write-temp + chmod + atomic rename semantics. Production never calls this.
 */
export function setAtomicWriteFlushForTest(enabled: boolean): void {
  const g = globalThis as Record<symbol, unknown>;
  if (enabled) delete g[SKIP_FSYNC_KEY];
  else g[SKIP_FSYNC_KEY] = true;
}

/** Writes `content` to `target` atomically. The temp file is removed on failure (best effort). */
export async function atomicWriteFile(
  target: string,
  content: string | Uint8Array,
  opts: AtomicWriteOptions = {},
): Promise<void> {
  const dest = opts.followSymlinks === true ? await resolveWriteTarget(target) : target;
  const tmp = path.join(
    path.dirname(dest),
    `.${path.basename(dest)}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
  );
  try {
    await writeFile(tmp, content, {
      ...(typeof content === "string" ? { encoding: "utf8" as const } : {}),
      ...(opts.mode !== undefined ? { mode: opts.mode } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
      // Rename orders the directory entry, not the data behind it: without this fsync a power
      // loss can commit the new name over blocks that never reached the disk, which is the
      // zero-length file the whole exercise is meant to prevent.
      flush: shouldFlush(),
    });
    if (opts.mode !== undefined) await chmod(tmp, opts.mode);
    await rename(tmp, dest);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw err;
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
  const dest = opts.followSymlinks === true ? await resolveWriteTarget(target) : target;
  const stageDir = opts.tempDir ?? path.dirname(dest);
  await mkdir(stageDir, { recursive: true });
  const tmp = path.join(
    stageDir,
    `.${path.basename(dest)}.tmp-${process.pid}-${randomBytes(8).toString("hex")}`,
  );
  let fh: FileHandle | null = null;
  let committed = false;
  try {
    fh = await open(tmp, "wx", opts.mode);
    const writer: AtomicStreamWriter = {
      tempPath: tmp,
      write: async (chunk: Uint8Array) => {
        if (fh === null) throw new Error("atomic stream writer is already closed");
        let offset = 0;
        while (offset < chunk.byteLength) {
          const { bytesWritten } = await fh.write(chunk, offset, chunk.byteLength - offset);
          if (bytesWritten <= 0) {
            throw new Error("failed to write bytes to temporary file");
          }
          offset += bytesWritten;
        }
      },
    };
    const result = await produce(writer);
    if (shouldFlush()) await fh.sync();
    await fh.close();
    fh = null;
    if (opts.verify !== undefined) {
      await opts.verify(tmp);
    }
    if (opts.mode !== undefined) {
      await chmod(tmp, opts.mode);
    }
    const commit = async (): Promise<boolean> => {
      await mkdir(path.dirname(dest), { recursive: true });
      if (opts.skipIfExists === true) {
        try {
          const existing = await open(dest, "r");
          await existing.close();
          await rm(tmp, { force: true }).catch(() => undefined);
          committed = true;
          return false;
        } catch {
          // Target does not exist yet — promote atomically below.
        }
      }
      await rename(tmp, dest);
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
    if (fh !== null) {
      await fh.close().catch(() => undefined);
      fh = null;
    }
    if (!committed) {
      await rm(tmp, { force: true }).catch(() => undefined);
    }
  }
}

/**
 * The path a write aimed at `target` must actually land on: the end of its symlink chain.
 *
 * For the file tools (edit_file / write_file) every other step already goes through the link —
 * `stat` reads the target's size and permission bits, `readFile` reads the target's bytes —
 * because those calls dereference. The write is the one step that would not: it finishes with
 * `rename`, which operates on the link itself and would replace it with a regular file, leaving
 * the file the model set out to edit untouched while the tool reports success. Following the
 * chain here is also what makes `mode` meaningful: the bits come from the dereferenced `stat`,
 * so they have to be restored onto the same inode. A config file a user symlinked into a
 * dotfiles repository wants the same treatment, which is why the state writers opt in too.
 *
 * Resolution is leaf-only and deliberate: `realpath` is not used, so a link whose target does
 * not exist yet (a dangling link, which `>` also creates through) still resolves, and directory
 * symlinks along the way are left alone — the temp file only needs to share a directory with the
 * final name for `rename` to stay atomic. A chain leaving the Workspace is followed like any
 * other: these tools already accept absolute paths anywhere, on the same footing as the shell
 * tool.
 *
 * Anything that is not a readable symlink ends the walk and is returned as-is: `EINVAL` (an
 * ordinary file — the common case, one syscall), `ENOENT` (nothing there yet, so the caller
 * creates it), or a permission error the caller's own write reports properly.
 */
export async function resolveWriteTarget(target: string): Promise<string> {
  let current = target;
  for (let hop = 0; hop < MAX_SYMLINK_HOPS; hop += 1) {
    let link: string;
    try {
      link = await readlink(current);
    } catch {
      return current;
    }
    current = path.resolve(path.dirname(current), link);
  }
  throw new Error(`Too many levels of symbolic links: "${target}"`);
}

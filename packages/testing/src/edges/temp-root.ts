/**
 * Temporary directory management for tests with Windows retry semantics and lazy creation.
 *
 * Tests that never touch the filesystem pay zero disk syscalls when using {@link lazyTempRoot}.
 */
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const tempRoots = new Set<string>();
const beforeRemoveHooks = new Set<(root: string) => Promise<void>>();

/** Register a cleanup hook awaited before any temp root is deleted (e.g. server docs sync). */
export function registerBeforeRemoveRoot(hook: (root: string) => Promise<void>): () => void {
  beforeRemoveHooks.add(hook);
  return () => {
    beforeRemoveHooks.delete(hook);
  };
}

/** Create a fresh directory under the OS temp directory. */
export async function makeTempRoot(prefix = "penguin-server-test-"): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempRoots.add(root);
  return root;
}

/**
 * Remove a temp root with retries for Windows handle release (ENOTEMPTY/EBUSY).
 * Runs registered `beforeRemove` hooks before deleting.
 */
export async function removeTempRoot(
  root: string,
  opts: { readonly beforeRemove?: (dir: string) => Promise<void> } = {},
): Promise<void> {
  if (opts.beforeRemove !== undefined) await opts.beforeRemove(root);
  for (const hook of beforeRemoveHooks) await hook(root);
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  tempRoots.delete(root);
}

/** Remove every tracked temp root; errors on individual roots are swallowed for bulk sweeps. */
export async function removeTempRoots(): Promise<void> {
  await Promise.all([...tempRoots].map((root) => removeTempRoot(root).catch(() => {})));
}

/** Handle returned by {@link lazyTempRoot}: creates the directory on first `get()` call. */
export interface LazyTempRoot {
  readonly created: boolean;
  readonly current: string | null;
  get(): Promise<string>;
  remove(): Promise<void>;
}

/** Lazily allocate a temp directory only when a test actually asks for a path on disk. */
export function lazyTempRoot(
  opts: {
    readonly prefix?: string;
    readonly onCreate?: (dir: string) => void | Promise<void>;
    readonly beforeRemove?: (dir: string) => Promise<void>;
  } = {},
): LazyTempRoot {
  let root: string | null = null;
  let pending: Promise<string> | null = null;
  return {
    get created() {
      return root !== null;
    },
    get current() {
      return root;
    },
    get() {
      pending ??= makeTempRoot(opts.prefix).then(async (dir) => {
        root = dir;
        if (opts.onCreate !== undefined) await opts.onCreate(dir);
        return dir;
      });
      return pending;
    },
    async remove() {
      const dir = pending !== null ? await pending.catch(() => root) : root;
      if (dir !== null) {
        await removeTempRoot(dir, {
          ...(opts.beforeRemove !== undefined ? { beforeRemove: opts.beforeRemove } : {}),
        });
      }
      root = null;
      pending = null;
    },
  };
}

let symlinkCapability: boolean | undefined;

/** Probe once whether this process may create symbolic links (false on unprivileged Windows). */
export function canCreateSymlink(): boolean {
  if (symlinkCapability === undefined) {
    const probeDir = mkdtempSync(path.join(os.tmpdir(), "penguin-symlink-probe-"));
    try {
      symlinkSync(probeDir, path.join(probeDir, "probe"), "dir");
      symlinkCapability = true;
    } catch {
      symlinkCapability = false;
    } finally {
      rmSync(probeDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }
  return symlinkCapability;
}

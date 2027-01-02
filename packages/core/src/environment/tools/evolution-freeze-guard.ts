/**
 * Pre-IO Evolution Freeze guard over {@link ToolFs} (PRFC-0033 Layer 3).
 *
 * Wraps any file-system port (`localFsPort` or the sandboxed `fs-worker` port) so every
 * write primitive (`mkdir`, `writeFileAtomic`) checks whether the target — lexically, through a
 * leaf symlink chain (including dangling symlinks), or through any ancestor directory symlink —
 * resolves inside the frozen Agent's `agent_state/`, `evolution_freeze.json`, or
 * `evolution_freeze_audit.jsonl`.
 *
 * Read operations pass through unchanged, and writes into Writable Runtime Ephemera
 * (`scratchpad/`, `traces/`, `app/`, `workspaces/`, task Workspace) stay permitted.
 */
import path from "node:path";
import {
  EvolutionFreezeWriteDeniedError,
  appendEvolutionFreezeAudit,
  frozenProtectedRoots,
  isPathWithinRoot,
  resolvePathWithExistingAncestor,
  type EvolutionFreezeAgentCoords,
} from "../../state/evolution-freeze.js";
import type { FsPort, ToolFs } from "./fs-port.js";

/** Cap on symlink hops matching `atomic-write.ts` and Linux `ELOOP`. */
const MAX_SYMLINK_HOPS = 40;

export interface FreezeGuardedToolFsOptions extends EvolutionFreezeAgentCoords {
  /** Whether to append `write_denied` audit events when a write is blocked (default `true`). */
  recordAudit?: boolean;
  /** Optional hook notified whenever a write is blocked. */
  onWriteDenied?: (err: EvolutionFreezeWriteDeniedError) => void;
}

/**
 * Follows leaf symlinks through `fs.readlink` up to {@link MAX_SYMLINK_HOPS}, failing closed on
 * symlink loops by returning `{ loop: true }`.
 */
async function followLeafSymlinks(
  fs: FsPort,
  target: string,
): Promise<{ path: string; loop: boolean }> {
  let current = path.resolve(target);
  for (let hop = 0; hop < MAX_SYMLINK_HOPS; hop += 1) {
    let link: string;
    try {
      link = await fs.readlink(current);
    } catch {
      return { path: current, loop: false };
    }
    current = path.resolve(path.dirname(current), link);
  }
  return { path: current, loop: true };
}

/**
 * Checks whether `targetPath` (lexically, via leaf symlink chain, or via ancestor symlink
 * resolution) lands inside the frozen Agent's protected roots. Throws
 * {@link EvolutionFreezeWriteDeniedError} before any write I/O occurs.
 */
export async function assertPathNotFrozenThrough(
  fs: FsPort,
  targetPath: string,
  coords: EvolutionFreezeAgentCoords,
  operation: string,
): Promise<void> {
  const lexicalRoots = frozenProtectedRoots(coords);
  const canonicalRoots = new Set<string>(lexicalRoots);
  for (const root of lexicalRoots) {
    const resolvedRoot = await resolvePathWithExistingAncestor((p) => fs.realpath(p), root);
    canonicalRoots.add(resolvedRoot);
  }

  const lexicalTarget = path.resolve(targetPath);
  const leaf = await followLeafSymlinks(fs, lexicalTarget);
  if (leaf.loop) {
    throw new EvolutionFreezeWriteDeniedError({
      projectId: coords.projectId,
      agentId: coords.agentId,
      targetPath,
      resolvedPath: leaf.path,
      operation,
    });
  }

  const candidates = new Set<string>([lexicalTarget, leaf.path]);
  candidates.add(await resolvePathWithExistingAncestor((p) => fs.realpath(p), lexicalTarget));
  candidates.add(await resolvePathWithExistingAncestor((p) => fs.realpath(p), leaf.path));

  for (const candidate of candidates) {
    for (const root of canonicalRoots) {
      if (isPathWithinRoot(candidate, root)) {
        throw new EvolutionFreezeWriteDeniedError({
          projectId: coords.projectId,
          agentId: coords.agentId,
          targetPath,
          resolvedPath: candidate,
          operation,
        });
      }
    }
  }
}

/**
 * Wraps `base` so every mutating call (`mkdir`, `writeFileAtomic`) fails closed when targeting
 * a frozen Agent's `agent_state/`, `evolution_freeze.json`, or `evolution_freeze_audit.jsonl`.
 */
export function createFreezeGuardedToolFs(base: ToolFs, opts: FreezeGuardedToolFsOptions): ToolFs {
  const coords: EvolutionFreezeAgentCoords = {
    root: opts.root,
    projectId: opts.projectId,
    agentId: opts.agentId,
    ...(opts.agentDir !== undefined ? { agentDir: opts.agentDir } : {}),
  };
  const recordAudit = opts.recordAudit !== false;

  async function guardWrite(target: string, operation: string): Promise<void> {
    try {
      await assertPathNotFrozenThrough(base, target, coords, operation);
    } catch (err) {
      if (err instanceof EvolutionFreezeWriteDeniedError) {
        opts.onWriteDenied?.(err);
        if (recordAudit) {
          await appendEvolutionFreezeAudit(coords, {
            event: "write_denied",
            actor: "runtime",
            detail: {
              operation: err.operation,
              target_path: err.targetPath,
              resolved_path: err.resolvedPath,
            },
          }).catch(() => undefined);
        }
      }
      throw err;
    }
  }

  return {
    get sandboxed() {
      return base.sandboxed;
    },
    stat: (target) => base.stat(target),
    readFile: (target) => base.readFile(target),
    readRange: (target, position, length) => base.readRange(target, position, length),
    readdir: (target) => base.readdir(target),
    realpath: (target) => base.realpath(target),
    readlink: (target) => base.readlink(target),
    fetch: (url, fetchOpts) => base.fetch(url, fetchOpts),
    async mkdir(target) {
      await guardWrite(target, "mkdir");
      await base.mkdir(target);
    },
    async writeFileAtomic(target, content, writeOpts) {
      await guardWrite(target, "write_file_atomic");
      await base.writeFileAtomic(target, content, writeOpts);
    },
  };
}

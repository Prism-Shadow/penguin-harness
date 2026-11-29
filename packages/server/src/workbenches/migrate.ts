/**
 * One-time Workflow → Workbench conversion. Originals stay in .workbench-migration/backup;
 * only a fully prepared copy is published. The ready marker makes interrupted renames resumable.
 * Compatibility owner: the Workbench maintainers. Keep through 0.2.x; remove when the minimum
 * supported data version is 0.3 and upgrades from Workflow builds no longer need conversion.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import type { GitEngine } from "@prismshadow/penguin-core/plugin";
import { migrateWorkbenchesIntoState } from "./migrate-state.js";
import { readFolder } from "./store.js";

/** An entry of a Workflow-era `versions.json`. */
interface LegacyVersion {
  revision: string;
  uiRev?: string | null;
  files?: string[];
}

const pairs = [
  ["workflows", "workbenches"],
  ["workflows-history", "workbenches-history"],
] as const;
const exists = async (file: string) =>
  fs.lstat(file).then(
    () => true,
    (e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return false;
      throw e;
    },
  );

/** Rename the public contract, not arbitrary user data or workbench ids. */
function convert(text: string): string {
  return text
    .replace(/\bWorkflow(?=[A-Z]|\b)/g, "Workbench")
    .replace(/workflows-history\//g, "workbenches-history/")
    .replace(/workflows\//g, "workbenches/")
    .replace(/\/workflows(?=[/"'`?])/g, "/workbenches")
    .replace(/workflow-ui\.css/g, "workbench-ui.css")
    .replace(/--wf-/g, "--wb-")
    .replace(/\bwf-(primary|card|rows|row|muted)\b/g, "wb-$1");
}

async function convertTree(dir: string): Promise<void> {
  const rootStat = await fs.lstat(dir);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return;
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isSymbolicLink() || entry.name === "node_modules" || entry.name === "state.json")
      continue;
    if (entry.name === ".build") {
      await fs.rm(file, { recursive: true, force: true });
    } else if (entry.isDirectory()) {
      await convertTree(file);
    } else if (
      /\.(?:[cm]?[jt]sx?|html?|css)$/.test(entry.name) ||
      entry.name === "package.json" ||
      (path.basename(dir) === ".harness" && entry.name === "ifaces.json")
    ) {
      const original = await fs.readFile(file, "utf8");
      const converted = convert(original);
      if (original !== converted) await fs.writeFile(file, converted);
    }
  }
}

async function convertHistory(base: string): Promise<void> {
  const baseStat = await fs.lstat(base);
  if (baseStat.isSymbolicLink() || !baseStat.isDirectory()) {
    throw new Error(`Cannot migrate history: ${base} is a symbolic link or not a directory.`);
  }
  for (const entry of await fs.readdir(base, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
    const dir = path.join(base, entry.name);
    const index = path.join(dir, "versions.json");
    let indexStat: import("node:fs").Stats;
    try {
      indexStat = await fs.lstat(index);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw e;
    }
    if (indexStat.isSymbolicLink() || !indexStat.isFile()) {
      throw new Error(`Cannot migrate history: ${index} is a symbolic link or not a regular file.`);
    }
    const versions = JSON.parse(await fs.readFile(index, "utf8")) as LegacyVersion[];
    const updated: LegacyVersion[] = [];
    // Build beside the old revision directories: hashes can converge after the rename.
    const staged = path.join(dir, ".converted");
    await fs.mkdir(staged);
    for (const version of versions) {
      if (!/^[a-f0-9]{12}$/.test(version.revision))
        throw new Error(`Invalid workbench history revision: ${version.revision}`);
      const source = path.join(dir, version.revision);
      const sourceStat = await fs.lstat(source).catch((e: NodeJS.ErrnoException) => {
        if (e.code === "ENOENT") return null;
        throw e;
      });
      if (!sourceStat) throw new Error(`Missing workbench history: ${source}`);
      if (sourceStat.isSymbolicLink() || !sourceStat.isDirectory()) {
        throw new Error(
          `Cannot migrate history: ${source} is a symbolic link or not a real directory.`,
        );
      }
      const folder = await readFolder(source, entry.name);
      if (!folder) throw new Error(`Missing workbench history: ${source}`);
      if (updated.some((v) => v.revision === folder.revision)) continue;
      await fs.cp(source, path.join(staged, folder.revision), { recursive: true });
      updated.push({
        ...version,
        revision: folder.revision,
        uiRev: folder.uiRev,
        files: folder.files,
      });
    }
    for (const version of versions)
      await fs.rm(path.join(dir, version.revision), { recursive: true, force: true });
    for (const revision of await fs.readdir(staged))
      await fs.rename(path.join(staged, revision), path.join(dir, revision));
    await fs.rmdir(staged);
    const tmpIndex = path.join(dir, `.versions.json.penguin-tmp-${process.pid}-${Date.now()}`);
    await fs.writeFile(tmpIndex, JSON.stringify(updated, null, 2));
    await fs.rename(tmpIndex, index);
  }
}

/** Persistent marker keeping converted workflows exempt from settle delay across restarts (R5 Minor #31). */
export const CONVERSION_SETTLE_MARKER = "settled-from-conversion";

async function readConvertedSettleEntries(markerPath: string): Promise<Set<string>> {
  try {
    const raw = (await fs.readFile(markerPath, "utf8")).trim();
    if (raw.startsWith("{")) {
      const parsed = JSON.parse(raw) as { entries?: unknown };
      if (Array.isArray(parsed.entries)) {
        return new Set(
          parsed.entries.filter((e): e is string => typeof e === "string" && e.length > 0),
        );
      }
    }
  } catch {
    // ignore missing or unreadable marker
  }
  return new Set();
}

/** The run in flight per Agent directory: every caller for one Agent awaits the same run. */
const running = new Map<string, Promise<void>>();
/** Per-Agent-dir hold gate preventing migrations, ZIP uploads, plugin installs, or workbench ops from racing archive swaps (R5 Major #1). */
const migrationHeld = new Map<string, Promise<void>>();
/** Re-entrant AsyncLocalStorage mapping resolved agentDir -> live admission token. */
/** Per-Agent stack of live ancestor admission tokens so an exiting inner child never shadows a live outer ancestor (R6 Major #4). */
const accessScope = new AsyncLocalStorage<ReadonlyMap<string, readonly symbol[]>>();
/** Live token set — tracks every currently-executing `withAgentStateAccess` frame independently. */
const activeAccessTokens = new Set<symbol>();
/** Count of ALL in-flight admitted ops and stream leases per agentDir. */
const activeAccessOps = new Map<string, number>();
/** Drain waiters notified whenever `activeAccessOps` for an agentDir reaches 0. */
const accessDrainWaiters = new Map<string, Array<() => void>>();
/** Cancel callbacks for long-lived admitted leases (e.g. streamed handler responses) so exclusive holds drain cleanly (R6 Major #3). */
const cancelableLeases = new Map<string, Set<() => void>>();

function decrementAccessOps(key: string): void {
  const rem = (activeAccessOps.get(key) ?? 1) - 1;
  if (rem <= 0) {
    activeAccessOps.delete(key);
    const waiters = accessDrainWaiters.get(key);
    if (waiters) {
      accessDrainWaiters.delete(key);
      for (const resolve of waiters) resolve();
    }
  } else {
    activeAccessOps.set(key, rem);
  }
}

/** Run `fn` outside any active `withAgentStateAccess` scope (e.g., when registering fs watchers). */
export function exitAgentStateAccess<T>(fn: () => T): T {
  return accessScope.exit(fn);
}

/** Whether `agentDir` is currently held by an archive swap or deletion (`whileAgentMigrationHeld`). */
export function isAgentStateHeld(agentDir: string): boolean {
  return migrationHeld.has(path.resolve(agentDir));
}

/**
 * Acquires a manual admitted lease on `agentDir` (must be called from an already-admitted scope,
 * e.g. `dispatch` handing off a streamed handler response) and registers an optional `onCancel`
 * callback invoked when an exclusive hold (`whileAgentMigrationHeld`) needs to drain streams.
 *
 * The lease carries its OWN live admission token via `run(fn)` so iterator `next()` and `return()`
 * cleanup (e.g. `host.setState()` in `finally`) re-enter `withAgentStateAccess` cleanly instead of
 * deadlocking against an active exclusive hold (R7 Major #1).
 */
export function acquireAgentStateLease(
  agentDir: string,
  onCancel?: () => void,
): { release: () => void; run: <T>(fn: () => T) => T } {
  const key = path.resolve(agentDir);
  const existingScope = accessScope.getStore();
  const inheritedTokens = existingScope?.get(key) ?? [];
  const liveAncestors = inheritedTokens.filter((t) => activeAccessTokens.has(t));
  const token = Symbol(`lease:${key}`);
  activeAccessTokens.add(token);
  const leaseScope = new Map(existingScope);
  leaseScope.set(key, [...liveAncestors, token]);

  activeAccessOps.set(key, (activeAccessOps.get(key) ?? 0) + 1);
  if (onCancel) {
    let set = cancelableLeases.get(key);
    if (!set) {
      set = new Set();
      cancelableLeases.set(key, set);
    }
    set.add(onCancel);
  }
  let released = false;
  if (onCancel && migrationHeld.has(key)) {
    queueMicrotask(() => {
      if (!released) {
        try {
          onCancel();
        } catch {
          // best effort cancel
        }
      }
    });
  }
  return {
    run<T>(fn: () => T): T {
      return accessScope.run(leaseScope, fn);
    },
    release() {
      if (released) return;
      released = true;
      activeAccessTokens.delete(token);
      if (onCancel) {
        const set = cancelableLeases.get(key);
        if (set) {
          set.delete(onCancel);
          if (set.size === 0) cancelableLeases.delete(key);
        }
      }
      decrementAccessOps(key);
    },
  };
}

/** Per-Agent FIFO lock serializing plugin install/uninstall ownership checks and mutations (R7 Major #10). */
const pluginMutationQueues = new Map<string, Promise<unknown>>();
const pluginMutationScope = new AsyncLocalStorage<ReadonlySet<string>>();

export async function withAgentPluginLock<T>(agentDir: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(agentDir);
  const held = pluginMutationScope.getStore();
  if (held?.has(key)) return fn();
  const prior = pluginMutationQueues.get(key) ?? Promise.resolve();
  const nextScope = new Set(held);
  nextScope.add(key);
  const wrapped = () => pluginMutationScope.run(nextScope, fn);
  const run = prior.then(wrapped, wrapped);
  const tail = run.then(
    () => {
      if (pluginMutationQueues.get(key) === tail) pluginMutationQueues.delete(key);
    },
    () => {
      if (pluginMutationQueues.get(key) === tail) pluginMutationQueues.delete(key);
    },
  );
  pluginMutationQueues.set(key, tail);
  return run;
}

/**
 * Single shared per-(agentDir, workbenchId) FIFO queue unifying WorkbenchService loads/reloads/
 * rollbacks/deletes AND plugin installs/uninstalls in exact arrival order (R8 Server Major #13).
 */
const sharedWorkbenchQueues = new Map<string, Promise<unknown>>();
const sharedWorkbenchScope = new AsyncLocalStorage<ReadonlySet<string>>();
const sharedWorkbenchIdleHooks = new Map<string, Set<() => void>>();

export function hasWorkbenchSlot(agentDir: string, workbenchId: string): boolean {
  return sharedWorkbenchQueues.has(`${path.resolve(agentDir)}\0${workbenchId}`);
}

export async function drainAgentWorkbenchSlots(agentDir: string): Promise<void> {
  const prefix = `${path.resolve(agentDir)}\0`;
  while (true) {
    const active = [...sharedWorkbenchQueues]
      .filter(([k]) => k.startsWith(prefix))
      .map(([, p]) => p);
    if (active.length === 0) return;
    await Promise.allSettled(active);
  }
}

export async function withWorkbenchSlot<T>(
  agentDir: string,
  workbenchId: string,
  fn: () => Promise<T>,
  onIdle?: () => void,
): Promise<T> {
  const slotKey = `${path.resolve(agentDir)}\0${workbenchId}`;
  const held = sharedWorkbenchScope.getStore();
  if (held?.has(slotKey)) return fn();
  if (onIdle) {
    let hooks = sharedWorkbenchIdleHooks.get(slotKey);
    if (!hooks) {
      hooks = new Set();
      sharedWorkbenchIdleHooks.set(slotKey, hooks);
    }
    hooks.add(onIdle);
  }
  const prior = sharedWorkbenchQueues.get(slotKey) ?? Promise.resolve();
  const nextScope = new Set(held);
  nextScope.add(slotKey);
  const wrapped = () => sharedWorkbenchScope.run(nextScope, fn);
  const run = prior.then(wrapped, wrapped);
  const onDone = () => {
    if (sharedWorkbenchQueues.get(slotKey) === tail) {
      sharedWorkbenchQueues.delete(slotKey);
      const hooks = sharedWorkbenchIdleHooks.get(slotKey);
      if (hooks) {
        sharedWorkbenchIdleHooks.delete(slotKey);
        for (const cb of hooks) {
          try {
            cb();
          } catch {
            // ignore idle cleanup error
          }
        }
      }
    }
  };
  const tail = run.then(onDone, onDone);
  sharedWorkbenchQueues.set(slotKey, tail);
  return run;
}

/** Re-entrant AsyncLocalStorage tracking which journal dirs THIS process already holds an OS kernel lock on. */
const migrationLockScope = new AsyncLocalStorage<ReadonlySet<string>>();

/**
 * OS-kernel-enforced cross-process exclusive lock backed by Node's built-in `node:sqlite`
 * (`BEGIN EXCLUSIVE` with `timeout: 0`, POSIX fcntl / Windows LockFileEx).
 * Automatically released by the OS kernel on crash/SIGKILL — zero stale locks, zero PID/timeout
 * stealing, zero unlink races (R8 Server Major #4).
 */
const MIGRATION_LOCK_WAIT_MS = 30_000;
const MIGRATION_LOCK_POLL_MS = 25;

export async function withCrossProcessMigrationLock<T>(
  journal: string,
  fn: () => Promise<T>,
): Promise<T> {
  const key = path.resolve(journal);
  const held = migrationLockScope.getStore();
  if (held?.has(key)) return fn();

  await fs.mkdir(journal, { recursive: true });
  const lockPath = path.join(journal, ".migration-lock.sqlite");
  const deadline = Date.now() + MIGRATION_LOCK_WAIT_MS;
  while (true) {
    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(lockPath, { timeout: 0 });
      db.exec("BEGIN EXCLUSIVE");
    } catch (err) {
      try {
        db?.close();
      } catch {
        // ignore
      }
      const errcode = (err as { errcode?: unknown }).errcode;
      // SQLITE_BUSY (5) / SQLITE_LOCKED (6): another live process holds the OS kernel lock.
      if (errcode === 5 || errcode === 6) {
        if (Date.now() >= deadline) {
          throw new Error(`timed out waiting for cross-process migration lock on ${journal}`);
        }
        await new Promise((r) => setTimeout(r, MIGRATION_LOCK_POLL_MS));
        continue;
      }
      throw err;
    }
    try {
      const nextHeld = new Set(held);
      nextHeld.add(key);
      try {
        return await migrationLockScope.run(nextHeld, fn);
      } finally {
        try {
          db.exec("COMMIT");
        } catch {
          try {
            db.exec("ROLLBACK");
          } catch {
            // ignore
          }
        }
      }
    } finally {
      db.close();
    }
  }
}

/** Acquires multiple per-workbench FIFO slots in canonical sorted order so concurrent callers never deadlock. */
export async function withWorkbenchSlots<T>(
  agentDir: string,
  workbenchIds: readonly string[],
  fn: () => Promise<T>,
): Promise<T> {
  const sorted = [...new Set(workbenchIds)].sort((a, b) => a.localeCompare(b));
  const acquire = (idx: number): Promise<T> => {
    if (idx >= sorted.length) return fn();
    return withWorkbenchSlot(agentDir, sorted[idx]!, () => acquire(idx + 1));
  };
  return acquire(0);
}

/**
 * Admits any Agent State / workbench filesystem operation (service ops, ZIP archive upload/export,
 * plugin install/update/uninstall, migration) under the shared per-Agent hold gate.
 *
 * Retains ALL live ancestor tokens per `agentDir` so an inner child that exits before an outer
 * ancestor awaits its continuation can never hide the live ancestor and deadlock the hold (R6 #4).
 */
export async function withAgentStateAccess<T>(agentDir: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(agentDir);
  const existingScope = accessScope.getStore();
  const inheritedTokens = existingScope?.get(key) ?? [];
  const liveAncestors = inheritedTokens.filter((t) => activeAccessTokens.has(t));
  if (liveAncestors.length === 0) {
    for (let h = migrationHeld.get(key); h; h = migrationHeld.get(key)) await h;
  }
  const token = Symbol(key);
  activeAccessTokens.add(token);
  activeAccessOps.set(key, (activeAccessOps.get(key) ?? 0) + 1);
  const nextScope = new Map(existingScope);
  nextScope.set(key, [...liveAncestors, token]);
  try {
    return await accessScope.run(nextScope, fn);
  } finally {
    activeAccessTokens.delete(token);
    decrementAccessOps(key);
  }
}

/** Waits until all admitted `withAgentStateAccess` operations, stream leases, and migrations settle. */
export async function drainAgentStateAccess(agentDir: string): Promise<void> {
  const key = path.resolve(agentDir);
  const toCancel = cancelableLeases.get(key);
  if (toCancel) {
    for (const cancel of [...toCancel]) {
      try {
        cancel();
      } catch {
        // ignore individual cancel errors
      }
    }
  }
  while (true) {
    const active = running.get(key);
    const opsCount = activeAccessOps.get(key) ?? 0;
    if (!active && opsCount === 0) return;
    const waiters: Array<Promise<unknown>> = [];
    if (active) waiters.push(active);
    if (opsCount > 0) {
      waiters.push(
        new Promise<void>((resolve) => {
          let list = accessDrainWaiters.get(key);
          if (!list) {
            list = [];
            accessDrainWaiters.set(key, list);
          }
          list.push(resolve);
        }),
      );
    }
    await Promise.allSettled(waiters);
  }
}

/**
 * Prevents `migrateWorkbenches`, workbench service ops, ZIP uploads/exports, and plugin
 * install/update/uninstall on `agentDir` from starting while `work` runs (e.g. an Agent State
 * archive swap or Agent deletion) and cancels/drains all already-running operations first.
 */
export async function whileAgentMigrationHeld<T>(
  agentDir: string,
  work: () => Promise<T>,
): Promise<T> {
  const key = path.resolve(agentDir);
  for (let h = migrationHeld.get(key); h; h = migrationHeld.get(key)) await h;
  let release!: () => void;
  migrationHeld.set(key, new Promise<void>((r) => (release = r)));
  try {
    await drainAgentStateAccess(agentDir);
    return await work();
  } finally {
    migrationHeld.delete(key);
    release();
  }
}

/**
 * Every one-time step an Agent's workbenches need, in order: the Workflow conversion, then the
 * move into Agent State (./migrate-state.ts). Any caller may await it before touching the
 * workbenches, concurrently with others.
 */
export async function migrateWorkbenches(
  agentDir: string,
  engine?: GitEngine | (() => GitEngine),
): Promise<void> {
  return withAgentStateAccess(agentDir, async () => {
    const key = path.resolve(agentDir);
    const inFlight = running.get(key);
    if (inFlight) return inFlight;
    const run = (async () => {
      // Acquire the OS-kernel cross-process migration lock BEFORE BOTH convertWorkflows and
      // migrateWorkbenchesIntoState whenever any legacy work exists (R8 Server Major #4).
      const journal = path.join(agentDir, ".workbench-migration");
      let oldWbStat: import("node:fs").Stats | null;
      try {
        oldWbStat = await fs.lstat(path.join(agentDir, "workbenches"));
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "ENOENT" || code === "ENOTDIR") {
          oldWbStat = null;
        } else {
          throw err;
        }
      }
      const needsWork =
        (await exists(path.join(agentDir, "workflows"))) ||
        (await exists(path.join(agentDir, "workflows-history"))) ||
        (await exists(path.join(journal, "ready"))) ||
        (await exists(path.join(journal, "pending-history"))) ||
        (await exists(path.join(journal, "link-pending"))) ||
        (oldWbStat !== null && !oldWbStat.isSymbolicLink());
      if (!needsWork) {
        if (oldWbStat?.isSymbolicLink()) {
          await fs.mkdir(path.join(agentDir, "agent_state", "workbenches"), { recursive: true });
        }
        await fs
          .rm(path.join(journal, CONVERSION_SETTLE_MARKER), { force: true })
          .catch(() => undefined);
        return;
      }
      await withCrossProcessMigrationLock(journal, async () => {
        // Persist and consume per-entry settle exemptions ONLY for entries actually converted
        // from workflows so unrelated newly created directories are never exempted (R6 Minor #17).
        const convertedEntries = await convertWorkflows(agentDir);
        const markerPath = path.join(journal, CONVERSION_SETTLE_MARKER);
        const persistedEntries = await readConvertedSettleEntries(markerPath);
        for (const name of convertedEntries) persistedEntries.add(name);
        await migrateWorkbenchesIntoState(agentDir, {
          settledEntries: persistedEntries,
          engine,
        });
      });
    })().finally(() => running.delete(key));
    running.set(key, run);
    return run;
  });
}

/** Returns the exact entry names published under `workbenches/` by this conversion (empty if none). */
export async function convertWorkflows(agentDir: string): Promise<string[]> {
  const journal = path.join(agentDir, ".workbench-migration");
  if (await exists(path.join(journal, "complete"))) return [];
  const ready = path.join(journal, "ready");
  if (!(await exists(ready))) {
    if (!(await Promise.all(pairs.map(([old]) => exists(path.join(agentDir, old))))).some(Boolean))
      return [];
    // Never merge an independently created Workbench into a converted Workflow with the same id.
    for (const [, current] of pairs) {
      if (await exists(path.join(agentDir, current)))
        throw new Error(
          `Cannot migrate: ${current} already exists in ${agentDir}. Move it aside before retrying; the Workflow files are unchanged.`,
        );
    }
    // Only this conversion's own leftovers: the journal also keeps later steps' backups.
    await fs.rm(path.join(journal, "staged"), { recursive: true, force: true });
    await fs.mkdir(path.join(journal, "staged"), { recursive: true });
    for (const [old, current] of pairs) {
      const source = path.join(agentDir, old);
      let sourceStat: import("node:fs").Stats;
      try {
        sourceStat = await fs.lstat(source);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw e;
      }
      if (sourceStat.isSymbolicLink() || !sourceStat.isDirectory()) {
        throw new Error(
          `Cannot migrate: ${source} is a symbolic link or not a real directory. Replace it with a real directory before retrying; the original files are unchanged.`,
        );
      }
      const target = path.join(journal, "staged", current);
      await fs.cp(source, target, { recursive: true });
      await convertTree(target);
      if (current === "workbenches-history") await convertHistory(target);
    }
    await fs.writeFile(ready, "1\n");
  }
  await fs.mkdir(path.join(journal, "backup"), { recursive: true });
  for (const [old, current] of pairs) {
    const source = path.join(agentDir, old);
    const backup = path.join(journal, "backup", old);
    const staged = path.join(journal, "staged", current);
    const target = path.join(agentDir, current);
    if (await exists(source)) {
      if (await exists(backup)) throw new Error(`Migration backup already exists: ${backup}`);
      await fs.rename(source, backup);
    }
    if (await exists(staged)) {
      if (await exists(target)) throw new Error(`Migration destination already exists: ${target}`);
      await fs.rename(staged, target);
    }
  }
  const convertedNames = await fs
    .readdir(path.join(agentDir, "workbenches"))
    .catch(() => [] as string[]);
  if (convertedNames.length > 0) {
    await fs.writeFile(
      path.join(journal, CONVERSION_SETTLE_MARKER),
      JSON.stringify({ entries: convertedNames.sort() }) + "\n",
    );
  }
  await fs.writeFile(path.join(journal, "complete"), "1\n");
  return convertedNames;
}

/**
 * Moves an Agent's workbenches from where they were kept before Agent State into it, with the
 * versions recorded there, and then leaves a link in the old place.
 *
 *   <agentDir>/workbenches/<id>/                → <agentDir>/agent_state/workbenches/<id>/: `state.json`
 *                                                 and the server's dot entries travel as they are
 *   <agentDir>/workbenches-history/<id>/<rev>/  → the id's versions as commits (./repo.ts), oldest first
 *                                                 and dated with each one's `savedAt`
 *   <agentDir>/workbenches-history/<id>/        → <agentDir>/.workbench-migration/backup/workbenches-history/<id>/
 *   <agentDir>/workbenches/<anything else>      → <agentDir>/.workbench-migration/backup/workbenches/<name>
 *   <agentDir>/workbenches                      → once emptied, a directory link to `agent_state/workbenches`
 *                                                 (a junction on Windows, a symlink elsewhere)
 *
 * The backup keeps what it is given for recovery; nothing reads or deletes it.
 *
 * Every access looks at the old place with one lstat: absent or a link, there is nothing to do.
 * The link is what an Agent following an installed copy of the `penguin-plugin` Skill from before
 * Agent State writes through, so its files land in the new place; while it stands, its target is
 * kept in existence (an Agent State import can swap in one without workbenches).
 *
 * While the old place is still a real directory, an entry is handled once it has settled, so
 * what an Agent is still writing is left alone: a workbench (a folder with a `package.json`)
 * when none of its source files changed for SETTLE_MS, anything else when nothing in it did.
 * Then a workbench whose id is free in Agent State, compared without case or Unicode form so
 * the State still copies onto a case-folding disk, moves in; one whose id is taken stays where
 * it is, reported once per process; and anything else (a file such as `.DS_Store`, an invalid
 * name, a folder without a `package.json`) goes to the backup, so it never keeps the link from
 * being made. Only the old copies are committed: the folder itself is recorded by its first load
 * that succeeds, like any edit. A folder moves only after its versions are committed, so a run
 * cut short is finished by the next one, which commits no version twice. Importing the versions
 * is best effort, the move is not: a version that cannot be read, or a repository that cannot
 * be written, is logged and skipped, and its copy is kept with the others.
 *
 * Compatibility owner: the Workbench maintainers. Keep this, and the link it leaves, until the
 * next major version (1.0); it is not removed with the Workflow conversion at 0.3.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { GitEngine } from "@prismshadow/penguin-core/plugin";
import { AgentStateRepo, agentStateRepoDir } from "./repo.js";
import { isWorkbenchId, readFolder, readLoadedSource, type WorkbenchFolder } from "./store.js";

/** How long an entry must have been left alone before it is moved. */
export const SETTLE_MS = 10 * 60 * 1000;
/** A recorded revision names a directory of the history; nothing else may be joined onto it. */
const REVISION = /^[a-f0-9]{12}$/;
/** What this process has already reported, so a state that lasts is logged once. */
const reported = new Set<string>();

export interface StateMigrationOptions {
  /** Where what could not be moved, linked or imported is reported. */
  log?: (line: string) => void;
  /** The old folders were just written by the server itself, so none needs to settle. */
  settled?: boolean;
  /** Specific converted entry names exempted from the settle wait (R6 Minor #17). */
  settledEntries?: ReadonlySet<string>;
  /** The deployment's Agent State engine, which records the imported versions (./repo.ts). */
  engine?: GitEngine | (() => GitEngine);
}

/** One version a `versions.json` lists, readable, with the time it was recorded. */
interface OldVersion {
  folder: WorkbenchFolder;
  at: Date;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const codeOf = (err: unknown) => (err as NodeJS.ErrnoException).code;
/** Two names one case-folding, normalising disk would hold as one. */
const folded = (name: string) => name.normalize("NFC").toLowerCase();

const exists = (file: string) =>
  fs.lstat(file).then(
    () => true,
    (err) => {
      if (codeOf(err) === "ENOENT") return false;
      throw err;
    },
  );

/** Picks an unused backup path inside `dir` for `source` without renaming yet (R5 Major #29). */
async function chooseBackupDest(source: string, dir: string): Promise<string> {
  await fs.mkdir(dir, { recursive: true });
  const name = path.basename(source);
  let dest = path.join(dir, name);
  for (let n = 1; await exists(dest); n++) dest = path.join(dir, `${name}.${n}`);
  return dest;
}

/** Moves `source` into `dir` under its own name, or a numbered one when that is taken there. */
async function backUp(source: string, dir: string): Promise<string> {
  const dest = await chooseBackupDest(source, dir);
  await fs.rename(source, dest);
  return dest;
}

const LINK_PENDING_FILE = "link-pending";
const PENDING_HISTORY_DIR = "pending-history";
const CONVERSION_SETTLE_MARKER = "settled-from-conversion";

interface PendingHistoryJournal {
  source: string;
  backup: string;
  phase: "pending" | "replaying" | "restoring";
  priorTree: string | null;
  replayTree: string | null;
  legacyPlaintext?: boolean;
}

async function fsyncDir(dirPath: string): Promise<void> {
  if (process.platform === "win32") return;
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(dirPath, "r");
    await fh.sync();
  } catch (err) {
    const code = codeOf(err);
    if (code !== "EINVAL" && code !== "EBADF" && code !== "EPERM" && code !== "EISDIR") {
      throw err;
    }
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

async function statExistsStrict(filePath: string): Promise<boolean> {
  try {
    await fs.lstat(filePath);
    return true;
  } catch (err) {
    const code = codeOf(err);
    if (code === "ENOENT" || code === "ENOTDIR") return false;
    throw err;
  }
}

/**
 * Durably writes `data` to `markerPath` (`fsync` file + atomic publish + `fsync` parent dir)
 * BEFORE any dependent filesystem rename so power loss cannot leave orphaned moves without a
 * journal (R7 Major #7). When `exclusive: true`, publishes via hardlink (`EEXIST` if another
 * process already claimed the journal, R7 Major #4).
 */
async function writePendingJournal(
  pendingDir: string,
  id: string,
  markerPath: string,
  data: PendingHistoryJournal,
  opts: { exclusive?: boolean } = {},
): Promise<void> {
  await fs.mkdir(pendingDir, { recursive: true });
  const payload = `${JSON.stringify(data)}\n`;
  const tmpMarker = path.join(
    pendingDir,
    `.${id}.penguin-tmp-${process.pid}-${Date.now()}-${randomBytes(4).toString("hex")}`,
  );
  let fh: fs.FileHandle | null = null;
  try {
    fh = await fs.open(tmpMarker, "wx");
    await fh.writeFile(payload, "utf8");
    await fh.sync();
    await fh.close();
    fh = null;
    if (opts.exclusive) {
      try {
        await fs.link(tmpMarker, markerPath);
        await fs.unlink(tmpMarker).catch(() => undefined);
      } catch (err) {
        const code = codeOf(err);
        if (code === "EEXIST") throw err;
        // Fallback when hardlinks are unsupported on exotic filesystems: O_EXCL direct write.
        if (code === "EPERM" || code === "EXDEV" || code === "ENOTSUP" || code === "ENOSYS") {
          const direct = await fs.open(markerPath, "wx");
          try {
            await direct.writeFile(payload, "utf8");
            await direct.sync();
          } finally {
            await direct.close();
          }
          await fs.unlink(tmpMarker).catch(() => undefined);
        } else {
          throw err;
        }
      }
    } else {
      await fs.rename(tmpMarker, markerPath);
    }
    await fsyncDir(pendingDir);
  } catch (err) {
    if (fh !== null) await fh.close().catch(() => undefined);
    await fs.unlink(tmpMarker).catch(() => undefined);
    throw err;
  }
}

const MIGRATION_LOCK_STALE_MS = 120_000;

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return codeOf(err) !== "ESRCH";
  }
}

/**
 * Cross-process lockfile serializing `migrateWorkbenchesIntoState` per Agent directory so two
 * server processes cannot race on moves or delete each other's migration journals (R7 Major #4).
 */
async function withCrossProcessMigrationLock<T>(
  journal: string,
  fn: () => Promise<T>,
): Promise<T | null> {
  await fs.mkdir(journal, { recursive: true });
  const lockPath = path.join(journal, ".state-migrate.lock");
  const token = `${process.pid}-${Date.now()}-${randomBytes(4).toString("hex")}`;
  const content = `${JSON.stringify({ pid: process.pid, host: os.hostname(), at: Date.now(), token })}\n`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let fh: fs.FileHandle | null = null;
    try {
      fh = await fs.open(lockPath, "wx");
      await fh.writeFile(content, "utf8");
      await fh.sync();
      await fh.close();
      fh = null;
      await fsyncDir(journal);
      try {
        return await fn();
      } finally {
        const cur = await fs.readFile(lockPath, "utf8").catch(() => "");
        if (cur.includes(`"token":"${token}"`)) {
          await fs.unlink(lockPath).catch(() => undefined);
        }
      }
    } catch (err) {
      if (fh !== null) await fh.close().catch(() => undefined);
      if (codeOf(err) !== "EEXIST") throw err;
      const raw = await fs.readFile(lockPath, "utf8").catch(() => "");
      let stale = false;
      try {
        const parsed = JSON.parse(raw) as { pid?: unknown; host?: unknown; at?: unknown };
        const age =
          typeof parsed.at === "number" ? Date.now() - parsed.at : Number.POSITIVE_INFINITY;
        if (age > MIGRATION_LOCK_STALE_MS) {
          stale = true;
        } else if (
          parsed.host === os.hostname() &&
          typeof parsed.pid === "number" &&
          !isPidAlive(parsed.pid)
        ) {
          stale = true;
        }
      } catch {
        const st = await fs.lstat(lockPath).catch(() => null);
        if (st !== null && Date.now() - st.mtimeMs > 5_000) stale = true;
      }
      if (stale && attempt === 0) {
        await fs.unlink(lockPath).catch(() => undefined);
        continue;
      }
      // Another live process currently owns migration for this Agent; skip without touching its journals.
      return null;
    }
  }
  return null;
}

function parsePendingJournal(raw: string): PendingHistoryJournal | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) {
    try {
      const obj = JSON.parse(trimmed) as Partial<PendingHistoryJournal>;
      if (
        typeof obj.source === "string" &&
        typeof obj.backup === "string" &&
        (obj.phase === "pending" || obj.phase === "replaying" || obj.phase === "restoring")
      ) {
        return {
          source: obj.source,
          backup: obj.backup,
          phase: obj.phase,
          priorTree: typeof obj.priorTree === "string" ? obj.priorTree : null,
          replayTree: typeof obj.replayTree === "string" ? obj.replayTree : null,
        };
      }
    } catch {
      return null;
    }
    return null;
  }
  return {
    source: trimmed,
    backup: trimmed,
    phase: "pending",
    priorTree: null,
    replayTree: null,
    legacyPlaintext: true,
  };
}

/**
 * For a legacy plaintext marker whose original source is gone, locate an unambiguous single backup
 * under `journal/backup/workbenches-history` matching `id`, `id.<n>`, or `id-<n>` (R6 Minor #18).
 */
async function resolveLegacyPlaintextBackup(
  journal: string,
  id: string,
): Promise<
  { status: "found"; path: string } | { status: "missing" } | { status: "ambiguous"; count: number }
> {
  const backupBase = path.join(journal, "backup", "workbenches-history");
  let names: string[];
  try {
    names = await fs.readdir(backupBase);
  } catch {
    return { status: "missing" };
  }
  const re = new RegExp(`^${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[.-]\\d+)?$`);
  const matches = names.filter((n) => re.test(n)).sort();
  if (matches.length === 0) return { status: "missing" };
  if (matches.length === 1) return { status: "found", path: path.join(backupBase, matches[0]!) };
  return { status: "ambiguous", count: matches.length };
}

async function createCompatibilityLink(
  old: string,
  target: string,
  linkPending: string,
  once: (key: string, line: string) => void,
): Promise<void> {
  await fs.mkdir(target, { recursive: true });
  try {
    // A junction needs no privilege on Windows and takes an absolute target; elsewhere a
    // relative one keeps the link valid wherever the data root is moved.
    if (process.platform === "win32") await fs.symlink(target, old, "junction");
    else await fs.symlink(path.join("agent_state", "workbenches"), old, "dir");
    await fs.rm(linkPending, { force: true }).catch(() => undefined);
  } catch (err) {
    if (codeOf(err) === "EEXIST") {
      const existing = await fs.lstat(old).catch(() => null);
      if (existing?.isSymbolicLink()) {
        await fs.rm(linkPending, { force: true }).catch(() => undefined);
      }
      return;
    }
    await fs.mkdir(old, { recursive: true }).catch(() => undefined);
    once(`link:${old}`, `[workbenches] ${old} not linked to ${target}: ${messageOf(err)}`);
  }
}

/**
 * Keeps the old place's link leading somewhere: while `<agentDir>/workbenches` is a link, its
 * target exists. Also repairs a compatibility link interrupted between `rmdir` and `symlink`.
 * For whatever replaces `agent_state/` wholesale.
 */
export async function ensureWorkbenchLinkTarget(agentDir: string): Promise<void> {
  const old = path.join(agentDir, "workbenches");
  const target = path.join(agentDir, "agent_state", "workbenches");
  const linkPending = path.join(agentDir, ".workbench-migration", LINK_PENDING_FILE);
  const kind = await fs.lstat(old).catch(() => null);
  if (kind?.isSymbolicLink()) {
    await fs.mkdir(target, { recursive: true });
    await fs.rm(linkPending, { force: true }).catch(() => undefined);
    return;
  }
  if (kind === null && (await exists(linkPending))) {
    await createCompatibilityLink(old, target, linkPending, () => undefined);
  }
}

/**
 * Retries importing backed-up legacy history recorded in `.workbench-migration/pending-history/`
 * when the Git engine was temporarily unready or failed during the live workbench move (Major #6).
 */
async function retryPendingHistoryImports(
  agentDir: string,
  target: string,
  journal: string,
  opts: StateMigrationOptions,
  log: (line: string) => void,
): Promise<void> {
  const pendingDir = path.join(journal, PENDING_HISTORY_DIR);
  const stat = await fs.lstat(pendingDir).catch(() => null);
  if (!stat || !stat.isDirectory()) return;

  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(pendingDir, { withFileTypes: true });
  } catch {
    return;
  }
  if (entries.length === 0) {
    await fs.rmdir(pendingDir).catch(() => undefined);
    return;
  }

  let repo: AgentStateRepo | null = null;
  let engineErr: unknown = null;
  try {
    const resolvedEngine =
      opts.engine === undefined
        ? undefined
        : typeof opts.engine === "function"
          ? opts.engine()
          : opts.engine;
    if (resolvedEngine !== undefined) {
      repo = new AgentStateRepo({
        gitdir: agentStateRepoDir(agentDir),
        now: () => new Date(),
        log: (line) => log(`[workbenches] ${line}`),
        engine: resolvedEngine,
      });
    } else {
      engineErr = new Error("no Agent State engine provided");
    }
  } catch (err) {
    engineErr = err;
  }

  const resolvedAgent = path.resolve(agentDir);
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !isWorkbenchId(entry.name)) continue;
    const id = entry.name;
    const markerPath = path.join(pendingDir, id);
    // A deleted workbench lists no history: clear the pending marker ONLY on confirmed ENOENT,
    // never on a transient EACCES/EMFILE stat error (R7 Major #6).
    let targetPresent: boolean;
    try {
      targetPresent = await statExistsStrict(path.join(target, id));
    } catch {
      continue;
    }
    if (!targetPresent) {
      await fs.rm(markerPath, { force: true }).catch(() => undefined);
      continue;
    }
    let state: PendingHistoryJournal | null;
    try {
      state = parsePendingJournal(await fs.readFile(markerPath, "utf8"));
    } catch {
      continue;
    }
    if (state === null) {
      await fs.rm(markerPath, { force: true }).catch(() => undefined);
      continue;
    }
    // Check the exact journaled backup destination first, then the original source path (never
    // blindly falling back to an older canonical backup when a numbered dest was chosen).
    const candidates = [state.backup, state.source]
      .map((relPath) => path.resolve(agentDir, relPath))
      .filter((abs) => abs.startsWith(`${resolvedAgent}${path.sep}`));
    let resolvedSource: string | null = null;
    let candidateStatFailed = false;
    for (const cand of candidates) {
      try {
        if (await statExistsStrict(cand)) {
          resolvedSource = cand;
          break;
        }
      } catch {
        candidateStatFailed = true;
        break;
      }
    }
    if (candidateStatFailed) continue;
    if (resolvedSource === null && state.legacyPlaintext) {
      const legacy = await resolveLegacyPlaintextBackup(journal, id);
      if (legacy.status === "found") {
        resolvedSource = legacy.path;
      } else if (legacy.status === "ambiguous") {
        const key = `pending-ambiguous:${markerPath}`;
        if (!reported.has(key)) {
          reported.add(key);
          log(
            `[workbenches] ${id}: legacy pending marker retained (${legacy.count} ambiguous backups in journal)`,
          );
        }
        continue;
      }
    }
    if (resolvedSource === null && state.phase !== "restoring") {
      await fs.rm(markerPath, { force: true }).catch(() => undefined);
      continue;
    }
    if (repo === null) {
      const key = `pending-engine:${markerPath}`;
      if (!reported.has(key)) {
        reported.add(key);
        log(`[workbenches] ${id}: old versions not imported: ${messageOf(engineErr)}`);
      }
      continue;
    }
    try {
      const rel = `workbenches/${id}`;
      // Preserve the resolved legacy backup path whenever upgrading a plaintext marker so a
      // restart mid-replay still knows where the numbered backup lives (R7 Major #5).
      const durableBackup =
        resolvedSource !== null ? path.relative(agentDir, resolvedSource) : state.backup;
      // Phase 1: capture & journal exact prior subtree OID BEFORE any legacy replay write (R6 #12 & #13).
      if (state.phase === "pending") {
        const prior = await repo.headSubtreeInfo(rel);
        state = {
          source: state.source,
          backup: durableBackup,
          phase: "replaying",
          priorTree: prior?.tree ?? null,
          replayTree: null,
        };
        await writePendingJournal(pendingDir, id, markerPath, state);
      }
      // Phase 2: replay legacy versions while pending marker blocks competing live commits to `rel`.
      // Record ONLY the exact subtree OID published by OUR OWN last successful CAS (never re-reading
      // HEAD after replay, which could adopt a concurrent writer's tree — R7 Major #3).
      if (state.phase === "replaying") {
        if (resolvedSource !== null) {
          await importVersions(repo, id, resolvedSource, log, async (committedTree) => {
            state = {
              ...state!,
              backup: durableBackup,
              replayTree: committedTree,
            };
            await writePendingJournal(pendingDir, id, markerPath, state);
          });
        }
        if (state.replayTree !== null) {
          state = {
            ...state,
            backup: durableBackup,
            phase: "restoring",
          };
          await writePendingJournal(pendingDir, id, markerPath, state);
        }
      }
      // Phase 3: restore the exact prior Git tree OID via tree graft ONLY if HEAD's subtree at `rel`
      // still equals the exact tree published by our own replay — never rewinding a concurrent writer (R7 Major #3).
      if (state.phase === "restoring" && state.priorTree !== null && state.replayTree !== null) {
        await repo.graftSubtree(
          rel,
          state.priorTree,
          `workbench ${id}: restore tip after legacy history import`,
          { expectedCurrentTree: state.replayTree },
        );
      }
    } catch (err) {
      const key = `pending-retry:${markerPath}:${messageOf(err)}`;
      if (!reported.has(key)) {
        reported.add(key);
        log(`[workbenches] ${id}: old versions not imported: ${messageOf(err)}`);
      }
      continue;
    }
    await fs.rm(markerPath, { force: true }).catch(() => undefined);
  }
  await fs.rmdir(pendingDir).catch(() => undefined);
}

export async function migrateWorkbenchesIntoState(
  agentDir: string,
  opts: StateMigrationOptions,
): Promise<void> {
  const old = path.join(agentDir, "workbenches");
  const target = path.join(agentDir, "agent_state", "workbenches");
  const journal = path.join(agentDir, ".workbench-migration");
  const backupDir = path.join(journal, "backup");
  const linkPending = path.join(journal, LINK_PENDING_FILE);
  const log = opts.log ?? ((line: string) => console.log(line));
  const once = (key: string, line: string) => {
    if (reported.has(key)) return;
    reported.add(key);
    log(line);
  };

  let fastKind: import("node:fs").Stats | null;
  try {
    fastKind = await fs.lstat(old);
  } catch (err) {
    if (codeOf(err) === "ENOENT") {
      fastKind = null;
    } else {
      throw err;
    }
  }
  const hasPendingWork =
    (await exists(path.join(journal, PENDING_HISTORY_DIR))) || (await exists(linkPending));
  if ((fastKind === null || fastKind.isSymbolicLink()) && !hasPendingWork) {
    if (fastKind?.isSymbolicLink()) {
      await fs.mkdir(target, { recursive: true });
    }
    await fs
      .rm(path.join(journal, CONVERSION_SETTLE_MARKER), { force: true })
      .catch(() => undefined);
    return;
  }

  await withCrossProcessMigrationLock(journal, async () => {
    let kind: import("node:fs").Stats | null;
    try {
      kind = await fs.lstat(old);
    } catch (err) {
      if (codeOf(err) === "ENOENT") {
        kind = null;
      } else {
        throw err;
      }
    }

    if (kind === null) {
      // Repair a compatibility link interrupted between `rmdir(old)` and `symlink` (Minor #11).
      if (await exists(linkPending)) {
        await createCompatibilityLink(old, target, linkPending, once);
      }
      await fs
        .rm(path.join(journal, CONVERSION_SETTLE_MARKER), { force: true })
        .catch(() => undefined);
      await retryPendingHistoryImports(agentDir, target, journal, opts, log);
      return;
    }
    if (kind.isSymbolicLink()) {
      await fs.mkdir(target, { recursive: true });
      await fs.rm(linkPending, { force: true }).catch(() => undefined);
      await fs
        .rm(path.join(journal, CONVERSION_SETTLE_MARKER), { force: true })
        .catch(() => undefined);
      await retryPendingHistoryImports(agentDir, target, journal, opts, log);
      return;
    }
    if (!kind.isDirectory()) {
      await retryPendingHistoryImports(agentDir, target, journal, opts, log);
      return;
    }
    const taken = new Set(
      (await fs.readdir(target).catch(() => [] as string[])).map((name) => folded(name)),
    );
    const ready: WorkbenchFolder[] = [];
    const others: string[] = [];
    for (const entry of (await fs.readdir(old, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const dir = path.join(old, entry.name);
      let folder: WorkbenchFolder | null = null;
      if (entry.isDirectory() && isWorkbenchId(entry.name)) {
        try {
          folder = await readFolder(dir, entry.name);
        } catch {
          continue;
        }
      }
      if (folder !== null && taken.has(folded(entry.name))) {
        once(dir, `[workbenches] ${dir} left in place: its id is taken in agent_state/workbenches`);
        continue;
      }
      // Still being written: a later access looks again. Exempt ONLY explicitly converted entries (R6 #17).
      const entryExempt = opts.settled === true || opts.settledEntries?.has(entry.name) === true;
      if (!entryExempt && !(await (folder ? sourceSettled(folder) : entrySettled(dir)))) continue;
      if (folder === null) {
        others.push(dir);
        continue;
      }
      taken.add(folded(entry.name));
      ready.push(folder);
    }

    for (const other of others) {
      try {
        const kept = await backUp(other, path.join(backupDir, "workbenches"));
        log(`[workbenches] ${other} is not a workbench; kept in ${kept}`);
      } catch (err) {
        log(`[workbenches] ${other} not moved to the backup: ${messageOf(err)}`);
      }
    }
    const history = path.join(agentDir, "workbenches-history");
    if (ready.length > 0) {
      await fs.mkdir(target, { recursive: true });
      let repo: AgentStateRepo | null = null;
      let engineErr: unknown = null;
      try {
        const resolvedEngine =
          opts.engine === undefined
            ? undefined
            : typeof opts.engine === "function"
              ? opts.engine()
              : opts.engine;
        if (resolvedEngine !== undefined) {
          repo = new AgentStateRepo({
            gitdir: agentStateRepoDir(agentDir),
            now: () => new Date(),
            log: (line) => log(`[workbenches] ${line}`),
            engine: resolvedEngine,
          });
        } else {
          engineErr = new Error("no Agent State engine provided");
        }
      } catch (err) {
        engineErr = err;
      }
      const settledMarkerPath = path.join(journal, CONVERSION_SETTLE_MARKER);
      const remainingExempt = new Set(opts.settledEntries ?? []);
      const consumeExempt = async (name: string) => {
        if (!remainingExempt.delete(name)) return;
        if (remainingExempt.size === 0) {
          await fs.rm(settledMarkerPath, { force: true }).catch(() => undefined);
        } else {
          await fs
            .writeFile(
              settledMarkerPath,
              JSON.stringify({ entries: [...remainingExempt].sort() }) + "\n",
            )
            .catch(() => undefined);
        }
      };

      for (const folder of ready) {
        const copies = path.join(history, folder.id);
        const hasHistory = await exists(copies);
        const hasVersionsJson = hasHistory && (await exists(path.join(copies, "versions.json")));
        const pendingDir = path.join(journal, PENDING_HISTORY_DIR);
        const markerPath = path.join(pendingDir, folder.id);
        const historyBackupDir = path.join(backupDir, "workbenches-history");
        let chosenBackupDest: string | null = null;
        let wroteMarker = false;

        // Always durably write the journal BEFORE the very first move/replay write on the initial
        // path too so an interrupted import can never be captured as "prior" (R6 #12, R7 #4/#6/#7).
        if (hasVersionsJson) {
          try {
            chosenBackupDest = await chooseBackupDest(copies, historyBackupDir);
            const rel = `workbenches/${folder.id}`;
            // Only enter "replaying" when headSubtreeInfo actually succeeds; if the repo is unreadable
            // or transiently failing, journal "pending" so the workbench still moves while replay
            // retries capturing the real priorTree before making any commit (R7 Major #6).
            let phase: PendingHistoryJournal["phase"] = "pending";
            let priorTree: string | null = null;
            if (repo !== null) {
              try {
                const prior = await repo.headSubtreeInfo(rel);
                phase = "replaying";
                priorTree = prior?.tree ?? null;
              } catch {
                phase = "pending";
                priorTree = null;
              }
            }
            await writePendingJournal(
              pendingDir,
              folder.id,
              markerPath,
              {
                source: path.relative(agentDir, copies),
                backup: path.relative(agentDir, chosenBackupDest),
                phase,
                priorTree,
                replayTree: null,
              },
              { exclusive: true },
            );
            wroteMarker = true;
          } catch (err) {
            if (codeOf(err) !== "EEXIST") {
              log(
                `[workbenches] ${folder.dir} left in place: cannot record pending history marker: ${messageOf(err)}`,
              );
            }
            continue;
          }
        }

        try {
          await fs.rename(folder.dir, path.join(target, folder.id));
          await consumeExempt(folder.id);
        } catch (err) {
          // Never remove a journal if the move failed with ENOENT or target already exists (another
          // process may own that migration — R7 Major #4).
          if (
            wroteMarker &&
            codeOf(err) !== "ENOENT" &&
            !(await exists(path.join(target, folder.id)))
          ) {
            await fs.rm(markerPath, { force: true }).catch(() => undefined);
          }
          log(`[workbenches] ${folder.dir} not moved: ${messageOf(err)}`);
          continue;
        }

        if (!hasHistory) continue;
        try {
          if (chosenBackupDest !== null && !(await exists(chosenBackupDest))) {
            await fs.rename(copies, chosenBackupDest);
          } else {
            const nextDest = await chooseBackupDest(copies, historyBackupDir);
            if (wroteMarker) {
              const existingState = parsePendingJournal(
                await fs.readFile(markerPath, "utf8").catch(() => ""),
              );
              await writePendingJournal(pendingDir, folder.id, markerPath, {
                source: path.relative(agentDir, copies),
                backup: path.relative(agentDir, nextDest),
                phase: existingState?.phase ?? "pending",
                priorTree: existingState?.priorTree ?? null,
                replayTree: existingState?.replayTree ?? null,
              });
            }
            await fs.rename(copies, nextDest);
          }
        } catch (err) {
          log(`[workbenches] ${copies} kept in place: ${messageOf(err)}`);
        }
      }
      await fs.rmdir(history).catch(() => undefined);
    }
    await linkOldPlace(old, target, journal, linkPending, once);
    if ((await fs.lstat(old).catch(() => null))?.isSymbolicLink()) {
      await fs
        .rm(path.join(journal, CONVERSION_SETTLE_MARKER), { force: true })
        .catch(() => undefined);
    }
    await retryPendingHistoryImports(agentDir, target, journal, opts, log);
  });
}

/** Replaces the emptied old directory with a link to the new one; a real directory otherwise. */
async function linkOldPlace(
  old: string,
  target: string,
  journal: string,
  linkPending: string,
  once: (key: string, line: string) => void,
): Promise<void> {
  if (reported.has(`link:${old}`)) return;
  // Record link intent BEFORE removing `old` so an interruption between `rmdir` and `symlink`
  // is repaired on the next access instead of permanently omitting the link (Minor #11).
  await fs.mkdir(journal, { recursive: true });
  await fs.writeFile(linkPending, "1\n");
  try {
    // Fails while anything is left in it, which then waits for a later access.
    await fs.rmdir(old);
  } catch {
    await fs.rm(linkPending, { force: true }).catch(() => undefined);
    return;
  }
  await createCompatibilityLink(old, target, linkPending, once);
}

/**
 * Whether no source file of the workbench changed for SETTLE_MS. Its `state.json` and dot entries
 * are the server's own writes, not an Agent's, and do not count.
 */
async function sourceSettled(folder: WorkbenchFolder): Promise<boolean> {
  const since = Date.now() - SETTLE_MS;
  for (const rel of folder.files) {
    const stat = await fs.lstat(path.join(folder.dir, rel)).catch(() => null);
    if (stat === null || stat.mtimeMs > since) return false;
  }
  return true;
}

/** Whether nothing in `file` (itself, and everything under it) changed for SETTLE_MS. */
async function entrySettled(file: string): Promise<boolean> {
  const stat = await fs.lstat(file).catch(() => null);
  if (stat === null || stat.mtimeMs > Date.now() - SETTLE_MS) return false;
  if (!stat.isDirectory()) return true;
  for (const name of await fs.readdir(file).catch(() => [] as string[])) {
    if (!(await entrySettled(path.join(file, name)))) return false;
  }
  return true;
}

/**
 * Commits the workbench's old versions, oldest first. A workbench whose folder is gone has none
 * imported: a deleted workbench lists no history.
 */
async function importVersions(
  repo: AgentStateRepo,
  id: string,
  historyDir: string,
  log: (line: string) => void,
  onCommit?: (tree: string) => Promise<void>,
): Promise<number> {
  const rel = `workbenches/${id}`;
  const versions = await oldVersions(historyDir, id, log);
  if (versions.length === 0) return 0;
  // Deduplicate against the full recorded history rather than the 50-entry UI display cap (Minor #10).
  const recorded = new Set(
    (await repo.history(rel, { limit: 1_000_000, walk: 1_000_000 })).map((v) => v.revision),
  );
  let committed = 0;
  for (const version of versions) {
    if (recorded.has(version.folder.revision)) continue;
    const files = await readLoadedSource(version.folder);
    if (files === null) {
      log(`[workbenches] ${version.folder.dir} changed while it was read; not imported`);
      continue;
    }
    let publishedTree: string | null = null;
    const res = await repo.commitPath(rel, files, `workbench ${id} @${version.folder.revision}`, {
      at: version.at,
      allowDuringPendingReplay: true,
      onCommittedTree: (tree) => {
        publishedTree = tree;
      },
    });
    if (res.changed) {
      committed += 1;
      if (publishedTree !== null) {
        await onCommit?.(publishedTree);
      }
    }
    recorded.add(version.folder.revision);
  }
  return committed;
}

/**
 * The versions `versions.json` lists (newest first on disk), oldest first. An entry that is not
 * a recorded version — a revision that names no directory of it, an unreadable time, a copy
 * that is gone or is not a workbench — is reported and left out.
 */
async function oldVersions(
  dir: string,
  id: string,
  log: (line: string) => void,
): Promise<OldVersion[]> {
  let raw: string;
  try {
    raw = await fs.readFile(path.join(dir, "versions.json"), "utf8");
  } catch (err) {
    if (codeOf(err) === "ENOENT" || codeOf(err) === "ENOTDIR") return [];
    // Propagate transient I/O errors (EACCES/EMFILE/EIO) so replay retains the journal and retries (R7 Major #6).
    throw err;
  }
  let listed: unknown;
  try {
    listed = JSON.parse(raw);
  } catch (err) {
    log(`[workbenches] ${id}: versions.json not valid JSON: ${messageOf(err)}`);
    return [];
  }
  if (!Array.isArray(listed)) {
    log(`[workbenches] ${id}: versions.json is not a list`);
    return [];
  }
  const out: OldVersion[] = [];
  for (const entry of [...(listed as unknown[])].reverse()) {
    const { revision, savedAt } = (entry ?? {}) as { revision?: unknown; savedAt?: unknown };
    const at = new Date(typeof savedAt === "string" ? savedAt : Number.NaN);
    if (typeof revision !== "string" || !REVISION.test(revision) || Number.isNaN(at.getTime())) {
      log(`[workbenches] ${id}: a versions.json entry is not a recorded version; not imported`);
      continue;
    }
    const folder = await readFolder(path.join(dir, revision), id);
    if (folder === null) {
      log(`[workbenches] ${id}: version ${revision} has no readable copy; not imported`);
      continue;
    }
    out.push({ folder, at });
  }
  return out;
}

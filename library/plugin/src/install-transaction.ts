/**
 * An install as a transaction over the plugin prefix (05 「安装从不卡住 › 中途取消」): from a
 * snapshot taken before anything touches the prefix to its commit point. Cancelled or failed
 * before that point, the prefix is mirrored back to the snapshot (prefix-snapshot.ts), so it holds
 * no half-unpacked package, no partial `node_modules` and no stray archive, and an upgrade keeps
 * the version it replaced. Committed, the snapshot is dropped.
 *
 * Each transaction keeps its journal and snapshot under `<prefix>/.install/<run>/`. A server that
 * stops mid-install leaves one behind: the next start puts the prefix back from it before any
 * plugin loads ({@link recoverInterruptedInstalls}). A journal names the process that wrote it,
 * so a later generation of the same process (a hot swap) never mistakes a live install for an
 * interrupted one.
 *
 * The caller holds the prefix lock (install.ts withPrefixLock) from {@link beginInstallTransaction}
 * to the commit or the rollback.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { ensurePrefix, pluginsPrefix } from "./install.js";
import { restoreSnapshot, takeSnapshot, type RestoreReport } from "./prefix-snapshot.js";

/** `<prefix>/.install`: the transactions' journals and snapshots. */
export const INSTALL_DIR = ".install";

const SKIP: ReadonlySet<string> = new Set([INSTALL_DIR]);

/** This process, as its journals name it: one id for every bundled copy and hot-swapped generation. */
const PROCESS_KEY = Symbol.for("@prismshadow/penguin-library-plugin#install-process");
const processId: string = ((globalThis as { [PROCESS_KEY]?: string })[PROCESS_KEY] ??=
  randomUUID());

/**
 * Where a transaction stands, as its journal says: `snapshotting` (the prefix not touched yet, the
 * snapshot maybe incomplete), `open` (the install may have changed the prefix), `committed`.
 */
type JournalState = "snapshotting" | "open" | "committed";

interface Journal {
  run: string;
  process: string;
  state: JournalState;
  startedAt: string;
}

const journalFile = (dir: string) => path.join(dir, "journal.json");
const treeDir = (dir: string) => path.join(dir, "tree");

async function writeJournal(dir: string, journal: Journal): Promise<void> {
  const file = journalFile(dir);
  const temp = `${file}.${randomUUID()}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(journal)}\n`);
  await fs.rename(temp, file);
}

async function readJournal(dir: string): Promise<Journal | null> {
  try {
    const parsed = JSON.parse(await fs.readFile(journalFile(dir), "utf8")) as Partial<Journal>;
    if (
      typeof parsed.run !== "string" ||
      typeof parsed.process !== "string" ||
      (parsed.state !== "snapshotting" && parsed.state !== "open" && parsed.state !== "committed")
    ) {
      return null;
    }
    return parsed as Journal;
  } catch {
    return null;
  }
}

export interface InstallTransaction {
  /** Drops the snapshot: the install's changes to the prefix stand. */
  commit(): Promise<void>;
  /** Puts the prefix back as the snapshot has it, then drops the snapshot. */
  rollback(): Promise<RestoreReport>;
}

/** Starts a transaction for the install `run`: its journal, then the prefix's snapshot. */
export async function beginInstallTransaction(
  root: string,
  run: string,
): Promise<InstallTransaction> {
  const prefix = await ensurePrefix(root);
  await fs.rm(path.join(prefix, INSTALL_DIR, run), { recursive: true, force: true });
  return beginPrefixTransaction(prefix, run);
}

/** Caller holds exclusive ownership of this prefix, including during activation. */
export async function beginPrefixTransaction(
  prefix: string,
  run: string,
): Promise<InstallTransaction> {
  const dir = path.join(prefix, INSTALL_DIR, run);
  await fs.mkdir(path.dirname(dir), { recursive: true });
  // Never replace an open journal when a failed activation is retried.
  await fs.mkdir(dir);
  const journal: Journal = {
    run,
    process: processId,
    state: "snapshotting",
    startedAt: new Date().toISOString(),
  };
  await writeJournal(dir, journal);
  try {
    await takeSnapshot(prefix, treeDir(dir), SKIP);
    await writeJournal(dir, { ...journal, state: "open" });
  } catch (err) {
    await drop(prefix, dir);
    throw err;
  }
  let settled = false;
  return {
    async commit() {
      if (settled) return;
      settled = true;
      await writeJournal(dir, { ...journal, state: "committed" });
      await drop(prefix, dir);
    },
    async rollback() {
      if (settled) return { removed: [], restored: [], other: 0 };
      settled = true;
      const report = await restoreSnapshot(prefix, treeDir(dir), SKIP);
      await writeJournal(dir, { ...journal, state: "committed" });
      await drop(prefix, dir);
      return report;
    },
  };
}

/** Removes a transaction's directory, and `.install` itself once it is empty. */
async function drop(prefix: string, dir: string): Promise<void> {
  await fs.rm(dir, { recursive: true, force: true });
  await fs.rmdir(path.join(prefix, INSTALL_DIR)).catch(() => undefined);
}

/** One interrupted install put right at start-up: its run, and what putting the prefix back did. */
export interface RecoveredInstall {
  run: string;
  report: RestoreReport | null;
}

/**
 * Puts the prefix back from every journal an interrupted install left (05 「中途取消」 重启后清理):
 * an `open` one is restored from its snapshot, a `snapshotting` or `committed` one — or one that
 * cannot be read — is only removed. Journals of this process's own live installs are left alone.
 * The caller holds the prefix lock, or runs before anything else can touch the prefix.
 */
export async function recoverInterruptedInstalls(root: string): Promise<RecoveredInstall[]> {
  return recoverPrefixTransactions(pluginsPrefix(root));
}

export async function recoverPrefixTransactions(
  prefix: string,
  beforeRestore?: () => Promise<void>,
): Promise<RecoveredInstall[]> {
  const base = path.join(prefix, INSTALL_DIR);
  const runs = await fs.readdir(base).catch(() => [] as string[]);
  const out: RecoveredInstall[] = [];
  for (const run of runs) {
    const dir = path.join(base, run);
    const journal = await readJournal(dir);
    if (journal?.process === processId) continue;
    let report: RestoreReport | null = null;
    if (journal?.state === "open") {
      await beforeRestore?.();
      report = await restoreSnapshot(prefix, treeDir(dir), SKIP);
      await writeJournal(dir, { ...journal, state: "committed" });
    }
    await drop(prefix, dir);
    out.push({ run, report });
  }
  return out;
}

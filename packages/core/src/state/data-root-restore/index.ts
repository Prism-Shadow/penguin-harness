/**
 * Restoring a data root from a backup (PRFC-0049): the whole data root is REPLACED by the one in
 * the backup, and what was there is moved aside, whole, beside it (`<root>.before-restore-<time>`)
 * — never merged, never deleted. A platform step, not a plugin's: it runs before any server,
 * route, runtime or plugin loader, while no server holds the data root, and works when every
 * plugin is broken. The CLI's `penguin restore` and the desktop app run it through the server's
 * zero-side-effect `@prismshadow/penguin-server/restore`, which supplies web.db's half (the store).
 *
 * One module per step:
 *
 *   plan.ts              1–2   no live server; the backup is one this build reads; what is here now
 *   steps/unpack.ts      3     into `<root>.restoring/`, every file checked against its checksum
 *   steps/secrets.ts     4     the secrets put back (with the passphrase)
 *   steps/paths.ts       5–7   every recorded path moved, links rebuilt, web.db finished by the store
 *   steps/external.ts    8     the Workspaces the backup carried, placed
 *   report.ts            12    `restore-report.json`
 *   steps/replace.ts     9     the data root moved aside, the staged one moved in: two renames
 *
 * Steps 10 and 11 are the server's next start: its database and layout migrations bring an older
 * backup up to date, and it reinstalls the plugins when the system or architecture changed.
 *
 * The journal (journal.ts) lets a restore of the same backup that was cut short go on where it
 * stopped. Until the replacing step nothing of the data root is touched, so every refusal and
 * failure before it leaves the computer as it was.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { BackupManifest } from "../backup/format.js";
import { readBackupManifest, type BackupReadProgress } from "../backup/read.js";
import { BackupFormatError } from "../backup/format.js";
import type { DbSecretRecord } from "../backup/secrets.js";
import type { FlavoredMove } from "../root-paths/path-flavor.js";
import { RestoreError } from "./error.js";
import {
  readRestoreJournal,
  stagingDir,
  withRestoreLock,
  writeRestoreJournal,
  type RestoreJournal,
  type RestoreStepId,
} from "./journal.js";
import { checkNoServer, checkVersion, planRestore, type RestorePlan } from "./plan.js";
import { writeRestoreReport, type RestoreReport } from "./report.js";
import { placeExternal, planExternal } from "./steps/external.js";
import { rewriteRestoredPaths } from "./steps/paths.js";
import type { RestoreStore } from "./steps/paths.js";
import { replaceRoot } from "./steps/replace.js";
import { fillFileSecrets, openBackupSecrets } from "./steps/secrets.js";
import { readUnpacked, unpackBackup, type UnpackResult } from "./steps/unpack.js";

export { RestoreError, type RestoreErrorCode } from "./error.js";
export type { RestorePlan, RestoreWorkspace, ExistingRoot } from "./plan.js";
export { asidePath, existingRoot, suggestPlace } from "./plan.js";
export type { RestoreReport } from "./report.js";
export {
  readRestoreReport,
  restoreReportPath,
  writeRestoreReport,
  RESTORE_REPORT_FILE,
} from "./report.js";
export type {
  RestoreStore,
  RestoreDatabaseWork,
  RestoreDatabaseResult,
  UnrestoredLink,
} from "./steps/paths.js";
export type { RestoredConflict } from "./steps/unpack.js";
export {
  RESTORED_FROM_FILE,
  readRestoredFrom,
  restoredPath,
  wasRestoredFrom,
  type RestoredFrom,
} from "./restored-from.js";
export { stagingDir } from "./journal.js";

/** A restore's progress: which step, and for the unpacking how far through the file. */
export interface RestoreProgress {
  step: RestoreStepId;
  bytesRead?: number;
  totalBytes?: number;
}

export interface RestoreInput {
  /** The backup file. */
  archive: string;
  /** The data root to replace. */
  root: string;
  store: RestoreStore;
  /** This build's version, for the message that refuses a newer backup. */
  appVersion: string;
}

export interface RestoreOptions extends RestoreInput {
  /** The passphrase of the backup's secrets; with none, `skipSecrets` must be set when it has them. */
  passphrase?: string;
  /** Restore without the secrets: they are typed in again afterwards. */
  skipSecrets?: boolean;
  /**
   * Where each Workspace outside the data root goes, by its old path; null leaves it out. A
   * Workspace not named here takes the suggested place (plan.ts).
   */
  map?: Readonly<Record<string, string | null>>;
  onProgress?: (p: RestoreProgress) => void;
  log?: (line: string) => void;
  now?: () => Date;
  /** This computer's home folder, for the suggested places (tests). */
  home?: string;
}

async function manifestOf(archive: string): Promise<BackupManifest> {
  try {
    return await readBackupManifest(archive);
  } catch (err) {
    if (err instanceof BackupFormatError) throw new RestoreError("not_a_backup", err.message);
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new RestoreError("not_a_backup", `There is no file at ${archive}.`);
    }
    throw err;
  }
}

/**
 * What a restore of `archive` into `root` would do, without writing anything: the summary the
 * person confirms (`penguin restore --dry-run`, the desktop app's restore dialog). Refuses as the
 * restore itself would — a live server, a backup this build cannot read.
 */
export async function previewRestore(
  input: RestoreInput & {
    home?: string;
    /** The process of a server the caller stops before restoring: the preview passes over it. */
    stopping?: number;
  },
): Promise<RestorePlan> {
  const manifest = await manifestOf(input.archive);
  checkVersion(manifest, input.store.knownMigrations(), input.appVersion);
  await checkNoServer(input.root, input.stopping);
  return planRestore({
    root: input.root,
    manifest,
    appVersion: input.appVersion,
    home: input.home,
  });
}

function archiveKey(manifest: BackupManifest, size: number): string {
  return `${manifest.createdAt}|${manifest.source.installId ?? ""}|${size}`;
}

/** Restores the backup at `archive` into the data root at `root`, replacing it. */
export async function restoreDataRoot(opts: RestoreOptions): Promise<RestoreReport> {
  const root = path.resolve(opts.root);
  const now = opts.now ?? (() => new Date());
  const log = opts.log ?? (() => {});
  const progress = opts.onProgress ?? (() => {});

  const manifest = await manifestOf(opts.archive);
  checkVersion(manifest, opts.store.knownMigrations(), opts.appVersion);
  const hasSecrets = manifest.contents.secrets === "encrypted";
  if (hasSecrets && opts.passphrase === undefined && opts.skipSecrets !== true) {
    throw new RestoreError(
      "passphrase_required",
      "This backup carries its secrets, encrypted: give the passphrase set when it was made, " +
        "or choose to skip the secrets and type them in again after the restore.",
    );
  }
  await checkNoServer(root);
  await fs.mkdir(path.dirname(root), { recursive: true });

  return withRestoreLock(root, async () => {
    const staging = stagingDir(root);
    const key = archiveKey(manifest, (await fs.stat(opts.archive)).size);
    let journal: RestoreJournal | null = await readRestoreJournal(root);
    if (journal === null || journal.archive !== key || !journal.done.includes("unpack")) {
      await fs.rm(staging, { recursive: true, force: true });
      journal = { archive: key, done: [] };
    }
    const save = (j: RestoreJournal) => writeRestoreJournal(root, j);
    const done = (step: RestoreStepId) => journal!.done.includes(step);
    const finish = async (step: RestoreStepId) => {
      journal!.done.push(step);
      await save(journal!);
    };

    const plan = await planRestore({
      root,
      manifest,
      appVersion: opts.appVersion,
      now: now(),
      home: opts.home,
    });

    // 3. Unpack.
    let unpacked: UnpackResult;
    if (!done("unpack")) {
      await fs.mkdir(staging, { recursive: true });
      await save(journal);
      progress({ step: "unpack", bytesRead: 0, totalBytes: 0 });
      try {
        unpacked = await unpackBackup(opts.archive, staging, (p: BackupReadProgress) =>
          progress({ step: "unpack", ...p }),
        );
      } catch (err) {
        await fs.rm(staging, { recursive: true, force: true });
        if (err instanceof BackupFormatError) throw new RestoreError("not_a_backup", err.message);
        throw err;
      }
      await finish("unpack");
    } else {
      unpacked = await readUnpacked(staging);
    }

    // 4. Secrets.
    let dbSecrets: DbSecretRecord[] = [];
    const secretsState: RestoreReport["secrets"] =
      unpacked.secrets === null ? "none" : opts.passphrase !== undefined ? "restored" : "skipped";
    if (!done("secrets")) {
      progress({ step: "secrets" });
      if (unpacked.secrets !== null && opts.passphrase !== undefined) {
        const records = await openBackupSecrets(unpacked.secrets, opts.passphrase);
        dbSecrets = await fillFileSecrets(staging, records);
      }
      await finish("secrets");
    } else if (unpacked.secrets !== null && opts.passphrase !== undefined) {
      // The database step was not reached last time: it needs the database's secrets again.
      if (!done("paths")) {
        const records = await openBackupSecrets(unpacked.secrets, opts.passphrase);
        dbSecrets = records.filter((r): r is DbSecretRecord => r.kind === "db");
      }
    }

    // 5–7. Paths, links, the database.
    const map = new Map<string, string | null>(
      plan.workspaces.map((w) => [w.from, w.suggested] as const),
    );
    for (const [from, to] of Object.entries(opts.map ?? {})) map.set(from, to);
    const external = await planExternal(manifest, map, root);
    const moves: FlavoredMove[] = [{ from: manifest.source.root, to: root }];
    for (const [from, to] of map) {
      const placed = external.find((e) => e.from === from);
      if (placed !== undefined) moves.push({ from, to: placed.to });
      else if (to !== null) moves.push({ from, to });
    }
    let machines: string[] = [];
    let unrestoredLinks: RestoreReport["links"] = [];
    if (!done("paths")) {
      progress({ step: "paths" });
      ({ machines, unrestoredLinks } = await rewriteRestoredPaths({
        staging,
        root,
        source: plan.source,
        target: plan.target,
        moves,
        links: unpacked.links,
        dbSecrets,
        store: opts.store,
        restoredAt: now().toISOString(),
        sourceRoot: manifest.source.root,
        log,
      }));
      await fs.writeFile(
        path.join(staging, ".restore", "paths.json"),
        JSON.stringify({ machines, unrestoredLinks }),
      );
      await finish("paths");
    } else {
      try {
        ({ machines, unrestoredLinks } = JSON.parse(
          await fs.readFile(path.join(staging, ".restore", "paths.json"), "utf8"),
        ) as { machines: string[]; unrestoredLinks: RestoreReport["links"] });
      } catch {
        // The record of an earlier run's database step is gone: the report lists less.
      }
    }

    // 8. The Workspaces the backup carried.
    if (!done("external")) {
      progress({ step: "external" });
      await placeExternal(staging, external);
      await finish("external");
    }

    // 12. The report, written into the staged root before it takes the data root's place.
    const report: RestoreReport = {
      restoredAt: now().toISOString(),
      archive: path.resolve(opts.archive),
      createdAt: manifest.createdAt,
      source: {
        os: manifest.source.os,
        arch: manifest.source.arch,
        root: manifest.source.root,
        version: manifest.app.version,
      },
      counts: {
        projects: manifest.counts.projects,
        agents: manifest.counts.agents,
        sessions: manifest.counts.sessions,
      },
      aside: journal.aside !== undefined ? journal.aside : plan.aside,
      secrets: secretsState,
      missingSecrets: secretsState === "restored" ? [] : manifest.contents.secretPlaces,
      workspaces: await Promise.all(
        [...map].map(async ([from, to]) => {
          const placed = external.find((e) => e.from === from);
          const at = placed?.to ?? to;
          const found =
            at !== null &&
            (placed !== undefined ||
              (await fs.stat(at).then(
                () => true,
                () => false,
              )));
          return { from, to: at, found };
        }),
      ),
      external: external.map((e) => ({ from: e.from, to: e.to, keptInside: e.keptInside })),
      conflicts: unpacked.conflicts,
      links: unrestoredLinks,
      machines,
      plugins: {
        reinstall:
          manifest.plugins.length > 0 &&
          (manifest.source.os !== process.platform || manifest.source.arch !== process.arch),
        list: manifest.plugins,
      },
      paused: true,
      runningSessions: manifest.runningSessions,
    };
    if (!done("report")) {
      await writeRestoreReport(staging, report);
      await finish("report");
    }

    // 9. Replace.
    progress({ step: "replace" });
    if (journal.aside === undefined) {
      journal.aside = plan.existing === "none" ? null : plan.aside;
      await save(journal);
    }
    await replaceRoot(root, staging, journal.aside);
    report.aside = journal.aside;
    return report;
  });
}

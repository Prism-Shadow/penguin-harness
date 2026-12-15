/**
 * The backup file (PRFC-0049): one `.tar.gz` holding a consistent copy of a whole data root,
 * written by the writer (../archive/) and read by the restore (../restore/). Its entries come in a
 * fixed order:
 *
 *   backup.json       the manifest, first: reading it alone is enough to show a summary
 *   data/…            the data root's files, at their paths relative to the root
 *   external/<n>/…    the Workspaces outside the data root the user chose to include
 *   links.json        the links inside the data root: where, to what, of which kind
 *   secrets.enc       optional: the secrets, encrypted (secrets.ts)
 *   checksums.json    last: the SHA-256 of every file entry before it
 *
 * `format` is the version of this layout, not of the app. An entry or a field an older reader can
 * ignore does not raise it; a reader accepts every format from 1 up to {@link BACKUP_FORMAT}.
 */

/** The newest backup file format this build reads and writes. */
export const BACKUP_FORMAT = 1;

export const MANIFEST_ENTRY = "backup.json";
export const DATA_PREFIX = "data/";
export const EXTERNAL_PREFIX = "external/";
export const LINKS_ENTRY = "links.json";
export const SECRETS_ENTRY = "secrets.enc";
export const CHECKSUMS_ENTRY = "checksums.json";

/** A Workspace outside the data root packed into the backup, under `external/<n>/`. */
export interface BackupExternal {
  n: number;
  /** Its path on the source computer. */
  path: string;
}

/** A plugin installed in the data root's plugin prefix when the backup was made. */
export interface BackupPlugin {
  name: string;
  version: string;
  /** From the registry by name and version, or from an uploaded package kept in `plugins/archives/`. */
  source: "registry" | "archive";
}

/**
 * What made a backup: a person (the page, `penguin backup`) or automatic backups. Retention deletes
 * only automatic ones.
 */
export type BackupTrigger = "manual" | "schedule";

/** `backup.json`. */
export interface BackupManifest {
  format: number;
  /** When the copy began (ISO). */
  createdAt: string;
  /** What made it; a manifest written before the field existed reads as `manual`. */
  trigger: BackupTrigger;
  app: {
    version: string;
    /**
     * The web.db migrations applied in the copy, by name (the migration ledger, PRFC-0007). A
     * build that does not declare one of them cannot read the copy's database.
     */
    webDbMigrations: string[];
  };
  source: {
    /** `process.platform` of the computer the backup was made on. */
    os: string;
    arch: string;
    /** The data root's path there. */
    root: string;
    /** The home folder there: the restore suggests new places for Workspaces under it. */
    home: string;
    installId: string | null;
  };
  contents: {
    secrets: "none" | "encrypted";
    external: BackupExternal[];
    logs: boolean;
    /**
     * The Workspaces outside the data root that the data names (its Sessions, drafts, Agent API
     * settings, Project defaults, organizations, schedules), packed or not: the restore's path
     * mapping lists them.
     */
    workspaces: string[];
    /**
     * Where the data root held secrets, as a person reads it (`projects/p/.project_config.toml:
     * providers.openai.api_key`), whether the backup carries them or not: what to type in again
     * when they are not restored.
     */
    secretPlaces: string[];
  };
  counts: {
    projects: number;
    agents: number;
    sessions: number;
    /** The bytes the backup was estimated to read when it began. */
    estimatedBytes: number;
  };
  /** The Sessions running when the backup began: their last turn may be incomplete. */
  runningSessions: string[];
  plugins: BackupPlugin[];
}

/** One link inside the data root (`links.json`): it is recorded, not packed. */
export interface BackupLink {
  /** Where the link is, relative to the data root, with `/` separators. */
  at: string;
  /** What it points to, as the source system wrote it: relative, or absolute. */
  target: string;
  kind: "dir" | "file";
}

/** `checksums.json`: each file entry's SHA-256, in hex, by entry name. */
export type BackupChecksums = Record<string, string>;

/** Why a manifest cannot be read. */
export class BackupFormatError extends Error {
  override readonly name = "BackupFormatError";
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function stringList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
}

function count(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
}

/**
 * The manifest in `text`, checked for what a reader relies on. A field a newer writer added is
 * kept as it is; one a reader needs and cannot find makes it refuse.
 */
export function parseManifest(text: string): BackupManifest {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new BackupFormatError("backup.json is not JSON.");
  }
  if (!isRecord(doc)) throw new BackupFormatError("backup.json is not an object.");
  const { format, createdAt, app, source, contents, counts } = doc;
  if (typeof format !== "number" || !Number.isInteger(format) || format < 1) {
    throw new BackupFormatError("backup.json names no format.");
  }
  if (typeof createdAt !== "string") throw new BackupFormatError("backup.json has no createdAt.");
  if (!isRecord(app) || typeof app.version !== "string") {
    throw new BackupFormatError("backup.json names no app version.");
  }
  if (
    !isRecord(source) ||
    typeof source.os !== "string" ||
    typeof source.root !== "string" ||
    typeof source.home !== "string"
  ) {
    throw new BackupFormatError("backup.json does not say where it was made.");
  }
  const c = isRecord(contents) ? contents : {};
  const external = Array.isArray(c.external)
    ? c.external.flatMap((e) =>
        isRecord(e) && typeof e.n === "number" && typeof e.path === "string"
          ? [{ n: e.n, path: e.path }]
          : [],
      )
    : [];
  const n = isRecord(counts) ? counts : {};
  return {
    ...(doc as object),
    format,
    createdAt,
    trigger: doc.trigger === "schedule" ? "schedule" : "manual",
    app: { ...app, version: app.version, webDbMigrations: stringList(app.webDbMigrations) },
    source: {
      ...source,
      os: source.os,
      arch: typeof source.arch === "string" ? source.arch : "",
      root: source.root,
      home: source.home,
      installId: typeof source.installId === "string" ? source.installId : null,
    },
    contents: {
      ...c,
      secrets: c.secrets === "encrypted" ? "encrypted" : "none",
      external,
      logs: c.logs === true,
      workspaces: stringList(c.workspaces),
      secretPlaces: stringList(c.secretPlaces),
    },
    counts: {
      projects: count(n.projects),
      agents: count(n.agents),
      sessions: count(n.sessions),
      estimatedBytes: count(n.estimatedBytes),
    },
    runningSessions: stringList(doc.runningSessions),
    plugins: Array.isArray(doc.plugins)
      ? doc.plugins.flatMap((p) =>
          isRecord(p) && typeof p.name === "string" && typeof p.version === "string"
            ? [
                {
                  name: p.name,
                  version: p.version,
                  source: p.source === "archive" ? ("archive" as const) : ("registry" as const),
                },
              ]
            : [],
        )
      : [],
  } as BackupManifest;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A backup's file name for a backup begun at `at` (local time): `PenguinHarness-backup-2026-12-14-0930.tar.gz`. */
export function backupFileName(at: Date): string {
  const day = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  return `PenguinHarness-backup-${day}-${pad(at.getHours())}${pad(at.getMinutes())}.tar.gz`;
}

/** Whether `name` is a file name a backup is written under (a second one in a minute takes `-2`, …). */
export function isBackupFileName(name: string): boolean {
  return /^PenguinHarness-backup-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.tar\.gz$/.test(name);
}

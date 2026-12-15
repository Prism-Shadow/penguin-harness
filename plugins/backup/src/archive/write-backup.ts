/**
 * Making a backup of a whole data root (PRFC-0049): one `.tar.gz` in the backup format
 * (../format/), written while the server keeps running.
 *
 * 1. Measure: what will be read (select.ts), how many Projects, Agents and conversations, which
 *    Workspaces outside the data root the data names, where its secrets are, and whether the
 *    target has room. The manifest records this as it stood at the start.
 * 2. Write to `<name>.partial`: the manifest first, then every Project, Agent by Agent, then the
 *    server's folders, each file at the size it had when listed (a Trace still being appended to
 *    is cut at a line its replay tolerates); web.db last, as a consistent copy (web-db.ts), so
 *    every conversation it lists has its Trace already in the file; then the Workspaces outside
 *    the data root the user chose, the links, the secrets (encrypted, or left out), the checksums.
 * 3. Rename to the final name. Cancelled or failed, the partial file is removed.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  BACKUP_FORMAT,
  CHECKSUMS_ENTRY,
  DATA_PREFIX,
  EXTERNAL_PREFIX,
  LINKS_ENTRY,
  MANIFEST_ENTRY,
  SECRETS_ENTRY,
  backupFileName,
  sealSecretsToRecipient,
  sealSecretsWithPassphrase,
  type BackupLink,
  type BackupManifest,
  type BackupPlugin,
  type BackupRecipient,
  type BackupTrigger,
  type SecretRecord,
} from "../format/index.js";
import { projectPathFiles, recordedWorkspaces } from "@prismshadow/penguin-core/data-root";
import type { BackupLayout } from "./layout.js";
import { emptyParts, partsOf, type BackupParts } from "./parts.js";
import type { PluginSecretFields } from "./secret-locations.js";
import {
  projectsOf,
  selectDataRoot,
  selectExternal,
  type BackupItem,
  type Walk,
} from "./select.js";
import { TarGzWriter } from "./tar-write.js";
import { stripTomlSecrets } from "./toml-secrets.js";
import { readWebDbFacts, snapshotWebDb } from "./web-db.js";

/** Why a backup could not be made. */
export class BackupError extends Error {
  override readonly name = "BackupError";
  constructor(
    readonly code: "no_space" | "cancelled" | "not_a_folder" | "workspace_missing",
    message: string,
  ) {
    super(message);
  }
}

export interface BackupProgress {
  /** Bytes read from the data root so far. */
  bytesRead: number;
  /** The bytes the backup was estimated to read at the start. */
  estimatedBytes: number;
  /** The Project being read; null for the server's own folders, web.db and the rest. */
  projectId: string | null;
}

export interface BackupOptions {
  layout: BackupLayout;
  /** web.db (PENGUIN_WEB_DB may put it outside the data root). */
  dbPath: string;
  /** A folder to write the backup into, under its dated name; or a file path ending `.tar.gz`. */
  out: string;
  /** Carries the secrets, encrypted under this passphrase. */
  passphrase?: string;
  /** Carries the secrets, encrypted to this public key (scheduled backups). */
  recipient?: BackupRecipient;
  /** What makes this backup, recorded in its manifest; `manual` when left out. */
  trigger?: BackupTrigger;
  /** Workspaces outside the data root to pack, by path. */
  includeWorkspaces?: readonly string[];
  includeLogs?: boolean;
  /** The Sessions running as the backup begins. */
  runningSessions?: readonly string[];
  pluginSecretFields: PluginSecretFields;
  appVersion: string;
  installId: string | null;
  signal?: AbortSignal;
  onProgress?: (p: BackupProgress) => void;
  now?: () => Date;
  /** Free bytes on the disk of `dir` (tests). */
  freeBytes?: (dir: string) => Promise<number>;
}

export interface BackupResult {
  file: string;
  /** The file's size. */
  bytes: number;
  ms: number;
  manifest: BackupManifest;
  /** Entries left out because their names cannot be restored everywhere. */
  skipped: string[];
}

/** One Workspace outside the data root the data names, and its size. */
export interface OutsideWorkspace {
  path: string;
  /** Null when it is not there on this computer. */
  bytes: number | null;
}

/** What a backup of the data root would hold, measured now. */
export interface BackupMeasure {
  estimatedBytes: number;
  /** `estimatedBytes` by part of the install (parts.ts); web.db counts as settings. */
  parts: BackupParts;
  projects: number;
  agents: number;
  sessions: number;
  migrations: string[];
  /** The Workspaces outside the data root that the data names. */
  workspaces: string[];
  secretPlaces: string[];
  plugins: BackupPlugin[];
}

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** The plugins installed in the prefix: name, version, and where they came from. */
async function installedPlugins(prefix: string): Promise<BackupPlugin[]> {
  let deps: Record<string, string>;
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(prefix, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    deps = manifest.dependencies ?? {};
  } catch {
    return [];
  }
  const out: BackupPlugin[] = [];
  for (const [name, spec] of Object.entries(deps).sort(([a], [b]) => a.localeCompare(b))) {
    let version = spec;
    try {
      version =
        (
          JSON.parse(
            await fs.readFile(path.join(prefix, "node_modules", name, "package.json"), "utf8"),
          ) as { version?: string }
        ).version ?? spec;
    } catch {
      // Recorded but not installed: its recorded spec stands in.
    }
    out.push({ name, version, source: spec.startsWith("file:") ? "archive" : "registry" });
  }
  return out;
}

/** The size of what a walk yields. */
async function sizeOf(items: AsyncIterable<BackupItem>): Promise<number> {
  let n = 0;
  for await (const item of items) n += item.size;
  return n;
}

/** The Workspaces outside the data root the data names: web.db's rows and the Projects' files. */
async function outsideWorkspaces(
  layout: BackupLayout,
  fromDb: readonly string[],
): Promise<string[]> {
  const root = layout.root();
  const found = new Set<string>(fromDb);
  for (const { projectId } of await projectsOf(layout)) {
    for (const ws of await recordedWorkspaces(
      await projectPathFiles(layout.projectDir(projectId)),
    )) {
      found.add(ws);
    }
  }
  return [...found].filter((p) => path.isAbsolute(p) && !isInside(root, p)).sort();
}

/** Measures what a backup of the data root would read (a backup's first step; the Settings page's list). */
export async function measureBackup(
  layout: BackupLayout,
  dbPath: string,
  opts: { includeLogs?: boolean; pluginSecretFields: PluginSecretFields },
): Promise<BackupMeasure> {
  const w: Walk = { skipped: [] };
  let estimatedBytes = 0;
  const secretPlaces: string[] = [];
  const projects = await projectsOf(layout);
  const partOf = partsOf(layout, projects);
  const parts = emptyParts();
  for await (const item of selectDataRoot(layout, { includeLogs: opts.includeLogs === true }, w)) {
    estimatedBytes += item.size;
    if (item.size > 0) parts[partOf(item.abs)] += item.size;
    if (item.treat === "vault") secretPlaces.push(item.rel);
    if (item.treat === "ssh-password") secretPlaces.push(item.rel);
    if (item.treat === "project-config") {
      try {
        secretPlaces.push(
          ...stripTomlSecrets(await fs.readFile(item.abs, "utf8"), item.rel).places,
        );
      } catch {
        // Gone since it was listed.
      }
    }
  }
  const facts = readWebDbFacts(dbPath, opts.pluginSecretFields);
  if (facts !== null) {
    const dbBytes = (await fs.stat(dbPath)).size;
    estimatedBytes += dbBytes;
    parts.settings += dbBytes;
  }
  return {
    estimatedBytes,
    parts,
    projects: projects.length,
    agents: projects.reduce((n, p) => n + p.agents.length, 0),
    sessions: facts?.sessions ?? 0,
    migrations: facts?.migrations ?? [],
    workspaces: await outsideWorkspaces(layout, facts?.workspaces ?? []),
    secretPlaces: [...secretPlaces, ...(facts?.secretPlaces ?? [])],
    plugins: await installedPlugins(layout.pluginsDir()),
  };
}

/** The Workspaces outside the data root the data names, with their sizes (the dialog's list). */
export async function measureOutsideWorkspaces(
  workspaces: readonly string[],
): Promise<OutsideWorkspace[]> {
  const out: OutsideWorkspace[] = [];
  for (const p of workspaces) {
    const st = await fs.stat(p).catch(() => null);
    out.push({
      path: p,
      bytes: st?.isDirectory() === true ? await sizeOf(selectExternal(p, { skipped: [] })) : null,
    });
  }
  return out;
}

async function freeBytesOf(dir: string): Promise<number> {
  const s = await fs.statfs(dir);
  return Number(s.bavail) * Number(s.bsize);
}

async function exists(p: string): Promise<boolean> {
  return fs.access(p).then(
    () => true,
    () => false,
  );
}

/** Where the backup is written: the named file, or a new dated name in the named folder. */
async function targetFile(out: string, at: Date): Promise<string> {
  if (out.endsWith(".tar.gz")) return path.resolve(out);
  const st = await fs.stat(out).catch(() => null);
  if (st !== null && !st.isDirectory()) {
    throw new BackupError("not_a_folder", `${out} is a file, not a folder to save the backup in.`);
  }
  await fs.mkdir(out, { recursive: true });
  const base = backupFileName(at).replace(/\.tar\.gz$/, "");
  let file = path.join(out, `${base}.tar.gz`);
  for (let n = 2; await exists(file); n += 1) file = path.join(out, `${base}-${n}.tar.gz`);
  return path.resolve(file);
}

function formatGiB(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}

export async function writeBackup(opts: BackupOptions): Promise<BackupResult> {
  const started = Date.now();
  const now = opts.now ?? (() => new Date());
  const at = now();
  const layout = opts.layout;
  const root = layout.root();
  const includeLogs = opts.includeLogs === true;
  const measure = await measureBackup(layout, opts.dbPath, {
    includeLogs,
    pluginSecretFields: opts.pluginSecretFields,
  });
  const external: Array<{ n: number; path: string }> = [];
  for (const p of opts.includeWorkspaces ?? []) {
    const st = await fs.stat(p).catch(() => null);
    if (st?.isDirectory() !== true) {
      throw new BackupError(
        "workspace_missing",
        `The Workspace ${p} is not a folder on this computer.`,
      );
    }
    external.push({ n: external.length, path: path.resolve(p) });
  }
  let estimatedBytes = measure.estimatedBytes;
  for (const e of external) estimatedBytes += await sizeOf(selectExternal(e.path, { skipped: [] }));

  const file = await targetFile(opts.out, at);
  const free = await (opts.freeBytes ?? freeBytesOf)(path.dirname(file));
  if (free < estimatedBytes) {
    throw new BackupError(
      "no_space",
      `${path.dirname(file)} has ${formatGiB(free)} free; the backup may need up to ` +
        `${formatGiB(estimatedBytes)}. Free some space or choose another place.`,
    );
  }

  const carriesSecrets = opts.passphrase !== undefined || opts.recipient !== undefined;
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    createdAt: at.toISOString(),
    trigger: opts.trigger ?? "manual",
    app: { version: opts.appVersion, webDbMigrations: measure.migrations },
    source: {
      os: process.platform,
      arch: process.arch,
      root,
      home: os.homedir(),
      installId: opts.installId,
    },
    contents: {
      secrets: carriesSecrets ? "encrypted" : "none",
      external,
      logs: includeLogs,
      workspaces: measure.workspaces,
      secretPlaces: measure.secretPlaces,
    },
    counts: {
      projects: measure.projects,
      agents: measure.agents,
      sessions: measure.sessions,
      estimatedBytes,
    },
    runningSessions: [...(opts.runningSessions ?? [])],
    plugins: measure.plugins,
  };

  const partial = `${file}.partial`;
  const dbCopy = `${file}.web-db.tmp`;
  const writer = new TarGzWriter(partial);
  const w: Walk = { skipped: [] };
  const secrets: SecretRecord[] = [];
  const links: BackupLink[] = [];
  let bytesRead = 0;
  let projectId: string | null = null;
  let lastReport = 0;
  const report = (force = false) => {
    const t = Date.now();
    if (!force && t - lastReport < 200) return;
    lastReport = t;
    opts.onProgress?.({ bytesRead, estimatedBytes, projectId });
  };
  const read = (n: number) => {
    bytesRead += n;
    report();
  };
  const signal = opts.signal;

  const pack = async (item: BackupItem, prefix: string) => {
    signal?.throwIfAborted();
    const name = `${prefix}${item.rel}`;
    if (item.kind === "dir") {
      await writer.addDir(name, item.mode, item.mtime);
      return;
    }
    if (item.kind === "link") {
      const target = await fs.readlink(item.abs).catch(() => null);
      if (target === null) return;
      const st = await fs.stat(item.abs).catch(() => null);
      links.push({
        at: item.rel,
        target: target.replace(/^\\\\\?\\/, ""),
        kind: st?.isFile() ? "file" : "dir",
      });
      return;
    }
    if (item.treat === "vault" || item.treat === "ssh-password") {
      if (carriesSecrets) {
        const bytes = await fs.readFile(item.abs).catch(() => null);
        if (bytes !== null) {
          secrets.push({
            kind: "file",
            path: item.rel,
            value: bytes.toString("base64"),
            mode: 0o600,
          });
        }
      }
      read(item.size);
      return;
    }
    if (item.treat === "project-config") {
      const text = await fs.readFile(item.abs, "utf8").catch(() => null);
      if (text === null) return;
      const stripped = stripTomlSecrets(text, item.rel);
      if (carriesSecrets) secrets.push(...stripped.records);
      read(item.size);
      if (stripped.text !== null) {
        await writer.addBuffer(name, Buffer.from(stripped.text, "utf8"), item.mode, item.mtime);
        return;
      }
    }
    await writer.addFile(name, item.abs, item.size, item.mode, item.mtime, read, signal);
  };

  try {
    await writer.addBuffer(MANIFEST_ENTRY, Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));
    for await (const item of selectDataRoot(layout, { includeLogs }, w)) {
      projectId = item.projectId ?? null;
      await pack(item, DATA_PREFIX);
    }
    projectId = null;
    signal?.throwIfAborted();
    if (await exists(opts.dbPath)) {
      await fs.rm(dbCopy, { force: true });
      const snapshot = snapshotWebDb(opts.dbPath, dbCopy, opts.pluginSecretFields);
      if (carriesSecrets) secrets.push(...snapshot.secrets.records);
      const st = await fs.stat(dbCopy);
      await writer.addFile(`${DATA_PREFIX}web.db`, dbCopy, st.size, 0o600, at, read, signal);
      await fs.rm(dbCopy, { force: true });
    }
    for (const e of external) {
      await writer.addDir(`${EXTERNAL_PREFIX}${e.n}`);
      for await (const item of selectExternal(e.path, w)) {
        await pack(item, `${EXTERNAL_PREFIX}${e.n}/`);
      }
    }
    await writer.addBuffer(LINKS_ENTRY, Buffer.from(JSON.stringify(links, null, 2)));
    if (opts.recipient !== undefined) {
      await writer.addBuffer(
        SECRETS_ENTRY,
        sealSecretsToRecipient({ records: secrets }, opts.recipient),
        0o600,
      );
    } else if (opts.passphrase !== undefined) {
      await writer.addBuffer(
        SECRETS_ENTRY,
        await sealSecretsWithPassphrase({ records: secrets }, opts.passphrase),
        0o600,
      );
    }
    await writer.addBuffer(CHECKSUMS_ENTRY, Buffer.from(JSON.stringify(writer.checksums, null, 2)));
    await writer.close();
    report(true);
    await fs.rename(partial, file);
  } catch (err) {
    await writer.abort();
    await fs.rm(partial, { force: true });
    await fs.rm(dbCopy, { force: true });
    if (signal?.aborted === true) throw new BackupError("cancelled", "The backup was cancelled.");
    throw err;
  }
  return {
    file,
    bytes: (await fs.stat(file)).size,
    ms: Date.now() - started,
    manifest,
    skipped: w.skipped,
  };
}

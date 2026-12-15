/**
 * A backup file built by hand for the restore's suites: the entries in the order the format puts
 * them (backup.json first, checksums.json last), every file listed with its SHA-256, packed by
 * `tar` into one gzip stream. Only what a test names is in it.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as tar from "tar";
import type { BackupLink, BackupManifest } from "../../src/format/format.js";

export interface ArchiveContents {
  manifest: BackupManifest;
  /** Files under `data/`, by their path relative to the data root (`/`-separated). */
  data: Record<string, string | Buffer>;
  /** Files under `external/<n>/`. */
  external?: Record<number, Record<string, string | Buffer>>;
  links?: BackupLink[];
  secrets?: Buffer;
  /** Spoils one entry's checksum (a damaged copy). */
  wrongChecksum?: string;
}

export function manifestFor(over: {
  os?: string;
  root: string;
  home: string;
  secrets?: "none" | "encrypted";
  migrations?: string[];
  format?: number;
  workspaces?: string[];
  external?: Array<{ n: number; path: string }>;
  secretPlaces?: string[];
  version?: string;
}): BackupManifest {
  return {
    format: over.format ?? 1,
    createdAt: "2026-12-01T09:30:00.000Z",
    trigger: "manual",
    app: { version: over.version ?? "0.2.22", webDbMigrations: over.migrations ?? ["m1", "m2"] },
    source: {
      os: over.os ?? "linux",
      arch: "x64",
      root: over.root,
      home: over.home,
      installId: "install-a",
    },
    contents: {
      secrets: over.secrets ?? "none",
      external: over.external ?? [],
      logs: false,
      workspaces: over.workspaces ?? [],
      secretPlaces: over.secretPlaces ?? [],
    },
    counts: { projects: 1, agents: 1, sessions: 1, estimatedBytes: 1000 },
    runningSessions: [],
    plugins: [],
  };
}

export async function writeArchive(file: string, c: ArchiveContents): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-archive-src-"));
  const checksums: Record<string, string> = {};
  const names: string[] = [];
  const put = async (name: string, body: string | Buffer) => {
    const abs = path.join(dir, ...name.split("/"));
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, body);
    checksums[name] = createHash("sha256").update(body).digest("hex");
  };
  await put("backup.json", JSON.stringify(c.manifest, null, 2));
  names.push("backup.json");
  for (const [rel, body] of Object.entries(c.data)) await put(`data/${rel}`, body);
  names.push("data");
  for (const [n, files] of Object.entries(c.external ?? {})) {
    for (const [rel, body] of Object.entries(files)) await put(`external/${n}/${rel}`, body);
  }
  if (c.external !== undefined) names.push("external");
  await put("links.json", JSON.stringify(c.links ?? []));
  names.push("links.json");
  if (c.secrets !== undefined) {
    await put("secrets.enc", c.secrets);
    names.push("secrets.enc");
  }
  if (c.wrongChecksum !== undefined) checksums[c.wrongChecksum] = "0".repeat(64);
  await fs.writeFile(path.join(dir, "checksums.json"), JSON.stringify(checksums));
  names.push("checksums.json");
  await tar.c({ gzip: true, file, cwd: dir, portable: true }, names);
  await fs.rm(dir, { recursive: true, force: true });
}

/**
 * Step 3: unpacking the backup into the staging folder, checking each file against
 * `checksums.json` as it goes. `data/` becomes the staged data root, `external/<n>/` waits in
 * `.external/<n>/` for the step that places it, and `links.json` and `secrets.enc` are kept for
 * the steps that use them (`links.json` is also written into `.restore/` so a resumed restore has
 * it). A name the target disk cannot hold goes to `restored-conflicts/` (names.ts). A damaged
 * backup stops here, before anything of the data root is touched.
 */
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import {
  BackupFormatError,
  CHECKSUMS_ENTRY,
  DATA_PREFIX,
  EXTERNAL_PREFIX,
  LINKS_ENTRY,
  MANIFEST_ENTRY,
  SECRETS_ENTRY,
  type BackupLink,
} from "../../format/format.js";
import { ChecksumTracker, forEachBackupEntry, readBody } from "../../format/read.js";
import type { BackupReadProgress } from "../../format/read.js";
import { RestoreError } from "../error.js";
import { entrySegments, ignoresCase, NamePlacer } from "../names.js";

/** The folder inside the staging folder that holds the restore's own files. */
export const RESTORE_META_DIR = ".restore";
/** Where packed outside Workspaces wait inside the staging folder. */
export const EXTERNAL_STAGING_DIR = ".external";
/** Where files the target disk cannot name are kept, inside the restored data root. */
export const CONFLICTS_DIR = "restored-conflicts";

/** A file the target disk could not hold at its place. */
export interface RestoredConflict {
  /** Its path in the backup, relative to the data root. */
  path: string;
  /** Where it was kept instead, relative to the data root. */
  savedAs: string;
}

export interface UnpackResult {
  conflicts: RestoredConflict[];
  links: BackupLink[];
  /** `secrets.enc`'s bytes; null when the backup carries none. */
  secrets: Uint8Array | null;
}

async function writeEntry(
  target: string,
  chunks: AsyncIterable<Uint8Array>,
  mode: number | undefined,
  mtime: Date | undefined,
): Promise<void> {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await pipeline(
    Readable.from(chunks),
    createWriteStream(target, { mode: (mode ?? 0o644) & 0o777 }),
  );
  if (mtime !== undefined) await fs.utimes(target, mtime, mtime).catch(() => {});
}

/** Unpacks `archive` into `staging` (which exists and is empty). */
export async function unpackBackup(
  archive: string,
  staging: string,
  onProgress?: (p: BackupReadProgress) => void,
  platform: NodeJS.Platform = process.platform,
): Promise<UnpackResult> {
  const placer = new NamePlacer(platform, await ignoresCase(staging));
  const tracker = new ChecksumTracker();
  const conflicts: RestoredConflict[] = [];
  let links: BackupLink[] = [];
  let secrets: Uint8Array | null = null;
  const dirModes: Array<[string, Date]> = [];

  await forEachBackupEntry(
    archive,
    async (entry) => {
      if (entry.name === CHECKSUMS_ENTRY && entry.kind === "file") {
        await tracker.take(entry);
        return;
      }
      if (entry.kind === "dir") {
        const prefix = [DATA_PREFIX, EXTERNAL_PREFIX].find((p) => `${entry.name}/`.startsWith(p));
        if (prefix === undefined || `${entry.name}/` === prefix) return;
        const segments = entrySegments(entry.name.slice(prefix.length));
        if (prefix === EXTERNAL_PREFIX) {
          await fs.mkdir(path.join(staging, EXTERNAL_STAGING_DIR, ...segments), {
            recursive: true,
          });
        } else if (placer.place(segments)) {
          const dir = path.join(staging, ...segments);
          await fs.mkdir(dir, { recursive: true });
          if (entry.mtime !== undefined) dirModes.push([dir, entry.mtime]);
        }
        return;
      }
      const body = tracker.hash(entry.name, entry.body());
      if (
        entry.name === MANIFEST_ENTRY ||
        entry.name === LINKS_ENTRY ||
        entry.name === SECRETS_ENTRY
      ) {
        const parts: Buffer[] = [];
        for await (const chunk of body) parts.push(Buffer.from(chunk));
        const bytes = Buffer.concat(parts);
        if (entry.name === LINKS_ENTRY) {
          try {
            links = JSON.parse(bytes.toString("utf8")) as BackupLink[];
          } catch {
            throw new BackupFormatError("links.json is not readable.");
          }
        } else if (entry.name === SECRETS_ENTRY) {
          secrets = bytes;
        }
        return;
      }
      if (entry.name.startsWith(EXTERNAL_PREFIX)) {
        const segments = entrySegments(entry.name.slice(EXTERNAL_PREFIX.length));
        await writeEntry(
          path.join(staging, EXTERNAL_STAGING_DIR, ...segments),
          body,
          entry.mode,
          entry.mtime,
        );
        return;
      }
      if (!entry.name.startsWith(DATA_PREFIX)) {
        // An entry a newer writer added that this reader does not use: checked, not written.
        for await (const _ of body) void _;
        return;
      }
      const rel = entry.name.slice(DATA_PREFIX.length);
      const segments = entrySegments(rel);
      if (placer.place(segments)) {
        await writeEntry(path.join(staging, ...segments), body, entry.mode, entry.mtime);
        return;
      }
      const savedAs = `${CONFLICTS_DIR}/${conflicts.length + 1}`;
      conflicts.push({ path: rel, savedAs });
      await writeEntry(
        path.join(staging, CONFLICTS_DIR, String(conflicts.length)),
        body,
        0o600,
        entry.mtime,
      );
    },
    onProgress,
  );

  const problems = tracker.problems();
  if (problems.length > 0) {
    throw new RestoreError(
      "damaged",
      `The backup is damaged, so nothing was restored (${problems.slice(0, 3).join("; ")}` +
        `${problems.length > 3 ? `; and ${problems.length - 3} more` : ""}). Copy the file ` +
        `again from where it was saved, then restore once more.`,
    );
  }
  // Folders take their times last: writing a file into one changed it.
  for (const [dir, mtime] of dirModes.reverse()) await fs.utimes(dir, mtime, mtime).catch(() => {});
  if (conflicts.length > 0) {
    await fs.writeFile(
      path.join(staging, CONFLICTS_DIR, "index.json"),
      `${JSON.stringify(conflicts, null, 2)}\n`,
    );
  }
  const meta = path.join(staging, RESTORE_META_DIR);
  await fs.mkdir(meta, { recursive: true });
  await fs.writeFile(path.join(meta, "links.json"), JSON.stringify(links));
  await fs.writeFile(path.join(meta, "conflicts.json"), JSON.stringify(conflicts));
  if (secrets !== null)
    await fs.writeFile(path.join(meta, "secrets.enc"), secrets, { mode: 0o600 });
  return { conflicts, links, secrets };
}

/** What an earlier run's unpacking left for the later steps, read back when a restore resumes. */
export async function readUnpacked(staging: string): Promise<UnpackResult> {
  const meta = path.join(staging, RESTORE_META_DIR);
  const json = async <T>(name: string, fallback: T): Promise<T> => {
    try {
      return JSON.parse(await fs.readFile(path.join(meta, name), "utf8")) as T;
    } catch {
      return fallback;
    }
  };
  let secrets: Uint8Array | null = null;
  try {
    secrets = await fs.readFile(path.join(meta, "secrets.enc"));
  } catch {
    secrets = null;
  }
  return {
    conflicts: await json<RestoredConflict[]>("conflicts.json", []),
    links: await json<BackupLink[]>("links.json", []),
    secrets,
  };
}

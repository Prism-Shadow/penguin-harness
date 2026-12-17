/**
 * One backup as a download: the manifest, each part's writer in the parts' order, then the
 * summary, written into the response as they are read. Nothing is kept on the server. A part that
 * fails ends the stream in an error, so the file the client holds has no summary and is refused
 * as incomplete; a client that goes away ends the writing.
 */
import { PassThrough, Readable } from "node:stream";
import type { BackupManifest, BackupPart, BackupScope, BackupSummary } from "../types.js";
import { BACKUP_PARTS } from "../types.js";
import { BACKUP_FORMAT, MANIFEST_ENTRY, SUMMARY_ENTRY } from "../format/format.js";
import { TarGzWriter } from "../format/tar-write.js";

/** One part's writer: its entries, and its counts and what it left out in the summary. */
export type PartWriter = (tar: TarGzWriter, summary: BackupSummary) => Promise<void>;

export interface BackupStreamDeps {
  writers: Record<BackupPart, PartWriter>;
  appVersion: string;
  now: () => Date;
  log: (line: string) => void;
}

export function backupStream(
  deps: BackupStreamDeps,
  scope: BackupScope,
): ReadableStream<Uint8Array> {
  const parts = scope === "all" ? [...BACKUP_PARTS] : [scope];
  const out = new PassThrough();
  const tar = new TarGzWriter(out);
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    parts,
    createdAt: deps.now().toISOString(),
    app: { version: deps.appVersion },
    source: { os: process.platform, arch: process.arch },
  };
  void (async () => {
    try {
      await tar.addJson(MANIFEST_ENTRY, manifest);
      const summary: BackupSummary = { counts: {}, leftOut: [] };
      for (const part of parts) await deps.writers[part](tar, summary);
      await tar.addJson(SUMMARY_ENTRY, summary);
      await tar.close();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      deps.log(`[backup] the ${scope} backup did not finish: ${error.message}`);
      tar.abort(error);
    }
  })();
  return Readable.toWeb(out) as ReadableStream<Uint8Array>;
}

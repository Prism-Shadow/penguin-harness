/**
 * The content-addressed store of a pushed Session's records: one file per distinct content,
 * `<dataRoot>/rsi/blobs/<content_sha256>.json`, holding the JSON array of the records exactly as
 * stored (after visibility filtering). The name is the digest `computeSessionContentSha256`
 * returns for them, so equal content is one file, a write is idempotent, and a read can check
 * that the disk gave back what was written.
 *
 * The database says which blobs are referenced (rsi_revisions.blob_sha256); this class knows
 * nothing of that and never decides when a blob is garbage.
 */
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { computeSessionContentSha256 } from "@prismshadow/rsi-protocol";

const SHA256_HEX = /^[a-f0-9]{64}$/;

/**
 * Per-digest queues, process-wide and keyed by data root + digest. Module-level on purpose: an
 * App re-assembly boots a new `RsiIngestService` over the same root, and a purge in the successor
 * must wait for a push still in flight from the predecessor. Entries leave when their queue drains.
 */
const DIGEST_LOCKS = new Map<string, Promise<unknown>>();

export type RsiBlobErrorCode = "invalid_sha256" | "digest_mismatch" | "unreadable";

/** A digest that is not a digest, or a blob whose bytes are not the content its name claims. */
export class RsiBlobError extends Error {
  constructor(
    readonly code: RsiBlobErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RsiBlobError";
  }
}

function errnoOf(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException).code;
}

export class RsiBlobStore {
  private readonly blobsDir: string;

  /** `dataRoot` is the server's data root; the blobs live under `rsi/blobs` in it. */
  constructor(dataRoot: string) {
    this.blobsDir = path.join(dataRoot, "rsi", "blobs");
  }

  /**
   * Serializes work that may name this digest: a push committing a revision that references it,
   * and a deletion that re-checks references before unlinking. The queue is process-wide and
   * keyed by data root + digest, so it also spans an App re-assembly; the server process is the
   * only writer of `rsi_*` rows and blobs.
   */
  withDigestLock<T>(contentSha256: string, work: () => Promise<T>): Promise<T> {
    const key = `${this.blobsDir}\u0000${contentSha256}`;
    const run = (DIGEST_LOCKS.get(key) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => undefined);
    DIGEST_LOCKS.set(key, tail);
    void tail.then(() => {
      if (DIGEST_LOCKS.get(key) === tail) DIGEST_LOCKS.delete(key);
    });
    return run;
  }

  /**
   * Stores the records under their digest. Unless `opts.verified` is true (caller already
   * recomputed the exact digest), refuses records that do not hash to it so the blob name can
   * always be trusted. Does nothing when the blob is already there.
   */
  async writeRecords(
    contentSha256: string,
    records: readonly AmspRecord[],
    opts?: { verified?: boolean },
  ): Promise<void> {
    const target = this.pathOf(contentSha256);
    if (opts?.verified !== true) {
      const actual = computeSessionContentSha256(records);
      if (actual !== contentSha256) {
        throw new RsiBlobError(
          "digest_mismatch",
          `records hash to ${actual}, not the ${contentSha256} they were written under`,
        );
      }
    }
    if (await exists(target)) return;

    await mkdir(this.blobsDir, { recursive: true });
    // Same directory as the target so the rename stays on one volume and is atomic.
    const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
    try {
      const file = await open(temp, "wx");
      try {
        await file.writeFile(JSON.stringify(records), "utf8");
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(temp, target);
    } catch (err) {
      await rm(temp, { force: true });
      // A concurrent writer of the same content won: Windows refuses to rename over its file.
      // Same name means same bytes, so its blob is the one we wanted.
      if ((errnoOf(err) === "EEXIST" || errnoOf(err) === "EPERM") && (await exists(target))) return;
      throw err;
    }
  }

  /** The records, or null when no blob has this digest. Throws when the file is not that content. */
  async readRecords(contentSha256: string): Promise<AmspRecord[] | null> {
    const target = this.pathOf(contentSha256);
    let text: string;
    try {
      text = await readFile(target, "utf8");
    } catch (err) {
      if (errnoOf(err) === "ENOENT") return null;
      throw err;
    }
    let records: AmspRecord[];
    try {
      records = JSON.parse(text) as AmspRecord[];
    } catch {
      throw new RsiBlobError("unreadable", `blob ${contentSha256} is not valid JSON`);
    }
    if (!Array.isArray(records) || computeSessionContentSha256(records) !== contentSha256) {
      throw new RsiBlobError("digest_mismatch", `blob ${contentSha256} does not hash to its name`);
    }
    return records;
  }

  /** Removes the blob; succeeds when there is none. */
  async deleteBlob(contentSha256: string): Promise<void> {
    await rm(this.pathOf(contentSha256), { force: true });
  }

  /** The digest becomes a file name, so anything but 64 lowercase hex characters is refused. */
  private pathOf(contentSha256: string): string {
    if (!SHA256_HEX.test(contentSha256)) {
      throw new RsiBlobError(
        "invalid_sha256",
        "a blob is named by a 64-character lowercase hex sha256",
      );
    }
    return path.join(this.blobsDir, `${contentSha256}.json`);
  }
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch (err) {
    if (errnoOf(err) === "ENOENT") return false;
    throw err;
  }
}

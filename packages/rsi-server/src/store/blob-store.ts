import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { computeSessionContentSha256 } from "@prismshadow/rsi-protocol";

const SHA256_HEX = /^[a-f0-9]{64}$/;

/** Process-wide, so two store instances over one data dir cannot unlink a blob the other is writing. */
const DIGEST_LOCKS = new Map<string, Promise<unknown>>();

export type RsiBlobErrorCode = "invalid_sha256" | "digest_mismatch" | "unreadable";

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

  /** Blobs live at `<dataDir>/blobs/<sha256>.json`. */
  constructor(dataDir: string) {
    this.blobsDir = path.join(dataDir, "blobs");
  }

  withDigestLock<T>(sha256: string, work: () => Promise<T>): Promise<T> {
    const key = `${this.blobsDir}\0${sha256}`;
    const run = (DIGEST_LOCKS.get(key) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => undefined);
    DIGEST_LOCKS.set(key, tail);
    void tail.then(() => {
      if (DIGEST_LOCKS.get(key) === tail) DIGEST_LOCKS.delete(key);
    });
    return run;
  }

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
      if ((errnoOf(err) === "EEXIST" || errnoOf(err) === "EPERM") && (await exists(target))) return;
      throw err;
    }
  }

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

  async deleteBlob(contentSha256: string): Promise<void> {
    await rm(this.pathOf(contentSha256), { force: true });
  }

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

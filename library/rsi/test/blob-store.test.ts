/**
 * RsiBlobStore on a real temp directory.
 *
 * - Given records, writing them under their digest and reading them back returns the same
 *   records, from `<dataRoot>/rsi/blobs/<digest>.json`.
 * - Given the same content written again, even at once, nothing breaks and one file remains.
 * - Given a blob whose bytes were changed on disk, reading it throws instead of returning them.
 * - Given records that do not hash to the digest, the write is refused and leaves no file.
 * - Given a digest that is not 64 lowercase hex characters (a path, a traversal), every
 *   operation refuses it before touching the disk.
 * - Given a blob, deleting it removes the file, and deleting an absent one succeeds.
 */
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { computeSessionContentSha256 } from "@prismshadow/rsi-protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RsiBlobError, RsiBlobStore } from "../src/blob-store.js";
import { recordsOf } from "./helpers.js";

let root: string;
let store: RsiBlobStore;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "rsi-blobs-"));
  store = new RsiBlobStore(root);
});

afterEach(() => rm(root, { recursive: true, force: true }));

const blobsDir = () => path.join(root, "rsi", "blobs");

describe("RsiBlobStore", () => {
  it("round-trips records under their digest", async () => {
    const records = recordsOf("hello");
    const sha = computeSessionContentSha256(records);
    expect(await store.readRecords(sha)).toBeNull();

    await store.writeRecords(sha, records);
    expect(await store.readRecords(sha)).toEqual(records);
    expect(await readdir(blobsDir())).toEqual([`${sha}.json`]);
  });

  it("takes a repeated and a concurrent write of the same content as one blob, with no stray temp file", async () => {
    const records = recordsOf("twice");
    const sha = computeSessionContentSha256(records);
    await Promise.all([
      store.writeRecords(sha, records),
      store.writeRecords(sha, records),
      store.writeRecords(sha, records),
    ]);
    await store.writeRecords(sha, records);
    expect(await readdir(blobsDir())).toEqual([`${sha}.json`]);
    expect(await store.readRecords(sha)).toEqual(records);
  });

  it("throws on a blob whose bytes changed on disk, and on one that is not JSON", async () => {
    const records = recordsOf("original");
    const sha = computeSessionContentSha256(records);
    await store.writeRecords(sha, records);

    await writeFile(path.join(blobsDir(), `${sha}.json`), JSON.stringify(recordsOf("tampered")));
    await expect(store.readRecords(sha)).rejects.toMatchObject({ code: "digest_mismatch" });

    await writeFile(path.join(blobsDir(), `${sha}.json`), "{ not json");
    await expect(store.readRecords(sha)).rejects.toMatchObject({ code: "unreadable" });
  });

  it("refuses records that do not hash to the digest and writes nothing", async () => {
    const sha = computeSessionContentSha256(recordsOf("claimed"));
    await expect(store.writeRecords(sha, recordsOf("actual"))).rejects.toMatchObject({
      code: "digest_mismatch",
    });
    expect(await store.readRecords(sha)).toBeNull();
  });

  it.each([
    ["a traversal", "../../etc/passwd"],
    ["a path separator", `a/${"0".repeat(62)}`],
    ["uppercase hex", "A".repeat(64)],
    ["a short digest", "abc123"],
    ["an empty string", ""],
    ["a trailing newline", `${"a".repeat(64)}\n`],
  ])("refuses %s as a digest", async (_name, bad) => {
    for (const op of [
      () => store.writeRecords(bad, recordsOf("x")),
      () => store.writeRecords(bad, recordsOf("x"), { verified: true }),
      () => store.readRecords(bad),
      () => store.deleteBlob(bad),
    ]) {
      const err = await op().catch((e: unknown) => e);
      expect(err).toBeInstanceOf(RsiBlobError);
      expect(err).toMatchObject({ code: "invalid_sha256" });
    }
  });

  it("writeRecords with verified: true writes without re-hashing while still validating the digest format", async () => {
    const records = recordsOf("pre-verified");
    // A name the content does not hash to proves the write skipped the re-hash: an implementation
    // that recomputed would refuse it here instead of writing.
    const lying = "0".repeat(64);
    await store.writeRecords(lying, records, { verified: true });
    expect(await readdir(blobsDir())).toEqual([`${lying}.json`]);
    await expect(store.readRecords(lying)).rejects.toMatchObject({ code: "digest_mismatch" });
  });

  it("deletes a blob, and deleting one that is gone succeeds", async () => {
    const records = recordsOf("short-lived");
    const sha = computeSessionContentSha256(records);
    await store.writeRecords(sha, records);
    await store.deleteBlob(sha);
    expect(await store.readRecords(sha)).toBeNull();
    await expect(store.deleteBlob(sha)).resolves.toBeUndefined();
  });

  it("serializes one digest across store instances sharing a data root", async () => {
    // A re-assembled App builds another RsiBlobStore over the same root; the queue must span both.
    const other = new RsiBlobStore(root);
    const digest = "a".repeat(64);
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = store.withDigestLock(digest, async () => {
      order.push("first:start");
      await gate;
      order.push("first:end");
    });
    const second = other.withDigestLock(digest, async () => {
      order.push("second");
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(order).toEqual(["first:start"]);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(["first:start", "first:end", "second"]);
  });
});

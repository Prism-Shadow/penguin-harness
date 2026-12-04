import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { computeSessionContentSha256 } from "@prismshadow/rsi-protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RsiBlobError, RsiBlobStore } from "../src/store/blob-store.js";
import { recordsOf } from "./helpers.js";

let root: string;
let store: RsiBlobStore;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "rsi-blobs-"));
  store = new RsiBlobStore(root);
});

afterEach(() => rm(root, { recursive: true, force: true }));

const blobsDir = () => path.join(root, "blobs");

describe("RsiBlobStore", () => {
  it("round-trips records under their digest", async () => {
    const records = recordsOf("hello");
    const sha = computeSessionContentSha256(records);
    expect(await store.readRecords(sha)).toBeNull();
    await store.writeRecords(sha, records);
    expect(await store.readRecords(sha)).toEqual(records);
    expect(await readdir(blobsDir())).toEqual([`${sha}.json`]);
  });

  it("takes a repeated and a concurrent write of the same content as one blob", async () => {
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

  it("throws when the bytes on disk are not the named content", async () => {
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

  it("writes a pre-verified digest without rehashing, and a read still checks the bytes", async () => {
    const lying = "0".repeat(64);
    await store.writeRecords(lying, recordsOf("pre-verified"), { verified: true });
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

  it("serializes one digest across store instances that share a data dir", async () => {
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

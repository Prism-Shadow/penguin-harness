/**
 * `specialEntries`, `readZipEntries`, `zipFirstTopDirectory`, and `unzipBounded` backed by `yauzl`:
 * detects Unix symlinks and special files in standard and ZIP64 archives, verifies local-header
 * bounds, central CRC/length, backslash rejection, and incompressible 5 MiB DEFLATE entries.
 */
import crypto from "node:crypto";
import zlib from "node:zlib";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  MAX_FILE_BYTES,
  unzipBounded,
} from "@prismshadow/penguin-library-http/skill-import-limits";
import {
  specialEntries,
  zipFirstTopDirectory,
} from "@prismshadow/penguin-library-http/zip-entries";

/** Builds a minimal valid ZIP64 archive containing a single Unix entry with `unixMode`. */
function makeZip64Archive(entryName: string, unixMode: number): Uint8Array {
  const nameBuf = Buffer.from(entryName, "utf8");
  const dataBuf = Buffer.from("/etc/passwd", "utf8");
  const crc = zlib.crc32(dataBuf) >>> 0;
  // Local file header (30 + name + data)
  const lfh = Buffer.alloc(30 + nameBuf.length + dataBuf.length);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(45, 4); // version needed 4.5 (ZIP64)
  lfh.writeUInt16LE(0x0800, 6); // UTF-8
  lfh.writeUInt16LE(0, 8); // stored
  lfh.writeUInt32LE(crc, 14);
  lfh.writeUInt32LE(dataBuf.length, 18);
  lfh.writeUInt32LE(dataBuf.length, 22);
  lfh.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(lfh, 30);
  dataBuf.copy(lfh, 30 + nameBuf.length);

  // Central directory header (46 + name)
  const cdOffset = lfh.length;
  const cdh = Buffer.alloc(46 + nameBuf.length);
  cdh.writeUInt32LE(0x02014b50, 0);
  cdh.writeUInt16LE((3 << 8) | 45, 4); // Unix host (3), version 4.5
  cdh.writeUInt16LE(45, 6);
  cdh.writeUInt16LE(0x0800, 8);
  cdh.writeUInt16LE(0, 10);
  cdh.writeUInt32LE(crc, 16);
  cdh.writeUInt32LE(dataBuf.length, 20);
  cdh.writeUInt32LE(dataBuf.length, 24);
  cdh.writeUInt16LE(nameBuf.length, 28);
  cdh.writeUInt32LE((unixMode << 16) >>> 0, 38);
  cdh.writeUInt32LE(0, 42);
  nameBuf.copy(cdh, 46);

  // ZIP64 EOCD record (56 bytes)
  const zip64EocdOffset = cdOffset + cdh.length;
  const zip64Eocd = Buffer.alloc(56);
  zip64Eocd.writeUInt32LE(0x06064b50, 0);
  zip64Eocd.writeBigUInt64LE(44n, 4);
  zip64Eocd.writeUInt16LE(45, 12);
  zip64Eocd.writeUInt16LE(45, 14);
  zip64Eocd.writeBigUInt64LE(1n, 24);
  zip64Eocd.writeBigUInt64LE(1n, 32);
  zip64Eocd.writeBigUInt64LE(BigInt(cdh.length), 40);
  zip64Eocd.writeBigUInt64LE(BigInt(cdOffset), 48);

  // ZIP64 EOCD locator (20 bytes)
  const zip64Locator = Buffer.alloc(20);
  zip64Locator.writeUInt32LE(0x07064b50, 0);
  zip64Locator.writeUInt32LE(0, 4);
  zip64Locator.writeBigUInt64LE(BigInt(zip64EocdOffset), 8);
  zip64Locator.writeUInt32LE(1, 16);

  // Classic EOCD with ZIP64 sentinels (0xffff / 0xffffffff)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0xffff, 8);
  eocd.writeUInt16LE(0xffff, 10);
  eocd.writeUInt32LE(0xffffffff, 12);
  eocd.writeUInt32LE(0xffffffff, 16);

  return new Uint8Array(Buffer.concat([lfh, cdh, zip64Eocd, zip64Locator, eocd]));
}

describe("specialEntries", () => {
  it("detects Unix symlinks in standard zip archives and accepts regular files", async () => {
    const zip = zipSync({
      "ok.txt": [strToU8("hello"), { os: 3, attrs: (0o100644 << 16) >>> 0 }],
      "bad-link": [strToU8("/etc/passwd"), { os: 3, attrs: (0o120777 << 16) >>> 0 }],
    });

    await expect(specialEntries(zip)).resolves.toEqual(["bad-link"]);
  });

  it("detects Unix symlinks inside ZIP64 archives with 0xffffffff EOCD sentinels", async () => {
    const zip64 = makeZip64Archive("plugin/link.js", 0o120777);
    await expect(specialEntries(zip64)).resolves.toEqual(["plugin/link.js"]);
    await expect(zipFirstTopDirectory(zip64)).resolves.toBe("plugin");
  });

  it("fails closed on corrupt archives and broken local-header references", async () => {
    await expect(specialEntries(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).rejects.toThrow(
      /invalid or ambiguous central directory/i,
    );
    const badLocal = makeZip64Archive("ok.txt", 0o100644);
    badLocal[0] = 0x00; // corrupt local file header signature
    await expect(specialEntries(badLocal)).rejects.toThrow(/local file header/i);
  });
});

describe("unzipBounded integrity guards", () => {
  it("rejects trailing backslash entry names instead of treating them as directories", async () => {
    const zip = zipSync({ "notes\\": new Uint8Array([120]) });
    await expect(unzipBounded(zip)).rejects.toThrow(/invalid characters|backslash/i);
  });

  it("rejects central-directory CRC mismatches", async () => {
    const zip64 = makeZip64Archive("ok.txt", 0o100644);
    const lfhLen = 30 + Buffer.byteLength("ok.txt") + Buffer.byteLength("/etc/passwd");
    zip64[lfhLen + 16] = (zip64[lfhLen + 16]! ^ 0xff) & 0xff;
    await expect(unzipBounded(zip64)).rejects.toThrow(/CRC mismatch/i);
  });

  it("accepts a 5 MiB DEFLATE file even when compressedSize slightly exceeds 5 MiB", async () => {
    const payload = crypto.randomBytes(MAX_FILE_BYTES);
    const zip = zipSync({ "blob.bin": [new Uint8Array(payload), { level: 6 }] });
    expect(zip.byteLength).toBeGreaterThan(MAX_FILE_BYTES);
    const out = await unzipBounded(zip);
    expect(out["blob.bin"]?.byteLength).toBe(MAX_FILE_BYTES);
  });

  it("rejects undercounted central directories so trailing entries cannot be dropped silently", async () => {
    const zip = zipSync({ "a.txt": strToU8("one"), "b.txt": strToU8("two") });
    const tampered = new Uint8Array(zip);
    const eocdOffset = tampered.byteLength - 22;
    const view = new DataView(tampered.buffer, tampered.byteOffset, tampered.byteLength);
    // Undercount both per-disk and total entry counts from 2 to 1 while leaving cdSize intact.
    view.setUint16(eocdOffset + 8, 1, true);
    view.setUint16(eocdOffset + 10, 1, true);
    await expect(unzipBounded(tampered)).rejects.toThrow(/invalid or ambiguous central directory/i);
    await expect(specialEntries(tampered)).rejects.toThrow(
      /invalid or ambiguous central directory/i,
    );
  });

  it("decodes ordinary CP437 filenames while still preserving raw ASCII control bytes", async () => {
    // Build a non-UTF-8 ZIP entry whose raw name uses CP437 0x82 ('é') -> "café.md".
    const zip = zipSync({ "cafe.md": strToU8("hi") });
    const cp437 = new Uint8Array(zip);
    // Replace 'e' in both local header and central directory with CP437 0x82 ('é'), clearing UTF-8 flag.
    const view = new DataView(cp437.buffer, cp437.byteOffset, cp437.byteLength);
    view.setUint16(6, view.getUint16(6, true) & ~0x0800, true);
    cp437[30 + 3] = 0x82;
    const cdOffset = view.getUint32(cp437.byteLength - 22 + 16, true);
    view.setUint16(cdOffset + 8, view.getUint16(cdOffset + 8, true) & ~0x0800, true);
    cp437[cdOffset + 46 + 3] = 0x82;
    const out = await unzipBounded(cp437);
    expect(Object.keys(out)).toEqual(["café.md"]);
  });

  it("rejects unexplained gaps between central directory and EOCD and conflicting ZIP64 classic fields", async () => {
    const zip = zipSync({ "a.txt": strToU8("one") });
    const eocdOffset = zip.byteLength - 22;
    // Insert 8 unexplained gap bytes between the end of the central directory and the EOCD.
    const gapped = new Uint8Array(
      Buffer.concat([
        Buffer.from(zip.subarray(0, eocdOffset)),
        Buffer.alloc(8),
        Buffer.from(zip.subarray(eocdOffset)),
      ]),
    );
    await expect(unzipBounded(gapped)).rejects.toThrow(/invalid or ambiguous central directory/i);

    const zip64 = new Uint8Array(makeZip64Archive("ok.txt", 0o100644));
    const view = new DataView(zip64.buffer, zip64.byteOffset, zip64.byteLength);
    // Put a conflicting non-sentinel classic entry count (2 != 1) while ZIP64 locator says 1.
    view.setUint16(zip64.byteLength - 22 + 10, 2, true);
    await expect(unzipBounded(zip64)).rejects.toThrow(/invalid or ambiguous central directory/i);
  });

  it("rejects archives whose central-directory entries point to overlapping local-header ranges", async () => {
    const zip = zipSync({ "a.txt": strToU8("one"), "b.txt": strToU8("two") });
    const overlapping = new Uint8Array(zip);
    const view = new DataView(overlapping.buffer, overlapping.byteOffset, overlapping.byteLength);
    const cdOffset = view.getUint32(overlapping.byteLength - 22 + 16, true);
    const firstNameLen = view.getUint16(cdOffset + 28, true);
    const firstExtraLen = view.getUint16(cdOffset + 30, true);
    const firstCommentLen = view.getUint16(cdOffset + 32, true);
    const secondCdOffset = cdOffset + 46 + firstNameLen + firstExtraLen + firstCommentLen;
    // Point entry 2's relativeOffsetOfLocalHeader at entry 1's local header (offset 0).
    view.setUint32(secondCdOffset + 42, 0, true);
    await expect(unzipBounded(overlapping)).rejects.toThrow(/overlapping entry ranges/i);
    await expect(specialEntries(overlapping)).rejects.toThrow(/overlapping entry ranges/i);
  });
});

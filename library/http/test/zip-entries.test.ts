/**
 * `specialEntries` and `unzipBounded` backed by `adm-zip`: detects Unix symlinks and special files
 * in standard and ZIP64 archives, verifies local-header references, central CRC/length, and
 * backslash path rejections, and fails closed on corrupt or ambiguous central directories.
 */
import zlib from "node:zlib";
import AdmZip from "adm-zip";
import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  MAX_FILE_BYTES,
  unzipBounded,
} from "@prismshadow/penguin-library-http/skill-import-limits";
import { specialEntries } from "@prismshadow/penguin-library-http/zip-entries";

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
  it("detects Unix symlinks in standard zip archives and accepts regular files", () => {
    const zip = new AdmZip();
    zip.addFile("ok.txt", Buffer.from("hello"), "", 0o100644);
    const link = zip.addFile("bad-link", Buffer.from("/etc/passwd"), "", 0o120777);
    link.header.made = (3 << 8) | 20;
    link.header.attr = (0o120777 << 16) >>> 0;

    expect(specialEntries(new Uint8Array(zip.toBuffer()))).toEqual(["bad-link"]);
  });

  it("detects Unix symlinks inside ZIP64 archives with 0xffffffff EOCD sentinels", () => {
    const zip64 = makeZip64Archive("plugin/link.js", 0o120777);
    expect(specialEntries(zip64)).toEqual(["plugin/link.js"]);
  });

  it("fails closed on corrupt archives and broken local-header references", () => {
    expect(() => specialEntries(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toThrow(
      /invalid or ambiguous central directory/i,
    );
    const badLocal = makeZip64Archive("ok.txt", 0o100644);
    badLocal[0] = 0x00; // corrupt local file header signature
    expect(() => specialEntries(badLocal)).toThrow(/invalid local file header/i);
  });
});

describe("unzipBounded integrity guards", () => {
  it("rejects trailing backslash entry names instead of treating them as directories", () => {
    const zip = zipSync({ "notes\\": new Uint8Array([120]) });
    expect(() => unzipBounded(zip)).toThrow(/backslash/i);
  });

  it("rejects central-directory CRC mismatches", () => {
    const zip64 = makeZip64Archive("ok.txt", 0o100644);
    // Flip a bit in the central-directory CRC field (offset = lfh.length + 16).
    const lfhLen = 30 + Buffer.byteLength("ok.txt") + Buffer.byteLength("/etc/passwd");
    zip64[lfhLen + 16] = (zip64[lfhLen + 16]! ^ 0xff) & 0xff;
    expect(() => unzipBounded(zip64)).toThrow(/CRC mismatch/i);
  });

  it("accepts a 5 MiB DEFLATE file even when compressedSize slightly exceeds 5 MiB", () => {
    const payload = Buffer.alloc(MAX_FILE_BYTES);
    // Deterministic high-entropy bytes so DEFLATE adds framing overhead (> MAX_FILE_BYTES).
    for (let i = 0; i < payload.length; i++) {
      payload[i] = ((i * 1103515245 + 12345) >>> 16) & 0xff;
    }
    const zip = new AdmZip();
    const entry = zip.addFile("blob.bin", payload);
    entry.header.method = 8; // DEFLATE
    const buf = zip.toBuffer();
    const out = unzipBounded(new Uint8Array(buf));
    expect(out["blob.bin"]?.byteLength).toBe(MAX_FILE_BYTES);
  });
});

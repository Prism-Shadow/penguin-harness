/**
 * What a picked image's leading bytes say (image-header.ts).
 *
 * Given a phone photo whose EXIF says it was taken upright (Orientation 6), its orientation is
 *   read, whichever byte order the camera wrote the EXIF in.
 * Given a JPEG without EXIF, bytes that are not a JPEG, or a header cut short, the photo counts as
 *   stored as shown.
 * Given a HEIC photo, its container says so; an AVIF, which browsers decode, does not count.
 * Given a HEIC photo whose media type the browser left empty, its name says so.
 */
import { describe, expect, it } from "vitest";
import { isHeifBytes, isHeifName, jpegOrientation } from "../src/lib/attachment-tray/image-header";

/** A JPEG's leading segments: SOI, an APP1 EXIF segment with one Orientation entry, then SOS. */
function jpegWithOrientation(orientation: number, littleEndian: boolean): Uint8Array {
  const tiff = new DataView(new ArrayBuffer(26));
  tiff.setUint16(0, littleEndian ? 0x4949 : 0x4d4d);
  tiff.setUint16(2, 42, littleEndian);
  tiff.setUint32(4, 8, littleEndian); // IFD0 right after the header
  tiff.setUint16(8, 1, littleEndian); // one entry
  tiff.setUint16(10, 0x0112, littleEndian); // Orientation
  tiff.setUint16(12, 3, littleEndian); // SHORT
  tiff.setUint32(14, 1, littleEndian);
  tiff.setUint16(18, orientation, littleEndian);
  const body = [..."Exif\0\0"].map((c) => c.charCodeAt(0)).concat([...new Uint8Array(tiff.buffer)]);
  const length = body.length + 2;
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe1,
    length >> 8,
    length & 0xff,
    ...body,
    0xff,
    0xda,
    0x00,
    0x02,
  ]);
}

function ftyp(major: string, compatible: string[]): Uint8Array {
  const brands = [major, "\0\0\0\0", ...compatible].join("");
  const size = 8 + brands.length;
  return new Uint8Array([
    0,
    0,
    0,
    size,
    ...[..."ftyp"].map((c) => c.charCodeAt(0)),
    ...[...brands].map((c) => c.charCodeAt(0)),
  ]);
}

describe("image header", () => {
  it("reads the orientation of a photo taken upright, in either EXIF byte order", () => {
    expect(jpegOrientation(jpegWithOrientation(6, false))).toBe(6);
    expect(jpegOrientation(jpegWithOrientation(8, true))).toBe(8);
  });

  it("counts a JPEG without EXIF, other bytes, and a cut header as stored as shown", () => {
    expect(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02]))).toBe(1);
    expect(jpegOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBe(1);
    expect(jpegOrientation(jpegWithOrientation(6, false).subarray(0, 20))).toBe(1);
  });

  it("knows a HEIC photo by its container, and leaves an AVIF alone", () => {
    expect(isHeifBytes(ftyp("heic", ["mif1", "heic"]))).toBe(true);
    expect(isHeifBytes(ftyp("mif1", ["heic"]))).toBe(true);
    expect(isHeifBytes(ftyp("avif", ["mif1", "miaf"]))).toBe(false);
    expect(isHeifBytes(jpegWithOrientation(1, false))).toBe(false);
  });

  it("knows a HEIC photo by its name when the browser gave it no type", () => {
    expect(isHeifName("", "IMG_0001.HEIC")).toBe(true);
    expect(isHeifName("image/heif", "photo")).toBe(true);
    expect(isHeifName("", "IMG_0001.jpg")).toBe(false);
    expect(isHeifName("image/jpeg", "IMG_0001.heic")).toBe(false);
  });
});

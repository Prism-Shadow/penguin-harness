/**
 * What a picked image's leading bytes say before anything is decoded: the EXIF orientation of a
 * JPEG, and whether the file is a HEIF container (a HEIC photo).
 *
 * Both decide what happens to a phone photo. A phone held upright saves its sensor's landscape
 * frame plus an Orientation tag; a decoder that honours the tag shows it upright, but a copy
 * sent byte for byte leaves the turn to whoever reads it next, and not every vision API does.
 * And a HEIC photo is what many phones save by default: Safari decodes it, Chrome and Firefox do
 * not, so whether it can be read decides between converting it and saying why it cannot be.
 *
 * Pure functions over a byte prefix (HEADER_BYTES is enough for both), so they are tested without
 * a decoder.
 */

/** Leading bytes read from a picked image: the APP1 (EXIF) segment sits within the first 64 KB. */
export const HEADER_BYTES = 64 * 1024;

/** ISO base media brands of HEIF still images (HEIC and its variants); AVIF is excluded — browsers decode it. */
const HEIF_BRANDS: ReadonlySet<string> = new Set([
  "heic",
  "heix",
  "heim",
  "heis",
  "hevc",
  "hevx",
  "hevm",
  "hevs",
  "mif1",
  "msf1",
]);

/** File name extensions of HEIF photos, for a file whose media type the browser left empty. */
const HEIF_EXTENSIONS = /\.(heic|heif)$/i;

/** Media types a browser or a phone names a HEIF photo by. */
const HEIF_TYPES: ReadonlySet<string> = new Set([
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);

/**
 * The EXIF Orientation of a JPEG (1–8), or 1 when the bytes are not a JPEG, carry no EXIF, or the
 * tag is missing or out of range. 1 means stored as shown; 5–8 swap width and height.
 */
export function jpegOrientation(bytes: Uint8Array): number {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return 1;
    const marker = bytes[at + 1]!;
    // Start of scan or end of image: the metadata segments are behind us.
    if (marker === 0xda || marker === 0xd9) return 1;
    const length = view.getUint16(at + 2);
    if (length < 2) return 1;
    if (marker === 0xe1) {
      const orientation = exifOrientation(view, at + 4, Math.min(bytes.length, at + 2 + length));
      if (orientation !== null) return orientation;
    }
    at += 2 + length;
  }
  return 1;
}

/** The Orientation tag of an APP1 segment's body at [start, end), or null when it is not EXIF. */
function exifOrientation(view: DataView, start: number, end: number): number | null {
  // "Exif\0\0", then a TIFF header.
  if (end - start < 14) return null;
  const sig = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
  for (let i = 0; i < sig.length; i++) if (view.getUint8(start + i) !== sig[i]) return null;
  const tiff = start + 6;
  const order = view.getUint16(tiff);
  if (order !== 0x4949 && order !== 0x4d4d) return null;
  const little = order === 0x4949;
  const ifd = tiff + view.getUint32(tiff + 4, little);
  if (ifd + 2 > end) return null;
  const entries = view.getUint16(ifd, little);
  for (let i = 0; i < entries; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) return null;
    if (view.getUint16(entry, little) === 0x0112) {
      const value = view.getUint16(entry + 8, little);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

/** Whether the bytes open an ISO base media `ftyp` box naming a HEIF still-image brand. */
export function isHeifBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const ascii = (from: number) => String.fromCharCode(...bytes.subarray(from, from + 4));
  if (ascii(4) !== "ftyp") return false;
  const boxSize = Math.min(
    bytes.length,
    ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0,
  );
  const major = ascii(8);
  // An AVIF lists `mif1` among its compatible brands too, and browsers decode it.
  if (major === "avif" || major === "avis") return false;
  if (HEIF_BRANDS.has(major)) return true;
  // Compatible brands follow the major brand and its 4-byte minor version.
  for (let at = 16; at + 4 <= boxSize; at += 4) if (HEIF_BRANDS.has(ascii(at))) return true;
  return false;
}

/** Whether a picked file names itself a HEIF photo, by media type or, when that is empty, by extension. */
export function isHeifName(type: string, name: string): boolean {
  return HEIF_TYPES.has(type.toLowerCase()) || (type === "" && HEIF_EXTENSIONS.test(name));
}

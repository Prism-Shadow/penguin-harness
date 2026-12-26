/**
 * A font file as it arrives at the server: untrusted bytes. It is kept only when its first bytes,
 * its table directory and the tables every font has agree with one of the three formats. A WOFF2's
 * tables are packed; they are unpacked in memory, up to a bound, to read its name and its licence
 * bits, and thrown away again.
 */
import { promisify } from "node:util";
import { brotliDecompress } from "node:zlib";
import {
  fontFacts,
  fontFormat,
  sfntTables,
  type FontFacts,
  type FontFormat,
} from "./font-facts.js";

const unpack = promisify(brotliDecompress);

/** The most a WOFF2 may unpack to: a whole Chinese family is under half of it. */
const UNPACKED_MAX_BYTES = 128 * 1024 * 1024;

/** WOFF2's table names by number (W3C WOFF2, "Known Table Tags"); 63 means the name follows. */
const TAGS = (
  "cmap|head|hhea|hmtx|maxp|name|OS/2|post|cvt |fpgm|glyf|loca|prep|CFF |VORG|EBDT|EBLC|gasp|hdmx|kern|LTSH|" +
  "PCLT|VDMX|vhea|vmtx|BASE|GDEF|GPOS|GSUB|EBSC|JSTF|MATH|CBDT|CBLC|COLR|CPAL|SVG |sbix|acnt|avar|bdat|bloc|" +
  "bsln|cvar|fdsc|feat|fmtx|fvar|gvar|hsty|just|lcar|mort|morx|opbd|prop|trak|Zapf|Silf|Glat|Gloc|Feat|Sill"
).split("|");

async function woff2Tables(file: Buffer): Promise<Map<string, Uint8Array> | null> {
  if (file.readUInt32BE(8) !== file.length) return null;
  const count = file.readUInt16BE(12);
  const packed = file.readUInt32BE(20);
  let at = 48;
  /** The format's own variable-length number: seven bits a byte, five bytes at most. */
  const number = () => {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = file.readUInt8(at++);
      value = value * 128 + (byte & 127);
      if (byte < 128) return value;
    }
    throw new RangeError("number too long");
  };
  const parts: { tag: string; length: number }[] = [];
  let whole = 0;
  try {
    for (let i = 0; i < count; i++) {
      const flags = file.readUInt8(at++);
      let tag = TAGS[flags & 63];
      if (tag === undefined) {
        tag = file.toString("latin1", at, at + 4);
        at += 4;
      }
      const own = number();
      const version = flags >> 6;
      const changed = tag === "glyf" || tag === "loca" ? version !== 3 : version !== 0;
      const length = changed ? number() : own;
      parts.push({ tag, length });
      whole += length;
    }
  } catch {
    return null;
  }
  if (count === 0 || at + packed > file.length || whole > UNPACKED_MAX_BYTES) return null;
  const body = await unpack(file.subarray(at, at + packed), { maxOutputLength: whole + 1 }).catch(
    () => null,
  );
  if (body === null || body.length !== whole) return null;
  const tables = new Map<string, Uint8Array>();
  let start = 0;
  for (const { tag, length } of parts) {
    tables.set(tag, body.subarray(start, start + length));
    start += length;
  }
  return tables;
}

/** The file's format and what it says of itself; null when it is not a font this app takes. */
export async function readFontFile(
  file: Buffer,
): Promise<(FontFacts & { format: FontFormat }) | null> {
  const format = fontFormat(file);
  if (format === null) return null;
  const tables = format === "woff2" ? await woff2Tables(file) : sfntTables(file);
  const facts = tables === null ? null : fontFacts(tables);
  return facts === null ? null : { format, ...facts };
}

/**
 * What a font file says of itself, read from its own tables and from nothing else: the page reads
 * it before a file leaves the device, the server before it keeps one. Every offset is checked
 * against the file's length, so a broken or made-up file is refused here and never thrown on.
 * Nothing in a font is run: browsers check the file once more before they draw with it.
 */

/** A file the account keeps, at most; and all of an account's together. */
export const FONT_MAX_BYTES = 32 * 1024 * 1024;
export const FONTS_MAX_BYTES = 100 * 1024 * 1024;

/** A font's upload: its file is the body, so the body may be as large as a font. */
export const isFontUpload = (method: string, path: string): boolean =>
  method === "POST" && path === "/api/me/fonts";

export type FontFormat = "ttf" | "otf" | "woff2";

export interface FontFacts {
  /** The family's name, or "" when the file names none. */
  family: string;
  /** 1 to 1000; 400 when the file does not say. */
  weight: number;
  italic: boolean;
  /** One file with every weight. */
  variable: boolean;
  /** Its maker allows it on the device it is licensed for and nowhere else (OS/2 `fsType`). */
  restricted: boolean;
}

const tagAt = (view: DataView, at: number) =>
  String.fromCharCode(
    view.getUint8(at),
    view.getUint8(at + 1),
    view.getUint8(at + 2),
    view.getUint8(at + 3),
  );

/** The format the first bytes name; null for anything else, a collection (`ttcf`) included. */
export function fontFormat(bytes: Uint8Array): FontFormat | null {
  if (bytes.length < 48) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = tagAt(view, 0);
  if (tag === "wOF2") return "woff2";
  if (tag === "OTTO") return "otf";
  return tag === "true" || view.getUint32(0) === 0x00010000 ? "ttf" : null;
}

/** The tables of a TTF or OTF; null when the directory does not fit the file. */
export function sfntTables(bytes: Uint8Array): Map<string, Uint8Array> | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(4);
  if (count === 0 || 12 + count * 16 > bytes.length) return null;
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const start = view.getUint32(at + 8);
    const length = view.getUint32(at + 12);
    if (start + length > bytes.length) return null;
    tables.set(tagAt(view, at), bytes.subarray(start, start + length));
  }
  return tables;
}

/** What the tables say; null when one that every font has is missing. */
export function fontFacts(tables: ReadonlyMap<string, Uint8Array>): FontFacts | null {
  for (const tag of ["cmap", "head", "hhea", "hmtx", "maxp"]) if (!tables.has(tag)) return null;
  const os2 = tables.get("OS/2");
  const view = os2 && new DataView(os2.buffer, os2.byteOffset, os2.byteLength);
  const known = view !== undefined && view.byteLength >= 64;
  const weight = known ? view.getUint16(4) : 400;
  return {
    family: familyName(tables.get("name")),
    weight: weight >= 1 && weight <= 1000 ? weight : 400,
    italic: known && (view.getUint16(62) & 1) === 1,
    variable: tables.has("fvar"),
    restricted: known && (view.getUint16(8) & 0xf) === 2,
  };
}

/** The typographic family (16) before the plain one (1), English before the others. */
function familyName(table: Uint8Array | undefined): string {
  if (table === undefined || table.length < 6) return "";
  const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const strings = view.getUint16(4);
  let best = { rank: 0, name: "" };
  for (let i = 0; i < view.getUint16(2) && 6 + (i + 1) * 12 <= table.length; i++) {
    const at = 6 + i * 12;
    const [platform, language, id] = [0, 4, 6].map((by) => view.getUint16(at + by));
    // Windows' records only: they are UTF-16, and every font a browser takes has them.
    if (platform !== 3 || (id !== 1 && id !== 16)) continue;
    const start = strings + view.getUint16(at + 10);
    const length = view.getUint16(at + 8);
    if (start + length > table.length) continue;
    const rank = (id === 16 ? 2 : 1) + (language === 0x409 ? 4 : 0);
    if (rank <= best.rank) continue;
    let name = "";
    for (let c = start; c + 1 < start + length; c += 2) {
      name += String.fromCharCode(view.getUint16(c));
    }
    best = { rank, name: fontName(name) };
  }
  return best.name;
}

/** A name as it is kept and shown: one line, no control or direction marks, 80 characters. */
export function fontName(raw: string): string {
  return raw
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

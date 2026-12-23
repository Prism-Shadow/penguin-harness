/**
 * Icons: a plugin's, in its package, and the copy an install writes beside every Skill and hook
 * package it ships (`icon.<ext>`), or a user-authored Skill's own; and a plugin's full-colour icon
 * (its card's `colorIcon`), which nothing copies. An icon is an image — SVG, PNG,
 * JPEG, WebP, GIF or AVIF, recognised by its bytes (./icon-format.ts) — of at most
 * MAX_ICON_BYTES; an SVG must also pass the deny-list and is marked `tint` when monochrome
 * (./icon-svg.ts). Anything else costs its owner the icon (the UI's glyph for the kind), never
 * the page its safety: the Web App only ever draws an icon as an image, from a URL the server
 * serves it at.
 */
import fs from "node:fs";
import path from "node:path";
import {
  ICON_EXTENSIONS_TEXT,
  ICON_FILE_NAMES,
  MAX_ICON_BYTES,
  iconFormatOfName,
  sniffIconFormat,
} from "./icon-format.js";
import type { IconFormat } from "./icon-format.js";
import { isSafeIconSvg, isTintableSvg } from "./icon-svg.js";
import { isAbsent } from "./kept-read.js";

/** An icon that reads clean: its format (from its bytes), its bytes, and whether it takes the text colour. */
export interface IconImage {
  format: IconFormat;
  bytes: Uint8Array;
  /** A monochrome SVG (every paint `currentColor` or `none`): drawn as a mask in the text colour. Otherwise drawn as itself. */
  tint: boolean;
}

/**
 * Checks an icon's bytes against the name they came under: a format the name claims, bytes of
 * that same format, at most MAX_ICON_BYTES, and for an SVG nothing the deny-list names. The
 * problem says which of those failed, for a warning.
 */
export function iconImage(
  bytes: Uint8Array,
  name: string,
): { icon: IconImage } | { problem: string } {
  if (bytes.byteLength > MAX_ICON_BYTES) {
    return { problem: `is larger than ${MAX_ICON_BYTES / 1024} KB` };
  }
  const claimed = iconFormatOfName(name);
  if (claimed === null) return { problem: `is not a ${ICON_EXTENSIONS_TEXT} file` };
  const format = sniffIconFormat(bytes);
  if (format !== claimed) {
    return {
      problem:
        format === null
          ? `is not a ${claimed.toUpperCase()} image (its bytes are no image format an icon may be)`
          : `is named as ${claimed.toUpperCase()} but its bytes are ${format.toUpperCase()}`,
    };
  }
  if (format !== "svg") return { icon: { format, bytes, tint: false } };
  const text = new TextDecoder().decode(bytes);
  if (!isSafeIconSvg(text)) {
    return {
      problem:
        "is not a plain SVG (script, animation, event handlers, links and external references are refused)",
    };
  }
  return { icon: { format, bytes, tint: isTintableSvg(text) } };
}

/**
 * A plain file's bytes when it is one (a symlink is not followed) within the size cap; why not
 * otherwise, and null when there is no such file. Throws when the file is there and will not read.
 */
function readPlainFile(file: string): { bytes: Uint8Array } | { problem: string } | null {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(file);
  } catch (err) {
    if (isAbsent(err)) return null;
    throw err;
  }
  if (!stat.isFile()) return { problem: "is not a plain file" };
  if (stat.size > MAX_ICON_BYTES) return { problem: `is larger than ${MAX_ICON_BYTES / 1024} KB` };
  return { bytes: new Uint8Array(fs.readFileSync(file)) };
}

/**
 * A package's icon: the file its card's `icon` names, else the first of ICON_FILE_NAMES at the
 * package root. Read only when the file stays inside the package (a symlink is not followed) and
 * reads clean (iconImage); otherwise no icon (the UI's puzzle glyph), with a warning saying why.
 * A package with no icon at all has none, silently.
 */
export function readPluginIcon(
  dir: string,
  declared: string | undefined,
): { icon?: IconImage; warnings: string[] } {
  if (declared === undefined) {
    for (const name of ICON_FILE_NAMES) {
      const read = readPlainFile(path.join(dir, name));
      if (read === null) continue;
      if ("problem" in read) return { warnings: [`${name} ${read.problem}; ignored`] };
      const checked = iconImage(read.bytes, name);
      if ("problem" in checked) return { warnings: [`${name} ${checked.problem}; ignored`] };
      return { icon: checked.icon, warnings: [] };
    }
    return { warnings: [] };
  }
  return readDeclaredIcon(dir, declared, `card.icon (${declared})`);
}

/** The file a card's key names, read when it stays inside the package and reads clean. */
function readDeclaredIcon(
  dir: string,
  declared: string,
  key: string,
): { icon?: IconImage; warnings: string[] } {
  const abs = path.resolve(dir, declared);
  const inside = path.relative(dir, abs);
  if (inside === "" || inside.startsWith("..") || path.isAbsolute(inside)) {
    return { warnings: [`${key} is not a file inside the package; ignored`] };
  }
  const read = readPlainFile(abs);
  if (read === null) return { warnings: [`${key} does not exist; ignored`] };
  if ("problem" in read) return { warnings: [`${key} ${read.problem}; ignored`] };
  const checked = iconImage(read.bytes, declared);
  if ("problem" in checked) return { warnings: [`${key} ${checked.problem}; ignored`] };
  return { icon: checked.icon, warnings: [] };
}

/**
 * A package's full-colour icon: the file its card's `colorIcon` names, read as `icon` is, and
 * never a monochrome SVG — that is a mark, which belongs in `icon`. Nothing is looked up when the
 * card names none.
 */
export function readPluginColorIcon(
  dir: string,
  declared: string | undefined,
): { icon?: IconImage; warnings: string[] } {
  if (declared === undefined) return { warnings: [] };
  const key = `card.colorIcon (${declared})`;
  const read = readDeclaredIcon(dir, declared, key);
  if (read.icon?.tint === true) {
    return { warnings: [`${key} is a monochrome SVG, which belongs in icon; ignored`] };
  }
  return read;
}

/**
 * The icon an installed Skill or hook package carries in its directory: the first of
 * ICON_FILE_NAMES there that is a plain file (a symlink is not followed) and reads clean. An
 * `icon.svg` written by an install before icons came in other formats is one of them, read the
 * same way. Undefined when there is none: the UI then draws the kind's glyph. Read at once: it is
 * a small file, and a list reads one per package. `unsure` is called when one is there and would
 * not read (./kept-read.ts).
 */
export function readInstalledIconNow(dir: string, unsure?: () => void): IconImage | undefined {
  for (const name of ICON_FILE_NAMES) {
    let read: ReturnType<typeof readPlainFile>;
    try {
      read = readPlainFile(path.join(dir, name));
    } catch (err) {
      if (!isAbsent(err)) unsure?.();
      continue;
    }
    if (read === null || "problem" in read) continue;
    const checked = iconImage(read.bytes, name);
    if ("icon" in checked) return checked.icon;
  }
  return undefined;
}

/** {@link readInstalledIconNow}, for a caller that awaits it. */
export async function readInstalledIcon(dir: string): Promise<IconImage | undefined> {
  return readInstalledIconNow(dir);
}

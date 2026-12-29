/**
 * Where a font of the reader's own comes from: the files their account keeps, grouped into
 * families, and the fonts installed on this device, where the browser tells. What is chosen from
 * either is an `OwnFont`: names, ids and numbers, never a piece of a style sheet.
 */
import type { StoredFont } from "@prismshadow/penguin-server/api";
import {
  FONT_MAX_BYTES,
  fontFacts,
  fontFormat,
  sfntTables,
} from "@prismshadow/penguin-library-auth/font-facts";
import type { OwnFont } from "@prismshadow/penguin-kit/boot";

export const FONT_FILE_TYPES = ".ttf,.otf,.woff2";

/** A font as it is offered: one row, whatever number of cuts it has. */
export type FontSource = Omit<OwnFont, "scale"> & {
  /** What the row calls it. */
  label: string;
};

/** Among a family's upright cuts, the one nearest regular and the one nearest bold. */
function cuts<T>(all: readonly T[], weight: (cut: T) => number, italic: (cut: T) => boolean) {
  const upright = all.filter((cut) => !italic(cut));
  const nearest = (to: number, from: readonly T[]) =>
    [...from].sort((a, b) => Math.abs(weight(a) - to) - Math.abs(weight(b) - to))[0];
  const plain = nearest(400, upright.length > 0 ? upright : all)!;
  const heavy = upright.filter((cut) => cut !== plain && weight(cut) >= 600);
  return { plain, bold: nearest(700, heavy) };
}

export interface KeptFamily {
  source: FontSource;
  files: StoredFont[];
  size: number;
}

/**
 * The account's files, one entry to a family, in the order the families came. Files come oldest
 * first; of two that hold the same cut the newer one is used, since it was added to replace it.
 */
export function keptFamilies(fonts: readonly StoredFont[]): KeptFamily[] {
  const families = new Map<string, StoredFont[]>();
  for (const font of fonts) families.set(font.name, [...(families.get(font.name) ?? []), font]);
  return [...families].map(([name, files]) => {
    const { plain, bold } = cuts(
      [...files].reverse(),
      (font) => font.weight,
      (font) => font.italic,
    );
    return {
      files,
      size: files.reduce((sum, font) => sum + font.size, 0),
      source: {
        label: name,
        name,
        file: plain.id,
        ...(plain.variable ? { variable: true } : bold !== undefined ? { bold: bold.id } : {}),
      },
    };
  });
}

/** One installed cut, as `queryLocalFonts` names it. */
export interface InstalledCut {
  family: string;
  fullName: string;
  style: string;
}

const WEIGHTS: ReadonlyArray<readonly [RegExp, number]> = [
  [/semi ?bold|demi/i, 600],
  [/extra ?bold|ultra ?bold|heavy/i, 800],
  [/bold/i, 700],
  [/black/i, 900],
  [/extra ?light|ultra ?light|thin/i, 200],
  [/light/i, 300],
  [/medium/i, 500],
];
const weightOf = (style: string) => WEIGHTS.find(([words]) => words.test(style))?.[1] ?? 400;

/** A name that can stand in a style sheet's string as it is, as the server takes one. */
export const isFontName = (name: string): boolean =>
  /^[^"\\<>\p{Cc}\p{Cf}]{1,80}$/u.test(name) && name.trim() === name && !/\s\s/.test(name);

/** The device's fonts, one entry to a family, by name. */
export function installedFamilies(all: readonly InstalledCut[]): FontSource[] {
  const families = new Map<string, InstalledCut[]>();
  for (const cut of all) {
    // A family that starts with a dot is the system's own and not for documents.
    if (!isFontName(cut.fullName) || !isFontName(cut.family) || cut.family.startsWith("."))
      continue;
    const known = families.get(cut.family);
    if (known === undefined) families.set(cut.family, [cut]);
    else known.push(cut);
  }
  return [...families]
    .map(([family, of]) => {
      const { plain, bold } = cuts(
        of,
        (cut) => weightOf(cut.style),
        (cut) => /italic|oblique/i.test(cut.style),
      );
      return {
        label: family,
        name: plain.fullName === `${family} Regular` ? family : plain.fullName,
        ...(bold !== undefined ? { bold: bold.fullName } : {}),
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

type Query = () => Promise<InstalledCut[]>;
const query = (): Query | undefined =>
  (globalThis as { queryLocalFonts?: Query }).queryLocalFonts?.bind(globalThis);

/** Whether the browser can list what is installed. */
export const canListInstalled = (): boolean => query() !== undefined;

/**
 * Whether a page can be written in an installed font at all: Safari knows only the fonts that come
 * with the system, and on a phone there are no others.
 */
export function canUseInstalled(
  agent = navigator.userAgent,
  touch = navigator.maxTouchPoints,
): boolean {
  if (/iPhone|iPad|iPod|Android/.test(agent) || (/Macintosh/.test(agent) && touch > 1))
    return false;
  return canListInstalled() || !/Safari/.test(agent) || /Chrome|Chromium|Electron/.test(agent);
}

/** Lists the device's fonts; the browser may ask first. `denied`: the answer was no. */
export async function listInstalled(): Promise<FontSource[] | "denied" | "failed"> {
  try {
    const families = installedFamilies((await query()?.()) ?? []);
    return families.length > 0 ? families : "denied";
  } catch (error) {
    return (error as DOMException).name === "NotAllowedError" ? "denied" : "failed";
  }
}

/** What stands against a file, told before it leaves the device; the server looks again. */
export async function refusalOf(file: File): Promise<"large" | "not-a-font" | "restricted" | null> {
  if (file.size > FONT_MAX_BYTES) return "large";
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = fontFormat(bytes);
  if (format === null) return "not-a-font";
  // A WOFF2's tables are packed: the server opens them.
  if (format === "woff2") return null;
  const tables = sfntTables(bytes);
  const facts = tables === null ? null : fontFacts(tables);
  return facts === null ? "not-a-font" : facts.restricted ? "restricted" : null;
}

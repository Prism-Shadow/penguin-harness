/**
 * How much of its text a closed place has room for. Its sentence shows whole or not at all, and
 * the names of what it holds as far as they fit: nothing is cut in the middle. Widths are
 * estimated, on the safe side; the sizes are those of map.css.
 */
import { clamp } from "./geometry";
import type { Size } from "./geometry";

const WIDE = /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/;

/** The width of `text` in a typeface of `size` px. */
export function textWidth(text: string, size: number): number {
  let ems = 0;
  for (const letter of text)
    ems += WIDE.test(letter)
      ? 1
      : /[\sfijlrt.,:;'’()/-]/.test(letter)
        ? 0.33
        : /[A-Zmw]/.test(letter)
          ? 0.72
          : 0.56;
  return ems * size;
}

/** How many lines `text` takes in `width` px; words do not share a line perfectly. */
export function lineCount(text: string, width: number, size: number): number {
  const length = textWidth(text, size);
  return length <= width ? 1 : Math.ceil((length * 1.08) / width);
}

export type TextRole = "region" | "capability" | "other";

/** The size of a closed place's name; `k` as in `cardText`. */
export function nameSizeOf(role: TextRole, k: number): number {
  if (role === "region") return clamp(k * 16, 13, 30);
  return role === "capability" ? clamp(k * 15, 13, 22) : clamp(k * 13, 13, 18);
}

export interface CardText {
  /** Whether its sentence shows. */
  sentence: boolean;
  /** How many of the names it holds show, from the first. */
  names: number;
}

/** How many names fit as chips in `width` by `height`, leaving room to count the rest. */
export function namesThatFit(
  names: readonly string[],
  width: number,
  height: number,
  size: number,
): number {
  const look = { size, height: size * 1.7 + 2, gap: size * 0.45, sides: size + 2 };
  const rows = Math.floor((height + look.gap) / (look.height + look.gap));
  if (rows < 1) return 0;
  const fit = (limit: number) => {
    let row = 1;
    let x = 0;
    for (let index = 0; index < names.length; index++) {
      const chip = Math.min(width, textWidth(names[index]!, look.size) + look.sides);
      if (x > 0 && x + chip > (row === rows ? limit : width)) {
        if (++row > rows) return index;
        x = 0;
      }
      if (row === rows && x + chip > limit) return index;
      x += chip + look.gap;
    }
    return names.length;
  };
  return fit(width) === names.length ? names.length : fit(width - size * 3.4);
}

/**
 * The text of a card `box` px large that is `k` times the size it was first seen at. A
 * capability's name stands beside its icon; a region is seen from the start, so `k` is the map's
 * own scale.
 */
export function cardText(
  { title, sentence, names }: { title: string; sentence: string; names: readonly string[] },
  box: Size,
  k: number,
  role: TextRole,
): CardText {
  const pad = role === "region" ? clamp(k * 18, 10, 26) : clamp(k * 11, 8, 18);
  const width = box.w - 2 * pad - 2;
  const nameSize = nameSizeOf(role, k);
  const lineSize = clamp(k * 12, 12, 14);
  const heading =
    role === "capability" ? 44 : Math.min(2, lineCount(title, width, nameSize)) * nameSize * 1.3;
  let left = box.h - 2 * pad - heading;
  const need = lineCount(sentence, width, lineSize) * lineSize * 1.45 + 4;
  if (need > left) return { sentence: false, names: 0 };
  left -= need + 10;
  return { sentence: true, names: namesThatFit(names, width, left, clamp(k * 5, 12, 13)) };
}

/**
 * How much of its text a closed place has room for. Its sentence shows whole or not at all; then
 * come the names of what it holds or, on a place that holds nothing, where it is in the code and
 * what it goes with, as far as they fit: nothing is cut in the middle. Widths are estimated, on
 * the safe side; the sizes are those of map.css.
 */
import { clamp } from "./geometry";
import type { Size } from "./geometry";

const WIDE = /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/;
const WORDS =
  /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]\s*|[^\s\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]+\s*/g;

/** Letters by width, in ems, as in Noto Sans: the widest of the typefaces the site may get. */
const LETTERS: readonly [RegExp, number][] = [
  [WIDE, 1],
  [/[\sijl.,:;'’|]/, 0.28],
  [/[frt()/-]/, 0.4],
  [/[bdghnopqu]/, 0.62],
  [/[mwMW]/, 0.93],
  [/[A-Z]/, 0.68],
];

/** The width of `text` in a typeface of `size` px. */
export function textWidth(text: string, size: number): number {
  let ems = 0;
  for (const letter of text) ems += LETTERS.find(([kind]) => kind.test(letter))?.[1] ?? 0.56;
  return ems * size;
}

/** How many lines `text` takes in `width` px, broken between words, or anywhere in Chinese. */
export function lineCount(text: string, width: number, size: number): number {
  let lines = 1;
  let x = 0;
  for (const word of text.match(WORDS) ?? []) {
    if (x > 0 && x + textWidth(word.trimEnd(), size) > width) {
      lines++;
      x = 0;
    }
    x += textWidth(word, size);
  }
  return lines;
}

/** A name is set bold, which takes a little more. */
export const nameWidth = (name: string, size: number): number => textWidth(name, size) * 1.07;

export type TextRole = "region" | "capability" | "other";

/** The size of a closed place's name; `k` as in `cardText`. */
export function nameSizeOf(role: TextRole, k: number): number {
  if (role === "region") return clamp(k * 16, 13, 30);
  return role === "capability" ? clamp(k * 15, 12, 22) : clamp(k * 15, 13, 17);
}

const ROW = 1.45;

/** How many names fit as chips in `width` by `height`, leaving room to count the rest. */
export function namesThatFit(
  names: readonly string[],
  width: number,
  height: number,
  size: number,
  /** What each chip carries beside its name: an icon. */
  extra = 0,
): number {
  const look = { height: size * 1.7 + 2, gap: size * 0.45, sides: size + 2 + extra };
  const rows = Math.floor((height + look.gap) / (look.height + look.gap));
  if (rows < 1) return 0;
  const fit = (limit: number) => {
    let row = 1;
    let x = 0;
    for (let index = 0; index < names.length; index++) {
      const chip = Math.min(width, textWidth(names[index]!, size) + look.sides);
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

/** The width of one letter of the code's typeface, in ems. */
const MONO = 0.605;

/**
 * A path in as much detail as `width` px has room for: the middle goes first, the file's own name
 * never.
 */
export function shortPath(path: string, width: number, size: number): string {
  const room = Math.floor(width / (size * MONO));
  const parts = path.split("/");
  const last = parts[parts.length - 1]!;
  const ways = [path];
  for (const kept of [3, 2, 1])
    if (parts.length > kept + 1) ways.push(`${parts.slice(0, kept).join("/")}/…/${last}`);
  if (parts.length > 1) ways.push(`…/${last}`);
  return ways.find((way) => way.length <= room) ?? last;
}

/** A place in the code, as a card names it; no `role` where all the cards beside it say the same. */
export interface CodeLine {
  path: string;
  role: string | null;
}

export interface CardWords {
  title: string;
  sentence: string;
  /** The names of what it holds. */
  names: readonly string[];
  code?: readonly CodeLine[];
  /** The names of what it goes with, each with an icon. */
  ties?: readonly string[];
  /** Its status stands beside its name; an icon stands before it. */
  badge?: boolean;
  icon?: boolean;
}

export interface CardText {
  /** Whether its sentence shows. */
  sentence: boolean;
  /** How many of the names it holds show, from the first; of its places in the code; of its ties. */
  names: number;
  code: number;
  /** Its one place shows without what is there: for that there is no room. */
  bare: boolean;
  ties: number;
  /** The height left under all the names it holds, in px. */
  spare: number;
}

const NOTHING = { names: 0, code: 0, bare: false, ties: 0, spare: 0 };

/** The size of the small text on a card: chips, and the code. */
export const smallSize = (k: number): number => clamp(k * 12, 12, 13);
const TIE_ICON = 18;
const CODE_TOP = 10;
const CODE_GAP = 6;
const TIES_TOP = 10;

const padOf = (role: TextRole, k: number) =>
  role === "region" ? clamp(k * 18, 10, 26) : clamp(k * 10, 8, role === "capability" ? 14 : 16);

/** The room inside a card's margins and border. */
export const innerWidth = (width: number, role: TextRole, k: number): number =>
  width - 2 * padOf(role, k) - 2;

/** What the parts of a card's text take, in px, in `width` px between its margins. */
function measure(words: CardWords, width: number, k: number, role: TextRole) {
  const nameSize = nameSizeOf(role, k);
  const lineSize = role === "other" ? clamp(k * 13, 12, 14) : clamp(k * 12, 12, 14);
  const small = smallSize(k);
  const beside = (words.badge ? 86 : 0) + (words.icon ? 30 : 0);
  const heading =
    role === "capability"
      ? 44
      : (nameWidth(words.title, nameSize) > width - beside ? 2 : 1) * nameSize * 1.3;
  return {
    heading,
    sentence: lineCount(words.sentence, width, lineSize) * lineSize * ROW + 4,
    code: (words.code ?? []).map(({ path, role: does }) => {
      const text = shortPath(path, width, small);
      const lines = Math.ceil((text.length * small * MONO) / width);
      return ((does === null ? 0 : lineCount(does, width, small)) + lines) * small * ROW;
    }),
    ties: words.ties?.length ? TIES_TOP + small * 1.7 + 2 : 0,
    chips: small * 1.7 + 2,
  };
}

/**
 * The text of a card `box` px large that is `k` times the size it was first seen at. A
 * capability's name stands beside its icon; a region is seen from the start, so `k` is the map's
 * own scale.
 */
export function cardText(words: CardWords, box: Size, k: number, role: TextRole): CardText {
  const width = innerWidth(box.w, role, k);
  const small = smallSize(k);
  const need = measure(words, width, k, role);
  let left = box.h - 2 * padOf(role, k) - need.heading - need.sentence;
  if (left < 0) return { sentence: false, ...NOTHING };
  if (words.names.length > 0) {
    const names = namesThatFit(words.names, width, left - 10, small);
    let rows = 1;
    while (namesThatFit(words.names, width, rows * need.chips * 1.25, small) < names) rows++;
    const spare = names === words.names.length ? left - 10 - rows * need.chips * 1.25 : 0;
    return { sentence: true, ...NOTHING, names, spare };
  }
  // Where it is comes first, then what it goes with, then where else it is.
  const first = need.code.length > 0 ? CODE_TOP + need.code[0]! : 0;
  const tied = need.ties > 0 && first + need.ties <= left;
  if (tied) left -= need.ties;
  let code = 0;
  for (let used = CODE_TOP; code < need.code.length; code++) {
    used += need.code[code]! + (code > 0 ? CODE_GAP : 0);
    if (used > left) break;
  }
  const ties = tied
    ? Math.max(1, namesThatFit(words.ties!, width, need.chips, small, TIE_ICON))
    : 0;
  const bare = code === 0 && need.code.length > 0 && CODE_TOP + small * ROW <= left;
  return { sentence: true, ...NOTHING, code: bare ? 1 : code, bare, ties };
}

/**
 * How high a card of `width` px has to be when it is first seen: for its name and its sentence,
 * then for each further thing it has to say. Of the names it holds, two rows will do.
 */
export function cardNeed(words: CardWords, width: number): number[] {
  const inner = innerWidth(width, "other", 1);
  const need = measure(words, inner, 1, "other");
  const least = 2 * padOf("other", 1) + 2 + need.heading + need.sentence;
  if (words.names.length > 0) {
    const one = least + 10 + need.chips;
    const oneRow = namesThatFit(words.names, inner, need.chips, 12) === words.names.length;
    return oneRow ? [least, one] : [least, one, one + need.chips + 6];
  }
  if (need.code.length === 0) return need.ties > 0 ? [least, least + need.ties] : [least];
  let high = least + CODE_TOP - CODE_GAP + need.ties;
  const bare = least + CODE_TOP + 12 * ROW;
  return [least, bare, ...need.code.map((height) => (high += height + CODE_GAP))];
}

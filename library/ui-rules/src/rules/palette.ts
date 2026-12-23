/** Tailwind's palette classes, and what each colour looks like. */
import type { ClassToken } from "../read/classes.js";
import { colorsIn, type Ink } from "./values.js";

const HUES: Readonly<Record<string, number>> = {
  red: 25,
  orange: 48,
  amber: 70,
  yellow: 95,
  lime: 130,
  green: 150,
  emerald: 163,
  teal: 185,
  cyan: 215,
  sky: 235,
  blue: 260,
  indigo: 277,
  violet: 293,
  purple: 304,
  fuchsia: 322,
  pink: 356,
  rose: 15,
};
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
/** Lightness and strength at each shade; close enough to tell a tint from a button. */
const LIGHT = [0.98, 0.95, 0.91, 0.85, 0.76, 0.68, 0.59, 0.51, 0.44, 0.39, 0.27];
const CHROMA = [0.015, 0.035, 0.065, 0.11, 0.16, 0.2, 0.21, 0.18, 0.15, 0.12, 0.08];
const GREYS = [0.985, 0.967, 0.92, 0.87, 0.71, 0.55, 0.44, 0.37, 0.27, 0.21, 0.13];

export type Family = "bg" | "text" | "line" | "shadow" | "other";
export interface ColorClass {
  readonly token: ClassToken;
  /** The utility's own word: `bg`, `border`, `from`. */
  readonly prefix: string;
  readonly family: Family;
  readonly ink: Ink;
}

/** `text-red-500`, `text-muted`, `text-(--x)`: a colour, not a size or a side. */
export const TEXT_COLOUR =
  /^text-(?!\[?\d|(xs|sm|base|lg|\d?xl|left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)$)/;

/** A mask takes only how opaque its colours are, also when a variable hands it on. */
export const isMask = (property: string, value: string): boolean =>
  /^(-webkit-)?mask/.test(property) ||
  (/^--([\w-]*-)?mask(-|$)/.test(property) && /gradient\(/.test(value));

const PALETTE =
  /^(bg|text|border|ring|fill|stroke|from|to|via|outline|divide|placeholder|decoration|shadow|accent|caret)(?:-[xytrbles]{1,2})?-(?:(gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(\d{2,3})|(white|black)(?![\w-]))(?:\/(.+))?$/;
const WRITTEN =
  /^(?:(bg|text|border|fill|stroke|ring|outline|from|to|via|shadow|accent|caret|decoration|divide|placeholder)(?:-[xytrbles]{1,2})?-)?\[([^\]]+)\](?:\/(.+))?$/;

const familyOf = (prefix: string): Family => {
  if (/^(bg|from|to|via)$/.test(prefix)) return "bg";
  if (/^(border|ring|outline|divide|stroke)$/.test(prefix)) return "line";
  if (prefix === "shadow") return "shadow";
  return /^(text|fill|placeholder|decoration)$/.test(prefix) ? "text" : "other";
};

const share = (opacity: string | undefined) => {
  if (opacity === undefined) return 1;
  const number = parseFloat(opacity.replace(/^\[/, ""));
  if (Number.isNaN(number)) return 0.5;
  return /^\[0?\.|^\[1\]/.test(opacity) ? number : number / 100;
};

/** The colour a class spells out, from the palette or in brackets; null for a theme's own token. */
export function colorClass(token: ClassToken): ColorClass | null {
  const named = PALETTE.exec(token.utility);
  if (named !== null) {
    const [, prefix, hue, shade, end, opacity] = named;
    const alpha = share(opacity);
    const at = SHADES.indexOf(Number(shade));
    const known = hue === undefined ? undefined : HUES[hue];
    const yellow = hue === "yellow" || hue === "amber" || hue === "lime" ? 0.1 : 0;
    const ink: Ink =
      end !== undefined
        ? { light: end === "white" ? 1 : 0, chroma: 0, hue: 0, alpha }
        : known === undefined
          ? { light: GREYS[at] ?? 0.5, chroma: 0, hue: 0, alpha }
          : {
              light: Math.min(0.99, (LIGHT[at] ?? 0.6) + (at >= 3 && at <= 6 ? yellow : 0)),
              chroma: CHROMA[at] ?? 0.2,
              hue: known,
              alpha,
            };
    return { token, prefix: prefix!, family: familyOf(prefix!), ink };
  }
  const written = WRITTEN.exec(token.utility);
  if (written === null) return null;
  const property = /^([a-z-]+):(.+)$/.exec(written[2]!);
  if (written[1] === undefined && property === null) return null;
  const color = colorsIn((property?.[2] ?? written[2]!).replaceAll("_", " "))[0];
  if (color === undefined || (property !== null && isMask(property[1]!, property[2]!))) return null;
  const prefix =
    written[1] ??
    (/^background/.test(property![1]!)
      ? "bg"
      : /^(border|outline)/.test(property![1]!)
        ? "border"
        : /shadow|filter/.test(property![1]!)
          ? "shadow"
          : "text");
  return {
    token,
    prefix,
    family: familyOf(prefix),
    ink: { ...color.ink, alpha: color.ink.alpha * share(written[3]) },
  };
}

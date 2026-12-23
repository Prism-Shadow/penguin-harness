/** Reading a CSS value: its literal colours and its lengths. */
import { blank } from "../read/css.js";

/** Every colour CSS has a word for, each with its hex digits after it. */
const NAMED = new Map<string, string>();
{
  const words = (
    "aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc " +
    "bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a " +
    "burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 " +
    "cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan " +
    "008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b " +
    "darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 " +
    "darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey " +
    "2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray " +
    "696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 " +
    "fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 " +
    "green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c " +
    "indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 " +
    "lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow " +
    "fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a " +
    "lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 " +
    "lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta " +
    "ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 " +
    "mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a " +
    "mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose " +
    "ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab " +
    "6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 " +
    "paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink " +
    "ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown " +
    "bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 " +
    "seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 " +
    "slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 " +
    "thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff " +
    "whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32 "
  ).split(" ");
  for (let i = 0; i + 1 < words.length; i += 2) NAMED.set(words[i]!, words[i + 1]!);
}

/** What a colour looks like, in OKLCH: the eye's own scale, so one threshold serves every hue. */
export interface Ink {
  /** 0 is black, 1 is white. */
  readonly light: number;
  /** 0 is grey; the strongest colours reach about 0.3. */
  readonly chroma: number;
  /** Degrees: 25 is red, 90 yellow, 150 green, 250 blue, 300 violet. */
  readonly hue: number;
  readonly alpha: number;
}

export interface Color {
  readonly text: string;
  /** Offset in the value. */
  readonly at: number;
  readonly ink: Ink;
  /** A grey, black or white included. */
  readonly grey: boolean;
}

const LITERAL =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(\s*-?[\d.][^()]*\)|(?<![\w#.$-])[a-z]{3,20}(?![\w(.-])/gi;

const scale = (token: string | undefined, whole: number) => {
  const number = parseFloat(token ?? "");
  if (Number.isNaN(number)) return 0;
  return token!.endsWith("%") ? (number / 100) * whole : number;
};

/** OKLCH from sRGB channels of 0 to 1 (Björn Ottosson's matrices). */
function fromRgb(rgb: readonly number[], alpha: number): Ink {
  const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return fromLab(
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    alpha,
  );
}

const fromLab = (light: number, a: number, b: number, alpha: number): Ink => ({
  light,
  chroma: Math.hypot(a, b),
  hue: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
  alpha,
});

const fromHex = (hex: string): Ink => {
  const parts = hex.length > 4 ? hex.match(/../g)! : [...hex].map((c) => c + c);
  const [r, g, b, a = 1] = parts.map((p) => parseInt(p, 16) / 255);
  return fromRgb([r!, g!, b!], a);
};

/** A literal colour as it looks; a `calc()` or a word inside one counts as nothing. */
export function inkOf(text: string): Ink {
  const lower = text.toLowerCase();
  if (lower.startsWith("#")) return fromHex(lower.slice(1));
  const call = /^(\w+)\(([^)]*)\)$/.exec(lower);
  if (call === null) return fromHex(NAMED.get(lower) ?? "808080");
  const parts = call[2]!.split(/[\s,/]+/).filter(Boolean);
  const name = call[1]!.replace(/a$/, "");
  const alpha = parts[3] === undefined ? 1 : scale(parts[3], 1);
  const [x, y, z] = parts;
  if (name === "rgb")
    return fromRgb(
      [x, y, z].map((p) => scale(p, 255) / 255),
      alpha,
    );
  if (name === "hsl") {
    const s = Math.min(1, scale(y, 1) > 1 ? scale(y, 1) / 100 : scale(y, 1));
    const l = Math.min(1, scale(z, 1) > 1 ? scale(z, 1) / 100 : scale(z, 1));
    const channel = (n: number) => {
      const k = (n + (((scale(x, 360) % 360) + 360) % 360) / 30) % 12;
      return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return fromRgb([channel(0), channel(8), channel(4)], alpha);
  }
  if (name === "oklch")
    return { light: scale(x, 1), chroma: scale(y, 0.4), hue: scale(z, 360), alpha };
  if (name === "oklab") return fromLab(scale(x, 1), scale(y, 0.4), scale(z, 0.4), alpha);
  // CIE's scales run to 100 and to about 150; near enough to tell a pale red from a deep one.
  if (name === "lch")
    return { light: scale(x, 100) / 100, chroma: scale(y, 150) / 400, hue: scale(z, 360), alpha };
  if (name === "lab")
    return fromLab(scale(x, 100) / 100, scale(y, 125) / 400, scale(z, 125) / 400, alpha);
  // hwb(): the hue between a share of white and a share of black.
  const white = scale(y, 1);
  const black = scale(z, 1);
  const pure = inkOf(`hsl(${parseFloat(x ?? "0")} 100% 50%)`);
  return {
    light: pure.light * (1 - white - black) + white,
    chroma: pure.chroma * Math.max(0, 1 - white - black),
    hue: pure.hue,
    alpha,
  };
}

/** Below this a colour is a grey to anyone who is not told otherwise. */
export const GREY = 0.012;

/** The colours written out in `value`, a `url(…)`'s contents aside. */
export function colorsIn(value: string): Color[] {
  const text = value.replace(/url\([^)]*\)/gi, blank).replace(/"[^"]*"|'[^']*'/g, blank);
  const found: Color[] = [];
  for (const m of text.matchAll(LITERAL)) {
    if (/^[a-z]+$/i.test(m[0]) && !NAMED.has(m[0].toLowerCase())) continue;
    const ink = inkOf(m[0]);
    found.push({ text: m[0], at: m.index, ink, grey: ink.chroma <= GREY });
  }
  return found;
}

export interface Length {
  readonly text: string;
  readonly at: number;
  readonly number: number;
  readonly unit: string;
  /** In pixels at the browser's own 16px root; `null` for a unit that depends on something else. */
  readonly px: number | null;
}

/** The lengths of `value` in order, those inside a function's parentheses included. */
export function lengthsIn(value: string): Length[] {
  return [
    ...value.matchAll(
      /(?<![\w#.-])(-?\d*\.?\d+)(px|rem|em|pt|%|[dsl]?v[wh]|vmin|vmax|cq\w+|ch|ex|lh|fr|m?s)(?![\w-])/gi,
    ),
  ].map((m) => {
    const number = parseFloat(m[1]!);
    const unit = m[2]!.toLowerCase();
    const px =
      unit === "px"
        ? number
        : unit === "rem"
          ? number * 16
          : unit === "pt"
            ? (number * 4) / 3
            : null;
    return { text: m[0], at: m.index, number, unit, px };
  });
}

/** `13px` → `0.8125rem`: the same size at the default text size, and it grows with the user's. */
export const rem = (px: number): string => `${Number((px / 16).toFixed(5))}rem`;

/** The numbers of a media condition of one side, in pixels: `max` for `(max-width: 40rem)` and `(width < 40rem)`. */
export function widthLimits(atRules: readonly string[], side: "max" | "min"): number[] {
  const found: number[] = [];
  for (const rule of atRules) {
    if (!/^@(media|container)\b/.test(rule)) continue;
    const named = new RegExp(`${side}-(?:width|inline-size)\\s*:\\s*([\\d.]+)(px|rem|em)`, "g");
    const compared =
      side === "max"
        ? /(?:width|inline-size)\s*<=?\s*([\d.]+)(px|rem|em)/g
        : /(?:width|inline-size)\s*>=?\s*([\d.]+)(px|rem|em)/g;
    for (const pattern of [named, compared])
      for (const m of rule.matchAll(pattern))
        found.push(parseFloat(m[1]!) * (m[2] === "px" ? 1 : 16));
  }
  return found;
}

/** A value written out, short enough for a message. */
export function brief(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length <= 44 ? text : `${text.slice(0, 40).replace(/[^,)]*$/, "")}…`;
}

/** Whether every bracket is closed: where one is not, a browser reads something else. */
export const closed = (value: string): boolean =>
  value.split("(").length === value.split(")").length;

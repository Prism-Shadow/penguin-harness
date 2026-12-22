/** Reading a CSS value: its literal colours and its lengths. */
import { blank } from "../read/css.js";

const NAMED = new Set(
  (
    "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown " +
    "burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan " +
    "darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid " +
    "darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet " +
    "deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro " +
    "ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki " +
    "lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow " +
    "lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray " +
    "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine " +
    "mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise " +
    "mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab " +
    "orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru " +
    "pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
    "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan " +
    "teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
  ).split(" "),
);

export interface Color {
  readonly text: string;
  /** Offset in the value. */
  readonly at: number;
  /** A grey, black or white included. */
  readonly grey: boolean;
  /** 0 to 1; `null` when it is computed. */
  readonly alpha: number | null;
}

const LITERAL =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(\s*-?[\d.][^()]*\)|(?<![\w#.$-])[a-z]{3,20}(?![\w(.-])/gi;

const scale = (token: string, whole: number) =>
  token.endsWith("%") ? (parseFloat(token) / 100) * whole : parseFloat(token);

function describe(text: string): Pick<Color, "grey" | "alpha"> {
  if (text.startsWith("#")) {
    const hex = text.slice(1);
    const wide = hex.length > 4;
    const parts = wide ? hex.match(/../g)! : [...hex].map((c) => c + c);
    const [r, g, b, a] = parts.map((p) => parseInt(p, 16));
    return {
      grey: Math.max(r!, g!, b!) - Math.min(r!, g!, b!) <= 8,
      alpha: a === undefined ? 1 : a / 255,
    };
  }
  const call = /^(\w+)\(([^)]*)\)$/.exec(text);
  if (call === null)
    return { grey: /^(black|white|(dark|dim|light|slate)?gr[ae]y|silver)$/i.test(text), alpha: 1 };
  const parts = call[2]!.split(/[\s,/]+/).filter(Boolean);
  const name = call[1]!.toLowerCase();
  const alpha = parts[3] === undefined ? 1 : scale(parts[3], 1);
  let grey: boolean;
  if (name.startsWith("rgb")) {
    const rgb = parts.slice(0, 3).map((p) => scale(p, 255));
    grey = Math.max(...rgb) - Math.min(...rgb) <= 8;
  } else if (name.startsWith("hsl"))
    grey = scale(parts[1] ?? "0", 1) <= 0.03 || /^(0|100)%?$/.test(parts[2] ?? "");
  else grey = scale(parts[1] ?? "0", 0.4) <= 0.006;
  return { grey, alpha: Number.isNaN(alpha) ? null : alpha };
}

/** The colours written out in `value`, a `url(…)`'s contents aside. */
export function colorsIn(value: string): Color[] {
  const text = value.replace(/url\([^)]*\)/gi, blank).replace(/"[^"]*"|'[^']*'/g, blank);
  const found: Color[] = [];
  for (const m of text.matchAll(LITERAL)) {
    if (/^[a-z]+$/i.test(m[0]) && !NAMED.has(m[0].toLowerCase())) continue;
    found.push({ text: m[0], at: m.index, ...describe(m[0]) });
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

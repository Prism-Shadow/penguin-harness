/**
 * Dependency-free class name composer with conflict resolution for single-property Tailwind
 * utility groups, so callers can override a primitive's default padding, width, border radius,
 * display or token colour safely without pulling an external runtime dependency.
 */
export type ClassValue =
  | string
  | number
  | bigint
  | boolean
  | null
  | undefined
  | readonly ClassValue[]
  | { readonly [className: string]: boolean | null | undefined };

function flattenClasses(input: ClassValue, out: string[]): void {
  if (!input) return;
  if (typeof input === "string") {
    for (const token of input.split(/\s+/)) {
      if (token !== "") out.push(token);
    }
    return;
  }
  if (typeof input === "number" || typeof input === "bigint") {
    out.push(String(input));
    return;
  }
  if (Array.isArray(input)) {
    for (const item of input) flattenClasses(item, out);
    return;
  }
  if (typeof input === "object") {
    for (const [key, enabled] of Object.entries(input)) {
      if (enabled) flattenClasses(key, out);
    }
  }
}

const DISPLAY_UTILITIES = new Set([
  "block",
  "inline-block",
  "inline",
  "flex",
  "inline-flex",
  "grid",
  "inline-grid",
  "contents",
  "table",
  "hidden",
]);

const POSITION_UTILITIES = new Set(["static", "fixed", "absolute", "relative", "sticky"]);
const FONT_WEIGHT_UTILITIES = new Set([
  "font-thin",
  "font-extralight",
  "font-light",
  "font-normal",
  "font-medium",
  "font-semibold",
  "font-bold",
  "font-extrabold",
  "font-black",
]);
const FONT_FAMILY_UTILITIES = new Set([
  "font-sans",
  "font-serif",
  "font-mono",
  "font-ui",
  "font-display",
]);
const TEXT_ALIGN_UTILITIES = new Set([
  "text-left",
  "text-center",
  "text-right",
  "text-justify",
  "text-start",
  "text-end",
]);
const TEXT_OVERFLOW_UTILITIES = new Set(["text-ellipsis", "text-clip"]);
const TEXT_WRAP_UTILITIES = new Set(["text-wrap", "text-nowrap", "text-balance", "text-pretty"]);
const TEXT_SIZE_RE =
  /^text-(?:xs|sm|base|lg|xl|[2-9]xl|\[(?:length:|size:)[^\]]+\]|\[\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|dvh|svh|lvh|ch|ex)\])$/;

const BG_ATTACHMENT_UTILITIES = new Set(["bg-fixed", "bg-local", "bg-scroll"]);
const BG_CLIP_RE = /^bg-clip-(?:border|padding|content|text)$/;
const BG_ORIGIN_RE = /^bg-origin-(?:border|padding|content)$/;
const BG_POSITION_RE =
  /^bg-(?:bottom|center|left|left-bottom|left-top|right|right-bottom|right-top|top|\[position:)/;
const BG_REPEAT_RE = /^bg-(?:no-repeat|repeat|repeat-x|repeat-y|repeat-round|repeat-space)$/;
const BG_SIZE_RE = /^bg-(?:auto|cover|contain|\[(?:length:|size:))/;
const BG_IMAGE_RE =
  /^bg-(?:none|gradient-to-(?:t|tr|r|br|b|bl|l|tl)|linear-|radial-|conic-|\[(?:url|linear-gradient|radial-gradient|conic-gradient)\()/;

const ROUNDED_CORNERS = ["tl", "tr", "br", "bl", "ss", "se", "ee", "es"] as const;
const ROUNDED_SIDES: Readonly<Record<string, readonly string[]>> = {
  t: ["tl", "tr"],
  r: ["tr", "br"],
  b: ["br", "bl"],
  l: ["tl", "bl"],
  s: ["ss", "es"],
  e: ["se", "ee"],
};
const ROUNDED_ALL_SUBKEYS = [...Object.keys(ROUNDED_SIDES), ...ROUNDED_CORNERS];
const ROUNDED_DIR_RE = /^rounded-(tl|tr|br|bl|ss|se|ee|es|t|r|b|l|s|e)(?=-|$)/;

function stripModifierOutsideBrackets(token: string): string {
  let depth = 0;
  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i];
    if (ch === "[") depth += 1;
    else if (ch === "]" && depth > 0) depth -= 1;
    else if (ch === "/" && depth === 0) return token.slice(0, i);
  }
  return token;
}

/**
 * Splits a Tailwind token into its variant/important prefix (`sm:hover:!`) and core utility
 * (`px-4`), returning a conflict-group key when later tokens in the same group should replace
 * earlier ones. Important utilities (`!p-4` or `p-4!`) sit in their own priority namespace so a
 * non-important utility never clobbers an important one, while an important utility also clears
 * eclipsed non-important utilities in the same group.
 */
function conflictGroup(token: string): { key: string; clears?: readonly string[] } | null {
  let depth = 0;
  let lastColon = -1;
  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i];
    if (ch === "[") depth += 1;
    else if (ch === "]" && depth > 0) depth -= 1;
    else if (ch === ":" && depth === 0) lastColon = i;
  }
  const variant = lastColon >= 0 ? token.slice(0, lastColon + 1) : "";
  const raw = lastColon >= 0 ? token.slice(lastColon + 1) : token;
  const isImportant = raw.startsWith("!") || raw.endsWith("!");
  const core = raw.replace(/^!|!$/g, "");
  const prefix = `${variant}${isImportant ? "!" : ""}`;

  const withImportantClears = (baseGroup: string, subGroups: readonly string[] = []) => {
    const ownClears = subGroups.map((g) => `${prefix}${g}`);
    if (!isImportant) {
      return ownClears.length > 0
        ? { key: `${prefix}${baseGroup}`, clears: ownClears }
        : { key: `${prefix}${baseGroup}` };
    }
    const nonImpClears = [baseGroup, ...subGroups].map((g) => `${variant}${g}`);
    return { key: `${prefix}${baseGroup}`, clears: [...ownClears, ...nonImpClears] };
  };

  if (DISPLAY_UTILITIES.has(core)) return withImportantClears("display");
  if (POSITION_UTILITIES.has(core)) return withImportantClears("position");
  if (FONT_WEIGHT_UTILITIES.has(core)) return withImportantClears("font-weight");
  if (FONT_FAMILY_UTILITIES.has(core)) return withImportantClears("font-family");
  if (TEXT_ALIGN_UTILITIES.has(core)) return withImportantClears("text-align");
  if (TEXT_OVERFLOW_UTILITIES.has(core)) return withImportantClears("text-overflow");
  if (TEXT_WRAP_UTILITIES.has(core)) return withImportantClears("text-wrap");
  if (TEXT_SIZE_RE.test(stripModifierOutsideBrackets(core))) {
    return withImportantClears("text-size");
  }
  if (core.startsWith("text-")) return withImportantClears("text-color");

  if (BG_ATTACHMENT_UTILITIES.has(core)) return withImportantClears("bg-attachment");
  if (BG_CLIP_RE.test(core)) return withImportantClears("bg-clip");
  if (BG_ORIGIN_RE.test(core)) return withImportantClears("bg-origin");
  if (BG_POSITION_RE.test(core)) return withImportantClears("bg-position");
  if (BG_REPEAT_RE.test(core)) return withImportantClears("bg-repeat");
  if (BG_SIZE_RE.test(core)) return withImportantClears("bg-size");
  if (BG_IMAGE_RE.test(core)) return withImportantClears("bg-image");
  if (core.startsWith("bg-blend-")) return withImportantClears("bg-blend");
  if (core.startsWith("bg-")) return withImportantClears("bg-color");

  if (core === "rounded" || core.startsWith("rounded-")) {
    const dirMatch = ROUNDED_DIR_RE.exec(core);
    if (dirMatch !== null) {
      const dir = dirMatch[1]!;
      const corners = ROUNDED_SIDES[dir];
      return withImportantClears(
        `rounded-${dir}`,
        corners ? corners.map((c) => `rounded-${c}`) : [],
      );
    }
    return withImportantClears(
      "rounded",
      ROUNDED_ALL_SUBKEYS.map((k) => `rounded-${k}`),
    );
  }

  if (core.startsWith("w-")) return withImportantClears("w");
  if (core.startsWith("h-")) return withImportantClears("h");
  if (core.startsWith("min-w-")) return withImportantClears("min-w");
  if (core.startsWith("max-w-")) return withImportantClears("max-w");
  if (core.startsWith("min-h-")) return withImportantClears("min-h");
  if (core.startsWith("max-h-")) return withImportantClears("max-h");
  if (core.startsWith("size-")) return withImportantClears("size", ["w", "h"]);
  if (/^gap-x-/.test(core)) return withImportantClears("gap_x");
  if (/^gap-y-/.test(core)) return withImportantClears("gap_y");
  if (/^gap-/.test(core)) return withImportantClears("gap", ["gap_x", "gap_y"]);

  if (/^-?p-/.test(core)) {
    return withImportantClears("p", ["px", "py", "pt", "pr", "pb", "pl"]);
  }
  if (/^-?px-/.test(core)) return withImportantClears("px", ["pr", "pl"]);
  if (/^-?py-/.test(core)) return withImportantClears("py", ["pt", "pb"]);
  for (const side of ["pt", "pr", "pb", "pl", "mt", "mr", "mb", "ml"] as const) {
    if (new RegExp(`^-?${side}-`).test(core)) return withImportantClears(side);
  }
  if (/^-?m-/.test(core)) {
    return withImportantClears("m", ["mx", "my", "mt", "mr", "mb", "ml"]);
  }
  if (/^-?mx-/.test(core)) return withImportantClears("mx", ["mr", "ml"]);
  if (/^-?my-/.test(core)) return withImportantClears("my", ["mt", "mb"]);

  if (/^justify-(?:start|end|center|between|around|evenly|stretch)$/.test(core)) {
    return withImportantClears("justify");
  }
  if (/^items-(?:start|end|center|baseline|stretch)$/.test(core)) {
    return withImportantClears("items");
  }
  if (/^flex-(?:row|row-reverse|col|col-reverse)$/.test(core)) {
    return withImportantClears("flex-dir");
  }
  if (core === "border" || /^border-(?:0|2|4|8)$/.test(core)) {
    return withImportantClears("border-w");
  }
  if (/^border-(?:line|border|input|accent|tone-|transparent|current|fg|switch-)/.test(core)) {
    return withImportantClears("border-color");
  }
  return null;
}

export function cn(...inputs: ClassValue[]): string {
  const tokens: string[] = [];
  for (const input of inputs) flattenClasses(input, tokens);
  if (tokens.length <= 1) return tokens[0] ?? "";

  const entries: { token: string; group: string | null }[] = [];
  for (const token of tokens) {
    const info = conflictGroup(token);
    if (info !== null) {
      const drop = new Set([info.key, ...(info.clears ?? [])]);
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        if (entries[i]!.group !== null && drop.has(entries[i]!.group!)) {
          entries.splice(i, 1);
        }
      }
      entries.push({ token, group: info.key });
    } else {
      const prev = entries.findIndex((e) => e.token === token);
      if (prev >= 0) entries.splice(prev, 1);
      entries.push({ token, group: null });
    }
  }
  return entries.map((e) => e.token).join(" ");
}

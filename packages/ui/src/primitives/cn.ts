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
const TEXT_SIZE_RE = /^text-(?:xs|sm|base|lg|xl|[2-9]xl)$/;

/**
 * Splits a Tailwind token into its variant prefix (`sm:hover:`, outside brackets) and core
 * utility (`px-4`), returning a conflict-group key when later tokens in the same group should
 * replace earlier ones. Shorthand groups also list the narrower sub-groups they supersede.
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
  const core = raw.startsWith("!") ? raw.slice(1) : raw;

  if (DISPLAY_UTILITIES.has(core)) return { key: `${variant}display` };
  if (POSITION_UTILITIES.has(core)) return { key: `${variant}position` };
  if (FONT_WEIGHT_UTILITIES.has(core)) return { key: `${variant}font-weight` };
  if (FONT_FAMILY_UTILITIES.has(core)) return { key: `${variant}font-family` };
  if (TEXT_ALIGN_UTILITIES.has(core)) return { key: `${variant}text-align` };
  if (TEXT_SIZE_RE.test(core)) return { key: `${variant}text-size` };
  if (core.startsWith("text-")) return { key: `${variant}text-color` };
  if (core.startsWith("bg-")) return { key: `${variant}bg-color` };
  if (core === "rounded" || core.startsWith("rounded-")) return { key: `${variant}rounded` };
  if (core.startsWith("w-")) return { key: `${variant}w` };
  if (core.startsWith("h-")) return { key: `${variant}h` };
  if (core.startsWith("min-w-")) return { key: `${variant}min-w` };
  if (core.startsWith("max-w-")) return { key: `${variant}max-w` };
  if (core.startsWith("min-h-")) return { key: `${variant}min-h` };
  if (core.startsWith("max-h-")) return { key: `${variant}max-h` };
  if (core.startsWith("size-")) {
    return { key: `${variant}size`, clears: [`${variant}w`, `${variant}h`] };
  }
  if (/^gap-x-/.test(core)) return { key: `${variant}gap-x` };
  if (/^gap-y-/.test(core)) return { key: `${variant}gap-y` };
  if (/^gap-/.test(core)) {
    return { key: `${variant}gap`, clears: [`${variant}gap-x`, `${variant}gap-y`] };
  }
  if (/^-?p-/.test(core)) {
    return {
      key: `${variant}p`,
      clears: [
        `${variant}px`,
        `${variant}py`,
        `${variant}pt`,
        `${variant}pr`,
        `${variant}pb`,
        `${variant}pl`,
      ],
    };
  }
  if (/^-?px-/.test(core)) {
    return { key: `${variant}px`, clears: [`${variant}pr`, `${variant}pl`] };
  }
  if (/^-?py-/.test(core)) {
    return { key: `${variant}py`, clears: [`${variant}pt`, `${variant}pb`] };
  }
  for (const side of ["pt", "pr", "pb", "pl", "mt", "mr", "mb", "ml"] as const) {
    if (new RegExp(`^-?${side}-`).test(core)) return { key: `${variant}${side}` };
  }
  if (/^-?m-/.test(core)) {
    return {
      key: `${variant}m`,
      clears: [
        `${variant}mx`,
        `${variant}my`,
        `${variant}mt`,
        `${variant}mr`,
        `${variant}mb`,
        `${variant}ml`,
      ],
    };
  }
  if (/^-?mx-/.test(core)) {
    return { key: `${variant}mx`, clears: [`${variant}mr`, `${variant}ml`] };
  }
  if (/^-?my-/.test(core)) {
    return { key: `${variant}my`, clears: [`${variant}mt`, `${variant}mb`] };
  }
  if (/^justify-(?:start|end|center|between|around|evenly|stretch)$/.test(core)) {
    return { key: `${variant}justify` };
  }
  if (/^items-(?:start|end|center|baseline|stretch)$/.test(core)) {
    return { key: `${variant}items` };
  }
  if (/^flex-(?:row|row-reverse|col|col-reverse)$/.test(core)) {
    return { key: `${variant}flex-dir` };
  }
  if (core === "border" || /^border-(?:0|2|4|8)$/.test(core)) {
    return { key: `${variant}border-w` };
  }
  if (/^border-(?:line|border|input|accent|tone-|transparent|current|fg|switch-)/.test(core)) {
    return { key: `${variant}border-color` };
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

/**
 * Moving recorded absolute paths from one computer's spelling to another's. A data root whose
 * folders moved to another computer may come from Windows onto macOS or Linux, or the other way,
 * under another user name or drive: every path it records under a moved place gets the same place
 * under the new one, written the way the new system writes it.
 *
 * A path is compared in the SOURCE system's spelling — on Windows without regard to letter case,
 * and with either separator — and its remainder below the matched prefix is joined onto the new
 * place with the TARGET system's separator. Only a prefix that ends at a separator or at the end
 * of the value matches, so `<root>/acme` never matches inside `<root>/acme2`. Nothing else is
 * touched: a path under no move stays exactly as written.
 *
 * The layout migration's own `movedPath` (layout-migration/rewrite.ts) is the same rule on one
 * computer; this one carries the two spellings explicitly.
 */
import fs from "node:fs/promises";
import path from "node:path";

/** How a system spells a path: Windows' drive letters and backslashes, or POSIX's slashes. */
export type PathFlavor = "win32" | "posix";

/** One recorded place moved: `from` in the source system's spelling, `to` in the target's. */
export interface FlavoredMove {
  from: string;
  to: string;
}

/** The flavor of a platform name (`process.platform`, or one recorded on another computer). */
export function flavorOf(platform: string): PathFlavor {
  return platform === "win32" ? "win32" : "posix";
}

/** The path module that spells paths of `flavor`. */
export function pathOf(flavor: PathFlavor): path.PlatformPath {
  return flavor === "win32" ? path.win32 : path.posix;
}

/** The segments of `value` below `from`, or null when `value` is not `from` or under it. */
export function segmentsUnder(value: string, from: string, flavor: PathFlavor): string[] | null {
  if (flavor === "win32") {
    const norm = (s: string) => s.replace(/\//g, "\\").replace(/\\+$/, "");
    const v = norm(value);
    const p = norm(from);
    if (p === "") return null;
    const lv = v.toLowerCase();
    const lp = p.toLowerCase();
    if (lv === lp) return [];
    if (!lv.startsWith(`${lp}\\`)) return null;
    return v
      .slice(p.length + 1)
      .split("\\")
      .filter((s) => s !== "");
  }
  const p = from.replace(/\/+$/, "");
  if (value === p || (p === "" && value === "/")) return [];
  if (!value.startsWith(`${p}/`)) return null;
  return value
    .slice(p.length + 1)
    .split("/")
    .filter((s) => s !== "");
}

/** The moves, the most specific first: a Workspace mapped inside a mapped home wins over the home. */
function bySpecificity(moves: readonly FlavoredMove[]): FlavoredMove[] {
  return [...moves].sort((a, b) => b.from.length - a.from.length);
}

/**
 * `value` moved by the most specific move whose `from` it lies under, spelled for `target`; null
 * when no move applies.
 */
export function movedPathAcross(
  value: string,
  moves: readonly FlavoredMove[],
  source: PathFlavor,
  target: PathFlavor,
): string | null {
  for (const move of bySpecificity(moves)) {
    const rest = segmentsUnder(value, move.from, source);
    if (rest === null) continue;
    return rest.length === 0 ? move.to : pathOf(target).join(move.to, ...rest);
  }
  return null;
}

/** Whether the character after a matched prefix ends it: a separator, the end of the value, or the text. */
function endsPrefix(next: string | undefined): boolean {
  return next === undefined || /[/\\"'\s,\]}]/.test(next);
}

/** Whether the character before a match leaves it the start of a value, not the middle of a longer path. */
function startsValue(prev: string | undefined): boolean {
  return prev === undefined || !/[A-Za-z0-9_.~/\\-]/.test(prev);
}

/** Where a path written in a TOML or YAML document ends: a quote, a line end, a flow delimiter. */
const VALUE_END = /["'\r\n\t,\]}]/;

/**
 * Where a path written in free text — a chat message, Markdown — ends: also at a space, or at the
 * Markdown and quoting delimiters a path sits between. A path with a space in it keeps its moved
 * prefix and leaves the rest of the text as it was.
 */
export const TEXT_VALUE_END = /[\s"'`<>()[\]{},;|*]/;

/** One way a document may write a path: as it is, with doubled backslashes, or with slashes. */
interface Spelling {
  needle: string;
  /** Whether this spelling already doubles backslashes (a double-quoted string's escaping). */
  escaped: boolean;
  /** The path the written text stands for. */
  read(written: string): string;
  /** How this spelling writes a path. */
  write(value: string): string;
}

function spellingsOf(from: string, source: PathFlavor): Spelling[] {
  const same = (s: string) => s;
  if (source !== "win32") return [{ needle: from, escaped: false, read: same, write: same }];
  return [
    // A double-quoted TOML or YAML string doubles each backslash; looked for first, since it is
    // the longer needle.
    {
      needle: from.replaceAll("\\", "\\\\"),
      escaped: true,
      read: (s) => s.replaceAll("\\\\", "\\"),
      write: (s) => s.replaceAll("\\", "\\\\"),
    },
    { needle: from, escaped: false, read: same, write: same },
    { needle: from.replaceAll("\\", "/"), escaped: false, read: same, write: same },
  ];
}

/**
 * `text` with every path under a move's `from` given its place under `to`, as each spelling writes
 * it: the whole path is replaced, its separators the target's. Comments and layout survive.
 */
export function rewriteTextPathsAcross(
  text: string,
  moves: readonly FlavoredMove[],
  source: PathFlavor,
  target: PathFlavor,
  /** Where a written path ends: a document's value end by default, {@link TEXT_VALUE_END} in prose. */
  valueEnd: RegExp = VALUE_END,
): string {
  let out = text;
  for (const move of bySpecificity(moves)) {
    for (const spelling of spellingsOf(move.from, source)) {
      const fold = (s: string) => (source === "win32" ? s.toLowerCase() : s);
      const needle = fold(spelling.needle);
      let haystack = fold(out);
      let at = haystack.indexOf(needle);
      while (at !== -1) {
        let end = at + needle.length;
        if (!startsValue(out[at - 1]) || !(endsPrefix(out[end]) || valueEnd.test(out[end]!))) {
          at = haystack.indexOf(needle, at + needle.length);
          continue;
        }
        while (end < out.length && !valueEnd.test(out[end]!)) end += 1;
        const moved = movedPathAcross(spelling.read(out.slice(at, end)), [move], source, target);
        if (moved === null) {
          at = haystack.indexOf(needle, end);
          continue;
        }
        // A Windows path written into a double-quoted string (TOML basic, YAML double-quoted, JSON)
        // doubles its backslashes, or `\U` in `C:\Users` would read as an escape. Prose has no
        // escapes: a quote there is only a quote.
        const written =
          target === "win32" && !spelling.escaped && out[at - 1] === '"' && valueEnd === VALUE_END
            ? moved.replaceAll("\\", "\\\\")
            : spelling.write(moved);
        out = out.slice(0, at) + written + out.slice(end);
        haystack = fold(out);
        at = haystack.indexOf(needle, at + written.length);
      }
    }
  }
  return out;
}

/**
 * Rewrites `file` in place when it records a moved path: written beside it and renamed over it,
 * with its own mode. Answers whether anything changed; a missing file changes nothing.
 */
export async function rewriteFilePathsAcross(
  file: string,
  moves: readonly FlavoredMove[],
  source: PathFlavor,
  target: PathFlavor,
): Promise<boolean> {
  let text: string;
  let mode: number;
  try {
    [text, mode] = await Promise.all([
      fs.readFile(file, "utf8"),
      fs.stat(file).then((s) => s.mode & 0o777),
    ]);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
  const next = rewriteTextPathsAcross(text, moves, source, target);
  if (next === text) return false;
  const tmp = `${file}.${process.pid}.relocate.tmp`;
  await fs.writeFile(tmp, next, { mode });
  await fs.rename(tmp, file);
  return true;
}

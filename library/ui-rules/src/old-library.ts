/**
 * What the app still takes from the old component library, name by name.
 *
 * The app is to need nothing of it (the owner, 2026-12-25: 「整个桌面端产品本身里面不允许有旧UI，
 * 旧组件」). Until then a count per name may only fall. It is held for the whole app, not per file,
 * so that a screen can still be split or moved.
 */
export const OLD_LIBRARY = "@prismshadow/penguin-ui";

const COMMENT = /\/\*[\s\S]*?\*\/|\/\/.*$/gm;

/** Every name one file takes, once per import: `toastError`, `boot THEME_STORAGE_KEYS`, `theme.css`. */
export function oldNames(text: string): string[] {
  if (!text.includes(OLD_LIBRARY)) return [];
  const found: string[] = [];
  const part = (path: string | undefined) => (path === undefined ? "" : path.slice(1));
  const from = String.raw`["']@prismshadow/penguin-ui(/[^"']*)?["']`;
  // A statement starts its line: an example in a comment or a string does not count.
  // Between the braces anything may stand, comments with quotes and commas in them too.
  const clause = String.raw`(?:type\s+)?(?:[\w$]+\s*,?\s*)?(?:\*(?:\s+as\s+[\w$]+)?|\{([^}]*)\})?`;
  for (const [, names, path] of text.matchAll(
    new RegExp(String.raw`^(?:import|export)\s+${clause}\s*from\s*${from}`, "gm"),
  )) {
    const all = names === undefined ? ["*"] : names.replace(COMMENT, "").split(",");
    for (const one of all) {
      const name = one
        .trim()
        .replace(/^type\s+/, "")
        .split(/\s+as\s+/)[0]!;
      if (name !== "") found.push(`${part(path)} ${name}`.trim());
    }
  }
  for (const [, path] of text.matchAll(
    new RegExp(String.raw`^\s*(?:@import|import)\s*(?:url\()?${from}`, "gm"),
  ))
    found.push(part(path) || "*");
  for (const [, path] of text.matchAll(new RegExp(String.raw`\bimport\(\s*${from}`, "g")))
    found.push(`${part(path)} *`.trim());
  return found;
}

/** What to write instead, for the names that have a new home. */
export function newHome(name: string): string | undefined {
  return NEW_HOME.find(([names]) => names.test(name))?.[1];
}

const NEW_HOME: readonly (readonly [RegExp, string])[] = [
  [
    /^toast(Success|Info|Attention)$/,
    "toast.success, .info or .warning from @prismshadow/penguin-kit",
  ],
  [
    /^toastError$/,
    "toastApiError(error) from @prismshadow/penguin-web/internal for a request that failed, toast.error from @prismshadow/penguin-kit for a check of the page's own",
  ],
  [
    /^(useFormDraft|useGuardedClose|useSaving|useUnsavedChanges|guardLeave|hasUnsaved|discardUnsaved|confirmDiscard|FormDraft(Options)?)$/,
    "the same name from @prismshadow/penguin-kit",
  ],
  [/^(ICONS|IconName)$/, "an icon from lucide-react, drawn with the kit's Icon"],
];

export type OldCounts = Record<string, number>;

export function countOld(texts: Iterable<string>): OldCounts {
  const counts = new Map<string, number>();
  for (const text of texts)
    for (const name of oldNames(text)) counts.set(name, (counts.get(name) ?? 0) + 1);
  return Object.fromEntries([...counts].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The names taken more often than the limits allow. */
export const moreOld = (counts: OldCounts, limits: OldCounts) =>
  Object.entries(counts)
    .map(([name, n]) => ({ name, n, limit: limits[name] ?? 0 }))
    .filter(({ n, limit }) => n > limit);

/** The limits as they may be from now on: never higher than they were. */
export const lowerOld = (counts: OldCounts, limits: OldCounts): OldCounts =>
  Object.fromEntries(
    Object.entries(limits)
      .map(([name, limit]) => [name, Math.min(limit, counts[name] ?? 0)] as const)
      .filter(([, n]) => n > 0),
  );

/**
 * A permission setting a file states in a way nobody can read: a misspelled mode, a switch that is
 * neither true nor false, a table where a list belongs. Such a value takes the stricter reading,
 * never the one an absent key has, and this module says so: how the value is quoted, on the
 * settings page and in the log, and the log line itself, once per file and value.
 */

/** Longer than this, a value is not quoted: its key alone says where to look. */
const MAX_QUOTED = 60;

/** The setting as its file writes it, `key = value`; the key alone when the value is long or is a table or list. */
export function settingAsWritten(key: string, value: unknown): string {
  const text =
    typeof value === "string"
      ? JSON.stringify(value)
      : typeof value === "number" || typeof value === "boolean"
        ? String(value)
        : null;
  return text === null || text.length > MAX_QUOTED ? key : `${key} = ${text}`;
}

/** `table`'s keys that are not in `known`, in the file's order. */
export function unknownKeysOf(table: Record<string, unknown>, known: readonly string[]): string[] {
  return Object.keys(table).filter((key) => !known.includes(key));
}

const reported = new Set<string>();

/** Logs one line about a file's setting, once per process: these files are read on every request. */
export function reportUnreadSetting(file: string, line: string): void {
  const text = `[project-config] ${file}: ${line}`;
  if (reported.has(text)) return;
  reported.add(text);
  console.warn(text);
}

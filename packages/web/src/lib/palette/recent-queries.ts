/**
 * The palette's recent searches: the queries the viewer opened something from, newest first, at
 * most {@link RECENT_QUERIES_MAX}. This browser's, per account, in `localStorage`
 * (`penguin.palette.recentQueries.<userId>`); the account's server-side preferences have no field
 * for them. Storage that throws (blocked site data, a full quota) leaves the list empty.
 */
export const RECENT_QUERIES_MAX = 5;

const PREFIX = "penguin.palette.recentQueries.";

function key(userId: string | null): string {
  return `${PREFIX}${userId ?? "anonymous"}`;
}

export function readRecentQueries(userId: string | null): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key(userId)) ?? "[]") as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((q): q is string => typeof q === "string").slice(0, RECENT_QUERIES_MAX)
      : [];
  } catch {
    return [];
  }
}

/** Puts `query` first, once; a blank query is not remembered. */
export function rememberQuery(userId: string | null, query: string): void {
  const text = query.trim();
  if (text === "") return;
  const list = [text, ...readRecentQueries(userId).filter((q) => q !== text)].slice(
    0,
    RECENT_QUERIES_MAX,
  );
  try {
    localStorage.setItem(key(userId), JSON.stringify(list));
  } catch {
    // Nowhere to keep it: the next opening simply shows none.
  }
}

/** Forgets every recent search. */
export function clearRecentQueries(userId: string | null): void {
  try {
    localStorage.removeItem(key(userId));
  } catch {
    // Nothing kept, nothing to clear.
  }
}

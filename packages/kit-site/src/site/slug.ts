/**
 * Heading ids. One module serves the MDX build (the rehype step in vite.config.ts gives every h2
 * and h3 its id), the heading component (a fallback for headings built outside MDX) and
 * scripts/check-links.mjs (which checks `#hash` links against the same ids), so the three cannot
 * drift apart.
 */

/** "Update `<DataTable>`" → "update-datatable": letters and digits of any script, joined by "-". */
export function slugText(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
}

/** Ids for one page: a repeated heading gets "-1", "-2"… so every id on the page is unique. */
export function createSlugger(): (text: string) => string {
  const seen = new Map<string, number>()
  return (text) => {
    const base = slugText(text) || "section"
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return n ? `${base}-${n}` : base
  }
}

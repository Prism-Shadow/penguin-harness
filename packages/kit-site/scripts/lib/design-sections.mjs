/**
 * Splits packages/kit/DESIGN.md (and DESIGN.zh.md) into its `##` sections. One module serves the
 * page generator (scripts/gen-design.mjs), the zh sync check (scripts/check-design-zh.mjs), the
 * Markdown variants (scripts/lib/agent-docs.mjs) and the site's "Copy for agents" action
 * (src/site/design-source.ts), so all of them cut the file in the same places.
 *
 * No Node imports: the site bundles it.
 */

/** The pseudo-heading of the text between the `#` title and the first `##`. */
export const INTRO = "(intro)"

/**
 * The marker a DESIGN.zh.md section carries under its heading: the English heading it translates
 * and the hash of that English section's text when it was translated.
 *   <!-- en: "Color" sha256:0123456789ab -->
 */
export const SOURCE_RE = /<!--\s*en:\s*"([^"]*)"\s*sha256:([0-9a-f]+)\s*-->/

/**
 * [{ heading, raw, body }]: `heading` is the `##` text (INTRO for the text before the first one),
 * `raw` the section exactly as written, its `##` line included, and `body` the text under the
 * heading. The `#` title line is not part of any section. Headings inside code fences do not count.
 */
export function splitSections(md) {
  const lines = md.replace(/\r\n/g, "\n").split("\n")
  const out = []
  let cur = { heading: INTRO, lines: [] }
  let fence = null
  for (const line of lines) {
    const f = line.match(/^\s*(`{3,}|~{3,})/)
    if (f) fence = fence ? (line.trim().startsWith(fence) ? null : fence) : f[1]
    if (!fence && !f && /^# /.test(line) && cur.heading === INTRO && !cur.lines.some((l) => l.trim())) continue
    const h = !fence && !f && line.match(/^## (.*?)\s*$/)
    if (h) {
      out.push(cur)
      cur = { heading: h[1], lines: [line] }
    } else cur.lines.push(line)
  }
  out.push(cur)
  return out
    .map((s) => {
      const raw = s.lines.join("\n").replace(/^\n+|\s+$/g, "")
      const body = s.heading === INTRO ? raw : raw.replace(/^## .*\n?/, "").replace(/^\n+/, "")
      return { heading: s.heading, raw, body }
    })
    .filter((s) => s.heading !== INTRO || s.raw)
}

/** The `#` title line of the file, without the `# `. */
export function titleOf(md) {
  return md.match(/^# (.*)$/m)?.[1] ?? ""
}

/** The sections a page shows, raw, joined as they stand in the file: what "Copy for agents" copies. */
export function rawSections(md, headings) {
  const all = splitSections(md)
  return headings
    .map((h) => all.find((s) => s.heading === h))
    .filter(Boolean)
    .map((s) => s.raw)
    .join("\n\n")
}

/** A zh section's source marker, or null. */
export function sourceOf(section) {
  const m = section.raw.match(SOURCE_RE)
  return m ? { heading: m[1], hash: m[2] } : null
}

/** Text with the source markers taken out (what a reader sees). */
export function stripSourceMarkers(text) {
  return text
    .split("\n")
    .filter((l) => !SOURCE_RE.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
}

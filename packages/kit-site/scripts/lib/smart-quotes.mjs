/**
 * Typographic quotes for English prose (DESIGN.md §Voice: “ ” ‘ ’ and … in prose, straight marks
 * only in code). One rule set for the rendered MDX (vite.config.ts, rehypeSmartQuotes) and the
 * served Markdown for agents (agent-docs.mjs), so both read the same.
 *
 * It never touches code (the callers skip code spans, fences, JSX attributes and expressions) or
 * Chinese text: a text with any CJK character in it is returned as is, so 「」 and the zh pages stay.
 */

const CJK = /[　-〿㐀-鿿豈-﫿＀-￯]/

/**
 * A quote here opens: at the start, after a space, an opening bracket or a dash. After a dash it
 * closes when punctuation, a space or the end of the text follows, as in reads "–". or "—", which
 * quote the dash itself.
 */
const opens = (before, after = "") => {
  if (before === "" || /[\s([{/]/.test(before)) return true
  if (!/[—–-]/.test(before)) return false
  return after !== "" && !/[\s.,;:!?)\]}'"]/.test(after)
}

export const hasCjk = (text) => CJK.test(text)

/**
 * Educates one run of prose. `prev` is the character before it (the end of the previous run, a
 * code span's last character), so a quote right after a code span closes.
 */
export function smartQuotes(text, prev = "") {
  if (!/['"]|\.\.\./.test(text) || CJK.test(text)) return text
  let out = ""
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const before = i ? text[i - 1] : prev
    const after = text[i + 1] ?? ""
    if (c === "'") out += opens(before, after) && /\S/.test(after) ? "‘" : "’"
    else if (c === '"') out += opens(before, after) ? "“" : "”"
    else if (c === "." && text.startsWith("...", i) && before !== "." && text[i + 3] !== ".") {
      out += "…"
      i += 2
    } else out += c
  }
  return out
}

// Kept as written in Markdown: code spans, link targets, autolinks and URLs, HTML or JSX tags, and
// MDX expressions.
const KEEP = /(`+)[\s\S]*?\1|\]\([^)\n]*\)|<[^>\n]+>|\{[^}\n]*\}|https?:\/\/[^\s)]+/g

/** Educates Markdown prose (no fences: the caller splits them out), line by line. */
export function smartQuotesMarkdown(md) {
  return md
    .split("\n")
    .map((line) => {
      if (CJK.test(line)) return line
      let out = ""
      let at = 0
      for (const m of line.matchAll(KEEP)) {
        out += smartQuotes(line.slice(at, m.index), out.slice(-1))
        out += m[0]
        at = m.index + m[0].length
      }
      return out + smartQuotes(line.slice(at), out.slice(-1))
    })
    .join("\n")
}

/**
 * Educates the `title:` and `description:` of a front matter block (YAML text), keeping each value's
 * quoting: a plain value, or one in double or single quotes with no escapes in it.
 */
export function smartQuotesFrontmatter(yaml) {
  return yaml.replace(/^(title|description):[ \t]+(.+)$/gm, (line, key, value) => {
    const q = value[0]
    if ((q === '"' || q === "'") && value.endsWith(q) && value.length > 1) {
      const inner = value.slice(1, -1)
      if (inner.includes("\\") || inner.includes(q)) return line
      return `${key}: ${q}${smartQuotes(inner)}${q}`
    }
    // A plain YAML scalar cannot start with a quote, so one that does is left alone.
    return /^['"]/.test(value) ? line : `${key}: ${smartQuotes(value)}`
  })
}

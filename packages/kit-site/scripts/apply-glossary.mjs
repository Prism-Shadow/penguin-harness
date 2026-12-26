/**
 * Applies the glossary's mechanical fixes to the kit's Chinese: forbidden variants that have a
 * replacement, ASCII "..." → "…", 您 → 你, and AutoCorrect's spacing and punctuation. It touches
 * the KitProvider zh dictionary, the blocks' zh copy, src/examples/zh.json, `descriptionZh` and the
 * `*.zh.mdx` pages: the same units scripts/check-glossary.mjs reads.
 *
 * Terms whose ruling is pending (status "pending" in content/glossary.json) are left alone unless
 * --pending is passed. A missing term (the English says "approval", the Chinese says 批准) needs a
 * person, so the codemod never rewrites one.
 *
 *   node scripts/apply-glossary.mjs                 dry run: counts and a sample diff
 *   node scripts/apply-glossary.mjs --diff          dry run with every change
 *   node scripts/apply-glossary.mjs --write         apply
 *   node scripts/apply-glossary.mjs --pending ...   also apply the pending terms' current ruling
 */
import fs from "node:fs"
import path from "node:path"

import ts from "typescript"

import { autocorrectText, collectUnits, fixAll, fixEllipsis, fixTerms, loadGlossary, repoRoot } from "./lib/glossary.mjs"

const args = process.argv.slice(2)
const write = args.includes("--write")
const pending = args.includes("--pending")
const fullDiff = args.includes("--diff")

const g = loadGlossary()
const units = collectUnits()

/** Which fixes changed a string, for the counts. */
function whatChanged(before, opts) {
  const kinds = []
  const t = fixTerms(g, before, { pending: opts.pending })
  if (t !== before) kinds.push("terms")
  const e = fixEllipsis(t)
  if (e !== t) kinds.push("ellipsis")
  const a = autocorrectText(e, opts.markdown)
  if (a !== e) kinds.push(a.replace(/\s+/g, "") === e.replace(/\s+/g, "") ? "spacing" : "punctuation")
  return kinds
}

/** The source text of a fixed literal, in the literal's own quoting. */
function literalSource(node, src, fix) {
  const raw = src.slice(node.getStart(), node.getEnd())
  if (ts.isStringLiteral(node)) {
    const q = raw[0]
    const body = JSON.stringify(fix(node.text)).slice(1, -1)
    return q === '"' ? `"${body}"` : `'${body.replace(/\\"/g, '"').replace(/'/g, "\\'")}'`
  }
  const tpl = (s) => s.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${")
  if (ts.isNoSubstitutionTemplateLiteral(node)) return "`" + tpl(fix(node.text)) + "`"
  if (ts.isTemplateExpression(node)) {
    // fix each literal piece on its own; the expressions stay as they are
    let out = "`" + tpl(fix(node.head.text))
    for (const sp of node.templateSpans) {
      out += "${" + src.slice(sp.expression.getStart(), sp.expression.getEnd()) + "}" + tpl(fix(sp.literal.text))
    }
    return out + "`"
  }
  return raw
}

const edits = new Map() // file → [{ start, end, text }]
const changes = [] // { source, file, line, key, before, after, kinds }
const zhJson = new Map() // en → new zh
const mdxLines = new Map() // file → Map(line → text)

for (const u of units) {
  const opts = { markdown: !!u.markdown, pending }
  const after = fixAll(g, u.zh, opts)
  if (after === u.zh) continue
  const kinds = whatChanged(u.zh, opts)
  changes.push({ source: u.source, file: u.file, line: u.line, key: u.key, before: u.zh, after, kinds })

  const abs = path.join(repoRoot, u.file)
  if (u.nodes) {
    const src = fs.readFileSync(abs, "utf8")
    const list = edits.get(abs) ?? []
    for (const n of u.nodes) list.push({ start: n.getStart(), end: n.getEnd(), text: literalSource(n, src, (s) => fixAll(g, s, opts)) })
    edits.set(abs, list)
  } else if (u.source === "demos") {
    zhJson.set(u.key, after)
  } else {
    const m = mdxLines.get(abs) ?? new Map()
    m.set(u.line, u.key === "descriptionZh" ? `descriptionZh: ${JSON.stringify(after)}` : after)
    mdxLines.set(abs, m)
  }
}

// ---- report
const bySource = {}
const byKind = {}
for (const c of changes) {
  bySource[c.source] = (bySource[c.source] ?? 0) + 1
  for (const k of c.kinds) byKind[k] = (byKind[k] ?? 0) + 1
}
const files = new Set(changes.map((c) => c.file))
console.log(`${write ? "applied" : "dry run"}: ${changes.length} strings in ${files.size} files${pending ? " (pending terms included)" : ""}`)
console.log(`  by source: ${Object.entries(bySource).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}`)
console.log(`  by fix:    ${Object.entries(byKind).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}`)

const shown = fullDiff ? changes : pickSample(changes)
if (shown.length) console.log(fullDiff ? "\nchanges:" : "\nsample (one per source and fix; --diff for all):")
for (const c of shown) {
  const where = c.line ? `${c.file}:${c.line}` : `${c.file} ${JSON.stringify(c.key).slice(0, 50)}`
  console.log(`--- ${where}  [${c.kinds.join(", ")}]\n-  ${c.before.slice(0, 140)}\n+  ${c.after.slice(0, 140)}`)
}

function pickSample(list) {
  const seen = new Set()
  return list.filter((c) => {
    const k = c.source + "/" + c.kinds.join("+")
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

if (!write) process.exit(0)

// ---- apply
for (const [file, list] of edits) {
  let src = fs.readFileSync(file, "utf8")
  const unique = [...new Map(list.map((e) => [e.start, e])).values()].sort((a, b) => b.start - a.start)
  for (const e of unique) src = src.slice(0, e.start) + e.text + src.slice(e.end)
  fs.writeFileSync(file, src)
}
if (zhJson.size) {
  const file = path.join(repoRoot, "packages/kit-site/src/examples/zh.json")
  const src = fs.readFileSync(file, "utf8")
  const map = JSON.parse(src)
  const eol = src.endsWith("\n") ? "\n" : ""
  if (JSON.stringify(map, null, 1) + eol !== src) throw new Error("zh.json is not in the JSON.stringify(…, null, 1) layout; refusing to rewrite it")
  for (const [k, v] of zhJson) map[k] = v
  fs.writeFileSync(file, JSON.stringify(map, null, 1) + eol)
}
for (const [file, m] of mdxLines) {
  const lines = fs.readFileSync(file, "utf8").split("\n")
  for (const [line, text] of m) lines[line - 1] = text
  fs.writeFileSync(file, lines.join("\n"))
}
console.log("\nRun `node scripts/check-glossary.mjs` next, and lower the baseline with --update-baseline.")

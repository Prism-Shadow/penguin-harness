/**
 * The en↔zh glossary (content/glossary.json) and what reads it: the checker
 * (scripts/check-glossary.mjs), the codemod (scripts/apply-glossary.mjs) and the Markdown
 * generator for docs/ui-rewrite/glossary.md (scripts/gen-glossary.mjs).
 *
 * Copy comes in pairs where it can, so a term in the English can require the approved Chinese:
 *   - KitProvider: the `en` and `zh` dictionaries in packages/kit/src/components/kit-provider.tsx
 *   - blocks: every object literal with both an `en` and a `zh` property (`copy`, `meta.description`)
 *   - demos: src/examples/zh.json, English key → Chinese value
 *   - docs: `descriptionZh` beside `description` in a component page's front matter
 * and as zh text alone: the `*.zh.mdx` pages, checked for forbidden variants and typography only.
 */
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"

import ts from "typescript"

export const siteRoot = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))))
export const repoRoot = path.resolve(siteRoot, "../..")
export const glossaryPath = path.join(siteRoot, "content/glossary.json")

export function loadGlossary() {
  return JSON.parse(fs.readFileSync(glossaryPath, "utf8"))
}

// ---------------------------------------------------------------------------------------------
// Text rules

/** Han, plus the CJK punctuation and full-width forms that sit inside Chinese text. */
export const HAN = "\\p{Script=Han}"
const hanRe = new RegExp(HAN, "u")
export const hasHan = (s) => hanRe.test(s)

/** Hide what is not prose: code spans, placeholders, URLs, Markdown link targets, HTML/JSX tags. */
export function maskProse(s) {
  return s
    .replace(/```[\s\S]*?```/g, (m) => " ".repeat(m.length))
    .replace(/`[^`\n]*`/g, (m) => " ".repeat(m.length))
    .replace(/\]\([^)]*\)/g, (m) => "]" + " ".repeat(m.length - 1))
    .replace(/https?:\/\/\S+/g, (m) => " ".repeat(m.length))
    .replace(/[\w./-]*\w\.(tsx?|jsx?|mjs|json|jsonl|ya?ml|md|mdx|xlsx|csv|css|html|py|sh|log|txt|pdf|png|svg)\b/g, (m) => " ".repeat(m.length))
    .replace(/<\/?[A-Za-z][^>]*>/g, (m) => " ".repeat(m.length))
    .replace(/\{[A-Za-z0-9_.]+\}/g, (m) => "\u0000".repeat(m.length))
}

/**
 * AutoCorrect (huacnlee/autocorrect, MIT) does the spacing and punctuation: one space between Han
 * and Latin letters or digits, full-width punctuation inside Chinese. Its npm build is WebAssembly,
 * so it runs offline and on every platform. It is instantiated by hand rather than imported, because
 * importing a .wasm module is still experimental in Node.
 */
const autocorrect = (() => {
  const require = createRequire(import.meta.url)
  const dir = path.dirname(require.resolve("@huacnlee/autocorrect/package.json"))
  return import(pathToFileURL(path.join(dir, "autocorrect_bg.js")).href).then((bg) => {
    const mod = new WebAssembly.Module(fs.readFileSync(path.join(dir, "autocorrect_bg.wasm")))
    const inst = new WebAssembly.Instance(mod, { "./autocorrect_bg.js": bg })
    bg.__wbg_set_wasm(inst.exports)
    inst.exports.__wbindgen_start?.()
    return bg
  })
})()
const ac = await autocorrect

/** AutoCorrect's version of a piece of Chinese text: Markdown for doc lines, plain text otherwise. */
export function autocorrectText(s, markdown = false) {
  if (!markdown) return unspaceHanLinks(ac.format(s))
  const r = ac.formatFor(s, "md")
  return typeof r?.out === "string" ? unspaceHanLinks(r.out) : s
}

/**
 * AutoCorrect spaces a Markdown link off the text around it. A link whose text starts (or ends)
 * in Chinese runs on from the Chinese before (or after) it with no space (「或阅读[文档]」, glossary
 * typography); only Latin letters and digits are spaced from Han.
 */
function unspaceHanLinks(s) {
  return s
    .replace(/(?<=[\p{Script=Han}，。、：；！？）」]) (?=\[\p{Script=Han})/gu, "")
    .replace(/(?<=\[[^\]\n]*\p{Script=Han}\]\([^)\s]*\)) (?=\p{Script=Han})/gu, "")
}

/**
 * What AutoCorrect would change, by kind: `spacing` when only whitespace differs, `punctuation`
 * otherwise. Returns [] when it would change nothing.
 */
export function typographyIssues(s, markdown = false) {
  // A "|" between Han characters is a phrase-break marker for display headings (it renders as
  // <wbr>, see blocks/landing-hero.tsx), not text, so it is read as if it were not there.
  s = s.replace(/(?<=\p{Script=Han}|[，、：。])\|(?=\p{Script=Han})/gu, "")
  const fixed = autocorrectText(s, markdown)
  if (fixed === s) return []
  const squash = (t) => t.replace(/\s+/g, "")
  const kind = squash(fixed) === squash(s) ? "spacing" : "punctuation"
  return [{ kind, fixed }]
}

/** ASCII "..." in Chinese text; the ellipsis is "…" (or "……" in running prose). */
export function findAsciiEllipsis(s) {
  const t = maskProse(s)
  return [...t.matchAll(/\.{3}/g)].map((m) => ({ index: m.index, text: m[0] }))
}

export function fixEllipsis(s) {
  const masked = maskProse(s)
  let out = ""
  for (let i = 0; i < s.length; i++) {
    if (masked.startsWith("...", i) && s.startsWith("...", i)) {
      out += "…"
      i += 2
    } else out += s[i]
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// Term rules

const reCache = new Map()
export function re(src, flags = "gu") {
  const k = flags + "\u0000" + src
  if (!reCache.has(k)) reCache.set(k, new RegExp(src, flags))
  return reCache.get(k)
}

/** The terms the checker enforces: approved ones, and pending ones under their current ruling. */
export function activeTerms(g) {
  return g.terms.filter((t) => t.check !== false)
}

/**
 * Checks one en↔zh pair. Returns [{ kind, term, detail }]:
 *   missing-term  the en has the term and the zh has none of the accepted renderings
 *   pair-forbidden the en has the term and the zh uses one of its forbidden renderings
 */
export function checkPair(g, en, zh) {
  const out = []
  if (!hasHan(zh)) return out // the zh side stayed English: nothing to compare
  for (const t of activeTerms(g)) {
    if (!t.enPattern) continue
    if (!re(t.enPattern, "iu").test(maskProse(en))) continue
    if (t.enExclude && re(t.enExclude, "iu").test(en)) continue
    const z = maskProse(zh)
    for (const f of t.forbidden ?? []) {
      if (f.anywhere) continue // checkZh counts it
      const m = z.match(re(f.pattern, "u"))
      if (m) out.push({ kind: "pair-forbidden", term: t.id, detail: `${m[0]} (use ${t.zh})` })
    }
    const accept = t.accept ?? [escapeRe(t.zh)]
    if (t.requireInPair !== false && !accept.some((a) => re(a, "u").test(z))) {
      out.push({ kind: "missing-term", term: t.id, detail: `en has "${t.en}", zh lacks ${t.zh}` })
    }
  }
  return out
}

/** Keys whose text is a button, title, label or placeholder: no 。 at the end. */
const shortKeyRe = /(^|[.\]])(title|label|placeholder|button|tab|action|cta|heading|name)s?(\[\d+\])?$|(Title|Label|Placeholder|Button|Tab|Action|Heading)$/

/**
 * Rules for any Chinese text, paired or not: forbidden variants, AutoCorrect spacing and
 * punctuation, ASCII "...", 您, and a 。 closing a short label.
 */
export function checkZh(g, zh, { markdown = false, key = "" } = {}) {
  const out = []
  const z = maskProse(zh)
  for (const t of activeTerms(g)) {
    for (const f of t.forbidden ?? []) {
      if (!f.anywhere) continue
      for (const m of z.matchAll(re(f.pattern, "gu"))) {
        out.push({ kind: "forbidden", term: t.id, detail: `${m[0]} (use ${f.replace ?? t.zh})` })
      }
    }
  }
  for (const issue of typographyIssues(zh, markdown)) out.push({ kind: issue.kind, term: null, detail: JSON.stringify(issue.fixed) })
  for (const _ of findAsciiEllipsis(zh)) out.push({ kind: "ascii-ellipsis", term: null, detail: "..." })
  for (const _ of z.matchAll(/您/g)) out.push({ kind: "you-formal", term: null, detail: "您 (use 你)" })
  if (key && shortKeyRe.test(key) && /。$/.test(zh.trim()) && !/[。！？].+。$/.test(zh.trim())) {
    out.push({ kind: "trailing-period", term: null, detail: "。 at the end of a short label" })
  }
  return out
}

/**
 * Replace each forbidden variant that has a mechanical replacement. Pending terms are left alone
 * unless `pending` is set: their ruling may still flip.
 */
export function fixTerms(g, zh, { pending = false } = {}) {
  let s = zh
  for (const t of activeTerms(g)) {
    if (t.status === "pending" && !pending) continue
    for (const f of t.forbidden ?? []) {
      if (!f.anywhere || f.replace == null) continue
      const masked = maskProse(s)
      const hits = [...masked.matchAll(re(f.pattern, "gu"))].reverse()
      for (const m of hits) s = s.slice(0, m.index) + f.replace + s.slice(m.index + m[0].length)
    }
  }
  return s.replace(/您/g, "你")
}

/** Every mechanical fix: terms, then the ellipsis, then AutoCorrect's spacing and punctuation. */
export const fixAll = (g, s, { markdown = false, pending = false } = {}) => autocorrectText(fixEllipsis(fixTerms(g, s, { pending })), markdown)

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// ---------------------------------------------------------------------------------------------
// Pairs from TypeScript object literals

/**
 * The text of a string-ish node: a string literal, a template (expressions become `{0}`, `{1}`, …),
 * or an arrow function returning one. Anything else is null.
 */
export function stringOf(node) {
  if (!node) return null
  if (ts.isParenthesizedExpression(node)) return stringOf(node.expression)
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression?.(node)) return stringOf(node.expression)
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return { text: node.text, nodes: [node] }
  if (ts.isTemplateExpression(node)) {
    let text = node.head.text
    node.templateSpans.forEach((sp, i) => (text += `{${i}}` + sp.literal.text))
    return { text, nodes: [node] }
  }
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    if (ts.isBlock(node.body)) {
      const parts = []
      const visit = (n) => {
        if (ts.isReturnStatement(n) && n.expression) {
          const s = stringOf(n.expression)
          if (s) parts.push(s)
        } else ts.forEachChild(n, visit)
      }
      visit(node.body)
      if (!parts.length) return null
      return { text: parts.map((p) => p.text).join(" | "), nodes: parts.flatMap((p) => p.nodes) }
    }
    if (ts.isConditionalExpression(node.body)) {
      const a = stringOf(node.body.whenTrue)
      const b = stringOf(node.body.whenFalse)
      if (a || b) return { text: [a?.text, b?.text].filter(Boolean).join(" | "), nodes: [...(a?.nodes ?? []), ...(b?.nodes ?? [])] }
    }
    return stringOf(node.body)
  }
  return null
}

function propName(p) {
  if (!p.name) return null
  if (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) || ts.isNumericLiteral(p.name)) return p.name.text
  return null
}

function unwrap(node) {
  while (node && (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression?.(node))) node = node.expression
  return node
}

/** Walk two parallel object (or array) literals; call `pair(key, en, zh)` for each string leaf. */
export function walkParallel(enNode, zhNode, key, pair) {
  enNode = unwrap(enNode)
  zhNode = unwrap(zhNode)
  if (!enNode || !zhNode) return
  if (ts.isObjectLiteralExpression(enNode) && ts.isObjectLiteralExpression(zhNode)) {
    const zhProps = new Map()
    for (const p of zhNode.properties) if (ts.isPropertyAssignment(p)) zhProps.set(propName(p), p.initializer)
    for (const p of enNode.properties) {
      if (!ts.isPropertyAssignment(p)) continue
      const n = propName(p)
      if (n == null || !zhProps.has(n)) continue
      walkParallel(p.initializer, zhProps.get(n), key ? `${key}.${n}` : n, pair)
    }
    return
  }
  if (ts.isArrayLiteralExpression(enNode) && ts.isArrayLiteralExpression(zhNode)) {
    enNode.elements.forEach((e, i) => zhNode.elements[i] && walkParallel(e, zhNode.elements[i], `${key}[${i}]`, pair))
    return
  }
  const en = stringOf(enNode)
  const zh = stringOf(zhNode)
  if (en && zh) pair(key, en, zh)
}

export function parseTs(file, source = fs.readFileSync(file, "utf8")) {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
}

/** Top-level `const <name> = {…}` (typed or not) in a source file. */
export function findConst(sf, name) {
  let found = null
  const visit = (n) => {
    if (found) return
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer) found = n.initializer
    else ts.forEachChild(n, visit)
  }
  visit(sf)
  return found
}

/** Every object literal holding both an `en` and a `zh` property, paired leaf by leaf. */
export function enZhObjectPairs(sf) {
  const out = []
  const visit = (n) => {
    if (ts.isObjectLiteralExpression(n)) {
      const props = new Map()
      for (const p of n.properties) if (ts.isPropertyAssignment(p)) props.set(propName(p), p)
      if (props.has("en") && props.has("zh")) {
        const owner = ownerName(n)
        walkParallel(props.get("en").initializer, props.get("zh").initializer, owner, (key, en, zh) => out.push({ key, en, zh }))
        return
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return out
}

function ownerName(n) {
  const names = []
  for (let p = n.parent; p; p = p.parent) {
    if (ts.isPropertyAssignment(p)) names.unshift(propName(p))
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) {
      names.unshift(p.name.text)
      break
    }
  }
  return names.filter(Boolean).join(".")
}

// ---------------------------------------------------------------------------------------------
// The kit site's copy, as units the checker and the codemod share

const kitProviderFile = path.join(repoRoot, "packages/kit/src/components/kit-provider.tsx")
const zhJsonFile = path.join(siteRoot, "src/examples/zh.json")
const blocksDir = path.join(siteRoot, "src/blocks")
const contentDir = path.join(siteRoot, "src/content")

const rel = (f) => path.relative(repoRoot, f)

function lineOf(source, pos) {
  let line = 1
  for (let i = 0; i < pos && i < source.length; i++) if (source.charCodeAt(i) === 10) line++
  return line
}

/**
 * Every piece of zh copy in scope: { source, file, line, key, en?, zh, edit? }.
 * `edit(next)` returns the file text with this unit's zh replaced (the codemod uses it); units of
 * one file are applied from the end so earlier offsets stay valid.
 */
export function collectUnits() {
  const units = []

  // KitProvider: const en / const zh
  {
    const src = fs.readFileSync(kitProviderFile, "utf8")
    const sf = parseTs(kitProviderFile, src)
    walkParallel(findConst(sf, "en"), findConst(sf, "zh"), "", (key, en, zh) =>
      units.push({ source: "kit-provider", file: rel(kitProviderFile), line: lineOf(src, zh.nodes[0].getStart()), key, en: en.text, zh: zh.text, nodes: zh.nodes })
    )
  }

  // blocks: { en, zh } objects
  for (const f of fs.readdirSync(blocksDir).filter((f) => f.endsWith(".tsx")).sort()) {
    const file = path.join(blocksDir, f)
    const src = fs.readFileSync(file, "utf8")
    const sf = parseTs(file, src)
    const visit = (n) => {
      if (ts.isObjectLiteralExpression(n)) {
        const props = new Map()
        for (const p of n.properties) if (ts.isPropertyAssignment(p)) props.set(propName(p), p)
        if (props.has("en") && props.has("zh")) {
          walkParallel(props.get("en").initializer, props.get("zh").initializer, ownerName(n), (key, en, zh) =>
            units.push({ source: "blocks", file: rel(file), line: lineOf(src, zh.nodes[0].getStart()), key, en: en.text, zh: zh.text, nodes: zh.nodes })
          )
          return
        }
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
  }

  // demos: zh.json
  {
    const map = JSON.parse(fs.readFileSync(zhJsonFile, "utf8"))
    for (const [en, zh] of Object.entries(map)) {
      if (typeof zh !== "string" || en === zh) continue
      units.push({ source: "demos", file: rel(zhJsonFile), line: null, key: en, en, zh })
    }
  }

  // docs: descriptionZh in front matter, and *.zh.mdx bodies
  for (const sub of ["components", "docs", "design"]) {
    const dir = path.join(contentDir, sub)
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".mdx")).sort()) {
      const file = path.join(dir, f)
      const src = fs.readFileSync(file, "utf8")
      const fm = src.match(/^---\n([\s\S]*?)\n---/)
      if (fm) {
        const en = fm[1].match(/^description:\s*(.*)$/m)?.[1]
        const zhLine = fm[1].match(/^descriptionZh:\s*(.*)$/m)
        if (en && zhLine) {
          units.push({ source: "docs", file: rel(file), line: lineOf(src, src.indexOf(zhLine[0])), key: "descriptionZh", en: unquote(en), zh: unquote(zhLine[1]) })
        }
      }
      if (f.endsWith(".zh.mdx")) {
        const lines = src.split("\n")
        let inFence = false
        let inFm = false
        lines.forEach((l, i) => {
          if (i === 0 && l === "---") return void (inFm = true)
          if (inFm) {
            if (l === "---") inFm = false
            return
          }
          if (/^\s*(```|~~~)/.test(l)) return void (inFence = !inFence)
          if (inFence || !hasHan(l)) return
          units.push({ source: "docs", file: rel(file), line: i + 1, key: `${f}:${i + 1}`, zh: l, markdown: true })
        })
      }
    }
  }
  return units
}

const unquote = (s) => {
  s = s.trim()
  if (/^".*"$/.test(s)) return JSON.parse(s)
  if (/^'.*'$/.test(s)) return s.slice(1, -1).replace(/''/g, "'")
  return s
}

/** Everything the checker reports for one unit. */
export function checkUnit(g, u) {
  const out = []
  if (u.en != null) out.push(...checkPair(g, u.en, u.zh))
  out.push(...checkZh(g, u.zh, { markdown: u.markdown, key: u.key }))
  return out
}

export { kitProviderFile, zhJsonFile }

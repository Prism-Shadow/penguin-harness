/**
 * Demo copy in the site language. A demo's source (src/examples/*.tsx) is English, and it is also
 * the code a reader copies from "View Code", so it stays English. The Chinese demo is the same
 * module compiled a second time (imported as `name.tsx?zh`) with its copy swapped for the Chinese
 * from src/examples/zh.json. This file finds that copy and swaps it; the Vite plugin in
 * vite.config.ts and scripts/check-demo-zh.mjs both use it.
 *
 * What counts as copy: JSX text, and string or template literals that read as words (a letter and a
 * space, or a capital letter), outside imports, class names and the attributes in `codeAttrs`. A
 * template literal is keyed with `{0}`, `{1}`, … for its expressions, and its Chinese may reorder or
 * drop them. zh.json maps the English to the Chinese; a string that stays English (a product name, a
 * file path, code) maps to itself.
 */
import ts from "typescript"

/** Attributes and properties whose strings are code, not copy. */
const codeAttrs = new Set([
  "className", "class", "variant", "size", "type", "href", "src", "avatar", "id", "htmlFor", "key", "role", "side", "align",
  "orientation", "mode", "dir", "lang", "name", "inputMode", "autoComplete", "form", "method", "target", "rel", "as",
  "sizes", "accept", "pattern", "d", "viewBox", "fill", "stroke", "dataKey", "nameKey", "labelKey", "icon", "color",
  "language", "locale", "format", "url", "path", "file", "filename", "fileName", "mimeType", "kind", "status",
  "tone", "state", "layout", "position", "placement", "animation", "easing", "font", "shortcut", "keys", "hotkey",
  "accessKey", "enterKeyHint", "autoCapitalize", "spellCheck", "itemID", "itemType", "slot", "style", "fontFamily",
])

/** Calls whose string arguments are code, not copy. */
const codeCalls = new Set(["cn", "cva", "clsx", "require", "import", "matchMedia", "querySelector", "querySelectorAll", "getElementById", "addEventListener", "removeEventListener", "format", "parse", "parseISO", "useMediaQuery", "setProperty", "getPropertyValue", "toLocaleString", "toLocaleDateString", "toLocaleTimeString", "Intl"])

/** Looks like words a reader sees: a letter, and a space or a capital. */
export function isCopy(s) {
  if (!/[A-Za-z]/.test(s)) return false
  if (/^\s*$/.test(s)) return false
  if (/^(https?:|mailto:|\/|\.\/|@)/.test(s.trim()) || /^#\S*$/.test(s.trim())) return false
  return /\s/.test(s.trim()) || /[A-Z]/.test(s)
}

/** React's JSX text rule: trim each line, drop blank lines, join the rest with one space. */
export function jsxTextValue(raw) {
  const lines = raw.split(/\r\n|\n|\r/)
  let last = -1
  lines.forEach((l, i) => {
    if (/[^ \t]/.test(l)) last = i
  })
  let out = ""
  lines.forEach((line, i) => {
    const first = i === 0
    const isLast = i === lines.length - 1
    let t = line.replace(/\t/g, " ")
    if (!first) t = t.replace(/^[ ]+/, "")
    if (!isLast) t = t.replace(/[ ]+$/, "")
    if (t) {
      if (i !== last) t += " "
      out += t
    }
  })
  return out
}

/** In data (`{ name: "Web search" }`) these name what a reader sees; on a JSX element they are code. */
const copyProps = new Set(["name", "status", "state", "kind", "label", "title"])

function attrName(node) {
  // `<X title="…">`, `{ title: "…" }`, `title = "…"`
  const p = node.parent
  if (!p) return null
  if (ts.isJsxAttribute(p)) return p.name.getText()
  if (ts.isJsxExpression(p) && p.parent && ts.isJsxAttribute(p.parent)) return p.parent.name.getText()
  if (ts.isPropertyAssignment(p) && p.initializer === node) {
    const name = p.name.getText().replace(/^["']|["']$/g, "")
    return copyProps.has(name) ? null : name
  }
  return null
}

function inCodeCall(node) {
  for (let n = node.parent; n; n = n.parent) {
    if (ts.isCallExpression(n)) {
      const callee = n.expression.getText()
      const last = callee.split(".").pop()
      if (codeCalls.has(callee) || codeCalls.has(last) || callee.startsWith("console.")) return true
    }
    if (ts.isJsxAttribute(n)) return codeAttrs.has(n.name.getText())
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isBlock(n) || ts.isSourceFile(n)) return false
  }
  return false
}

/** `export const title = "…"`: a chart's index entry (scripts/lib/agent-docs.mjs), not what it shows. */
function inExportedConst(node) {
  const d = node.parent
  if (!d || !ts.isVariableDeclaration(d) || d.initializer !== node) return false
  const st = d.parent?.parent
  return !!st && ts.isVariableStatement(st) && !!st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
}

function skipLiteral(node, opts = {}) {
  const p = node.parent
  if (!p) return true
  if (opts.skipExports && inExportedConst(node)) return true
  if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isExternalModuleReference(p)) return true
  if (ts.isLiteralTypeNode(p)) return true
  if (ts.isPropertyAssignment(p) && p.name === node) return true
  if (ts.isElementAccessExpression(p) && p.argumentExpression === node) return true
  if (ts.isJsxAttribute(p) && /^(data-|aria-(controls|labelledby|describedby|owns|activedescendant))/.test(p.name.getText())) return true
  const a = attrName(node)
  if (a && codeAttrs.has(a)) return true
  if (inCodeCall(node)) return true
  // a directive ("use client")
  if (ts.isExpressionStatement(p)) return true
  return false
}

/** Every piece of copy in a demo, in order: { key, kind, start, end, node } */
export function findCopy(source, fileName = "demo.tsx", opts = {}) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const out = []
  const visit = (node) => {
    if (ts.isJsxText(node)) {
      const v = jsxTextValue(node.getFullText())
      const core = v.trim()
      if (core && /[A-Za-z]/.test(core)) out.push({ kind: "jsx", key: core, value: v, start: node.pos, end: node.end })
      return
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (!skipLiteral(node, opts) && isCopy(node.text)) {
        out.push({ kind: "str", key: node.text, start: node.getStart(), end: node.getEnd(), jsxAttr: ts.isJsxAttribute(node.parent) })
      }
      return
    }
    if (ts.isTemplateExpression(node)) {
      if (!skipLiteral(node, opts)) {
        const parts = [node.head.text]
        const exprs = []
        node.templateSpans.forEach((s, i) => {
          parts.push(`{${i}}`, s.literal.text)
          exprs.push(s.expression.getText())
        })
        const key = parts.join("")
        const words = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" ")
        if (/[A-Za-z]{2}/.test(words) && isCopy(key.replace(/\{\d+\}/g, " x "))) {
          out.push({ kind: "tpl", key, exprs, start: node.getStart(), end: node.getEnd() })
        }
      }
      // expressions inside the template may hold copy of their own
      node.templateSpans.forEach((s) => ts.forEachChild(s, visit))
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

const q = (s) => JSON.stringify(s)
const tplEscape = (s) => s.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${")

/**
 * The zh.json key for one string of one demo. An entry "<file>.tsx:<en>" overrides "<en>" in that
 * file only, for an English word with two Chinese meanings ("Name" of a person is 姓名, of a thing 名称).
 */
export function scopedKey(fileName, key) {
  return `${fileName.split("/").pop()}:${key}`
}

/** The demo with its copy in Chinese. Copy with no entry in `map` stays as it is. */
export function translateSource(source, map, fileName, opts = {}) {
  map = new Proxy(map, { get: (m, k) => (typeof k === "string" && fileName && m[scopedKey(fileName, k)] != null ? m[scopedKey(fileName, k)] : m[k]) })
  const found = findCopy(source, fileName, opts)
  // Copy inside a template's expressions is translated with the template (below), not on its own.
  const inTemplate = (h) => found.some((t) => t.kind === "tpl" && t !== h && t.start <= h.start && h.end <= t.end)
  const hits = found.filter((h) => !inTemplate(h) && (h.kind === "tpl" || (map[h.key] != null && map[h.key] !== h.key)))
  let s = source
  for (const h of hits.sort((a, b) => b.start - a.start)) {
    const zh = map[h.key] ?? h.key
    let rep
    if (h.kind === "jsx") {
      const lead = h.value.match(/^\s*/)[0]
      // A space before the next element separates English words; after 。 or ，it is a visible gap.
      const trail = /[\u3000-\u303f\uff00-\uffef]$/.test(zh) ? "" : h.value.match(/\s*$/)[0]
      rep = `{${q(lead + zh + trail)}}`
    } else if (h.kind === "str") {
      rep = h.jsxAttr ? `{${q(zh)}}` : q(zh)
    } else {
      const exprs = h.exprs.map((e) => translateSource(`(${e})`, map, fileName, opts).slice(1, -1))
      rep = "`" + zh.split(/(\{\d+\})/).map((p) => {
        const m = p.match(/^\{(\d+)\}$/)
        return m ? "${" + exprs[Number(m[1])] + "}" : tplEscape(p)
      }).join("") + "`"
    }
    s = s.slice(0, h.start) + rep + s.slice(h.end)
  }
  // A chart formats its dates in the page's language: its "en-US" locale becomes `opts.dateLocale`.
  // Intl writes Chinese dates unspaced ("7月16日"); the glossary spaces digits from CJK ("7 月 16 日"),
  // so a zh date call is followed by the same spacing the rest of our zh dates carry.
  if (opts.dateLocale) s = localizeDates(s, opts.dateLocale)
  return s
}

const ZH_DATE_SPACING = '.replace(/(\\d)([年月日])/g, "$1 $2").replace(/([年月])(\\d)/g, "$1 $2")'

/** Swaps "en-US" for `locale` in every toLocale*String call; for zh, spaces the digits too. */
function localizeDates(s, locale) {
  const re = /\.toLocale(?:Date|Time)?String\(\s*"en-US"/g
  let out = ""
  let last = 0
  for (let m; (m = re.exec(s)); ) {
    const open = m.index + m[0].indexOf("(")
    let depth = 0
    let end = open
    for (; end < s.length; end++) {
      if (s[end] === "(") depth++
      else if (s[end] === ")" && --depth === 0) break
    }
    const call = s.slice(m.index, end + 1).replace('"en-US"', q(locale))
    out += s.slice(last, m.index) + call + (locale.startsWith("zh") ? ZH_DATE_SPACING : "")
    last = end + 1
    re.lastIndex = last
  }
  return out + s.slice(last)
}

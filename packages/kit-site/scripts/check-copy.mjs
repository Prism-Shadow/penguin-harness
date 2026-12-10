/**
 * No redundant UI text (packages/kit/DESIGN.md §Voice, R1–R12): reads the copy of the kit and the
 * site, en and zh, and checks every line of secondary text against the rules in lib/copy-rules.mjs.
 *
 *   node scripts/check-copy.mjs                    check; exit 1 on a new blocking violation
 *   node scripts/check-copy.mjs --verbose          also list every warning
 *   node scripts/check-copy.mjs --json             every finding as JSON
 *   node scripts/check-copy.mjs --update-baseline  write today's blocking violations to the baseline
 *
 * Blocking: 37 (a tooltip, title or aria-label equal to the element's visible text), 38 (a
 * description, lead or hint that opens "This page…", "Manage your…", "Welcome…", 本页、管理你的、欢迎…),
 * 42 (a page for people that reads as a spec) and 43 (a straight apostrophe or quote in an English UI
 * string of a demo, block or site file, or of the kit's en dictionary in kit-provider.tsx: DESIGN.md
 * §Voice asks for ’ “ ”; straight marks are for code).
 * Warnings, printed with counts: 36 (a description that echoes its title), 39 (length budget per
 * kind), 40 (more than half the cards in a file carry a description), 41 (the same description on
 * sibling cards or charts).
 *
 * What is read, with the TypeScript parser so the checks see real prop values:
 *   - the kit's components (37) and its default strings in kit-provider.tsx (38);
 *   - the site's demos (src/examples, their Chinese from src/examples/zh.json), charts, blocks, the
 *     home cards (src/cards), the pages and site strings, and the MDX front matter and first paragraph.
 * Copy is found two ways. In JSX, a `*Description` part is paired with the `*Title` or `*Label`
 * beside it, a `TooltipContent` with its `TooltipTrigger`, and `description`/`lead`/`hint` props with
 * `title`/`label`. In a copy table (`const copy = { en: {…}, zh: {…} }`, or `const en`/`const zh`),
 * a key names its kind (`lead`, `fooHint`, `emptyBody`) and its partner (`title`, `foo`). JSX
 * expressions such as `{t.lead}` or `{c.sessions.title}` resolve through the file's tables, or those of
 * a local module it imports, so a block is checked in both languages.
 *
 * Exempt from 37: an element with no visible text (an icon-only control, whose tooltip names it), a
 * `title` on a truncated label (`truncate`, `line-clamp-*`: DESIGN.md asks for it), and
 * SidebarMenuButton's `tooltip`, which shows only when the sidebar is collapsed to icons.
 *
 * `copy-ignore <ids>` on the line, or `copy-ignore-next-line <ids>` on the line above, silences a
 * deliberate exception. The baseline (scripts/copy-baseline.json) lists the blocking violations the
 * gate tolerates until the cleanup in docs/ui-rewrite/copy-cleanup.md empties it; an entry that no
 * longer matches is printed as stale (a warning, so a fix merged elsewhere doesn't break the gate);
 * drop it with --update-baseline. The baseline only shrinks.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import ts from "typescript"

import { echo, kindOfKey, normalize, opener, overBudget, partnerKeys, sentences } from "./lib/copy-rules.mjs"

const site = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const kit = path.resolve(site, "../kit")
const repo = path.resolve(site, "../..")
const baselineFile = path.join(site, "scripts/copy-baseline.json")
const args = process.argv.slice(2)
const verbose = args.includes("--verbose")
const asJson = args.includes("--json")
const update = args.includes("--update-baseline")

const zhMap = JSON.parse(fs.readFileSync(path.join(site, "src/examples/zh.json"), "utf8"))
const BLOCKING = new Set(["37", "38", "42", "43"])
const NAMES = {
  36: "description echoes its title",
  37: "tooltip, title or aria-label repeats the visible text",
  38: "description opens by describing the screen",
  39: "over the length budget",
  40: "description on most cards in a file",
  41: "same description on sibling cards",
  42: "a page for people reads as a spec",
  43: "straight quote or apostrophe in an English UI string",
}

const rel = (f) => path.relative(repo, f)
const findings = []
const seen = new Set()
function report(check, file, line, lang, text, detail) {
  const key = `${check}|${file}|${line}|${lang}|${text}`
  if (seen.has(key)) return
  // A zh line with no Chinese is a demo string with no entry yet, or one that stays English: its en twin reports it.
  if (lang === "zh" && !/[\u3400-\u9fff]/.test(text)) return
  seen.add(key)
  if (ignored(file, line, check)) return
  findings.push({ check, file: rel(file), line, lang, text, detail })
}

const sourceLines = new Map()
function ignored(file, line, check) {
  if (!sourceLines.has(file)) sourceLines.set(file, fs.readFileSync(file, "utf8").split("\n"))
  const lines = sourceLines.get(file)
  const hit = (l, re) => {
    const m = l?.match(re)
    if (!m) return false
    const ids = m[1].match(/\d+/g)
    return !ids || ids.includes(String(check))
  }
  return hit(lines[line - 1], /copy-ignore(?!-next-line)\b(.*)$/) || hit(lines[line - 2], /copy-ignore-next-line\b(.*)$/)
}

// ---- copy tables -------------------------------------------------------------------------------

const lineOf = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1

/** An object literal as a tree: strings become { s, file, line }, objects and arrays recurse. */
function toTree(node, sf, file) {
  if (ts.isStringLiteralLike(node)) return { s: node.text, file, line: lineOf(sf, node) }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression?.(node)) return toTree(node.expression, sf, file)
  if (ts.isArrayLiteralExpression(node)) return node.elements.map((e) => toTree(e, sf, file))
  if (ts.isObjectLiteralExpression(node)) {
    const o = {}
    for (const p of node.properties) {
      if (!ts.isPropertyAssignment(p)) continue
      const k = p.name.getText(sf).replace(/^["']|["']$/g, "")
      const v = toTree(p.initializer, sf, file)
      if (v !== undefined) o[k] = v
    }
    return o
  }
  return undefined
}
const isLeaf = (v) => v && typeof v === "object" && typeof v.s === "string" && "line" in v
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v) && !isLeaf(v)

/** The copy tables in a file: { en, zh } trees, and bilingual leaves `{ en: "…", zh: "…" }`. */
function tablesOf(sf, file) {
  const tables = { en: {}, zh: {} }
  const pairs = []
  const visit = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && ["en", "zh"].includes(n.name.text) && n.initializer) {
      const t = toTree(n.initializer, sf, file)
      if (isObj(t)) Object.assign(tables[n.name.text], t)
    }
    if (ts.isObjectLiteralExpression(n)) {
      const t = toTree(n, sf, file)
      if (isObj(t?.en) && isObj(t?.zh)) {
        Object.assign(tables.en, t.en)
        Object.assign(tables.zh, t.zh)
      } else if (isLeaf(t?.en) && isLeaf(t?.zh)) {
        const p = n.parent
        const key = p && ts.isPropertyAssignment(p) ? p.name.getText(sf) : ""
        pairs.push({ key, en: t.en, zh: t.zh })
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return { tables, pairs }
}

const parsed = new Map()
function parse(file) {
  if (!parsed.has(file)) {
    const sf = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.TSX)
    parsed.set(file, { sf, ...tablesOf(sf, file) })
  }
  return parsed.get(file)
}
const hasTables = (t) => Object.keys(t.en).length > 0 || Object.keys(t.zh).length > 0

/** A file's own tables, else those of the local modules it imports (cards/index.tsx reads content.ts). */
function resolveTables(file) {
  const own = parse(file)
  if (hasTables(own.tables)) return own.tables
  const merged = { en: {}, zh: {} }
  for (const st of own.sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier) || !st.moduleSpecifier.text.startsWith(".")) continue
    const base = path.resolve(path.dirname(file), st.moduleSpecifier.text)
    const dep = [".ts", ".tsx"].map((e) => base + e).find((f) => fs.existsSync(f))
    if (!dep || dep.includes("/site/")) continue
    const t = parse(dep).tables
    Object.assign(merged.en, t.en)
    Object.assign(merged.zh, t.zh)
  }
  return merged
}

/** Walks a copy table: secondary text by key name, paired with its title by sibling key. */
function walkTable(node, lang, units, parentKey = "") {
  if (Array.isArray(node)) {
    for (const v of node) walkTable(v, lang, units, parentKey)
    return
  }
  if (!isObj(node)) return
  for (const [k, v] of Object.entries(node)) {
    const kind = kindOfKey(k)
    if (kind && isLeaf(v)) {
      const partner = partnerKeys(k).map((p) => node[p]).find(isLeaf)
      // A description beside a `label` (a switch row, a radio option) is a hint, not a card's.
      const pk = partnerKeys(k).find((p) => isLeaf(node[p]))
      units.push({ kind: kind === "card" && pk === "label" ? "hint" : kind, lang, text: v.s, title: partner?.s, file: v.file, line: v.line, key: k, card: kind === "card" && pk === "title" ? node : null })
    } else if (kind && isObj(v)) {
      // `leads: { profile: "…" }` beside `sections: { profile: "Profile" }`.
      const siblings = Object.values(node).filter((o) => isObj(o) && o !== v)
      for (const [ck, cv] of Object.entries(v)) {
        if (!isLeaf(cv)) continue
        const partner = siblings.map((o) => o[ck]).find(isLeaf)
        units.push({ kind, lang, text: cv.s, title: partner?.s, file: cv.file, line: cv.line, key: `${k}.${ck}` })
      }
    } else walkTable(v, lang, units, k)
  }
}

// ---- JSX ---------------------------------------------------------------------------------------

const tagName = (el) => (ts.isJsxElement(el) ? el.openingElement.tagName : el.tagName).getText()
const attrsOf = (el) => (ts.isJsxElement(el) ? el.openingElement.attributes : el.attributes).properties.filter(ts.isJsxAttribute)
const attr = (el, name) => attrsOf(el).find((a) => a.name.getText() === name)
const childElements = (el) => (ts.isJsxElement(el) ? el.children.filter((c) => ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c)) : [])

/** An expression's text in one language: a literal, or a path through the copy tables. */
function resolveExpr(expr, tables, lang, sf, file) {
  if (!expr) return null
  if (ts.isStringLiteralLike(expr)) return { s: expr.text, file, line: lineOf(sf, expr) }
  if (ts.isParenthesizedExpression(expr)) return resolveExpr(expr.expression, tables, lang, sf, file)
  const segs = []
  let e = expr
  while (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) {
    if (ts.isPropertyAccessExpression(e)) segs.unshift(e.name.text)
    else segs.unshift(ts.isStringLiteralLike(e.argumentExpression) || ts.isNumericLiteral(e.argumentExpression) ? e.argumentExpression.text : "*")
    e = e.expression
  }
  if (!segs.length || !ts.isIdentifier(e)) return null
  for (let drop = 0; drop < segs.length; drop++) {
    let p = segs.slice(drop)
    if (p[0] === "*" || p[0] === "en" || p[0] === "zh") p = p.slice(1)
    if (!p.length || p.includes("*")) continue
    let v = tables[lang]
    for (const s of p) v = v?.[s]
    if (isLeaf(v)) return v
  }
  return null
}

const ENTITIES = { amp: "&", apos: "'", quot: '"', lt: "<", gt: ">", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" }
const decode = (s) => s.replace(/&(\w+);/g, (m, e) => ENTITIES[e] ?? m)

/** The text an element shows, per language: its JSX text and resolvable expressions, attributes aside. */
function visibleText(el, tables, lang, sf, file) {
  const parts = []
  let unresolved = []
  const visit = (n) => {
    if (ts.isJsxText(n)) {
      const t = n.getText().replace(/\s+/g, " ")
      if (t.trim()) parts.push(decode(lang === "zh" && file.includes("/examples/") ? zhMap[t.trim()] ?? t : t))
      return
    }
    // A part that renders its own text (<SelectValue />, <ElapsedTime />): unknown, so not equal.
    if (ts.isJsxSelfClosingElement(n) && /^[A-Z]/.test(tagName(n)) && !/Icon$|^(?:Spinner|Kbd|Separator|Avatar\w*)$/.test(tagName(n))) {
      unresolved.push(`<${tagName(n)} />`)
      return
    }
    if (ts.isJsxExpression(n)) {
      if (!n.expression) return
      const r = resolveExpr(n.expression, tables, lang, sf, file)
      if (r) parts.push(r.s)
      else if (!ts.isJsxElement(n.expression) && !ts.isJsxSelfClosingElement(n.expression)) unresolved.push(n.expression.getText(sf))
      else visit(n.expression)
      return
    }
    // Text only a screen reader gets (sr-only) is not visible text.
    if (ts.isJsxElement(n) && !/\bsr-only\b/.test(classOf(n))) for (const c of n.children) visit(c)
  }
  if (ts.isJsxElement(el)) for (const c of el.children) visit(c)
  return { text: parts.join(" ").replace(/\s+/g, " ").replace(/\s+([.,;:!?。，；：！？])/g, "$1").trim(), unresolved }
}

/** An attribute's value per language: { s, file, line } or { src } for an expression left unresolved. */
function attrValue(a, tables, lang, sf, file) {
  const init = a.initializer
  if (!init) return null
  if (ts.isStringLiteral(init)) {
    const s = lang === "zh" && file.includes("/examples/") ? zhMap[init.text] ?? init.text : init.text
    return { s, file, line: lineOf(sf, init) }
  }
  if (ts.isJsxExpression(init) && init.expression) {
    const r = resolveExpr(init.expression, tables, lang, sf, file)
    if (r) return r
    return { src: init.expression.getText(sf), file, line: lineOf(sf, init) }
  }
  return null
}

const TRUNCATED = /\b(?:truncate|line-clamp-\d+|text-ellipsis)\b/
const classOf = (el) => {
  const a = attr(el, "className")
  return a?.initializer ? a.initializer.getText() : ""
}

const PREFIX_KIND = [
  [/^(?:Card|EntityCard|Section|PageHeader|ChatHeader|Stat)$/, "card"],
  [/^Field$/, "hint"],
  [/^Empty$/, "empty"],
  [/^(?:Dialog|AlertDialog|Sheet|Drawer|Popover|Confirmation|FloatingPanel|Questionnaire)$/, "dialog"],
]
const kindOfPrefix = (p) => PREFIX_KIND.find(([re]) => re.test(p))?.[1] ?? "item"

function checkJsx(file, langs) {
  const { sf } = parse(file)
  const tables = resolveTables(file)
  const units = []
  const cards = { total: 0, described: 0 }

  // 37: one attribute against the visible text, in every language the file speaks.
  const tooltipEcho = (el, a, what, visibleOf = el) => {
    for (const lang of langs) {
      const v = attrValue(a, tables, lang, sf, file)
      if (!v) continue
      const vis = visibleText(visibleOf, tables, lang, sf, file)
      let equal = false
      if (v.s != null && vis.text && !vis.unresolved.length) equal = normalize(v.s) === normalize(vis.text)
      // The same expression on both sides (`title={name}>{name}`) is equal in any language.
      else if (v.src && !vis.text && vis.unresolved.length === 1) equal = vis.unresolved[0] === v.src
      if (equal) report("37", v.file ?? file, v.line, lang, v.s ?? `{${v.src}}`, `${what} on <${tagName(el)}> repeats its text`)
    }
  }

  const visit = (n) => {
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const name = tagName(n)
      const title = attr(n, "title")
      if (title && /^[a-z]/.test(name) && !TRUNCATED.test(classOf(n))) tooltipEcho(n, title, "title")
      const aria = attr(n, "aria-label")
      if (aria) tooltipEcho(n, aria, "aria-label")
      const tip = attr(n, "tooltip")
      if (tip && name !== "SidebarMenuButton") tooltipEcho(n, tip, "tooltip")

      if (name === "Tooltip") {
        const kids = childElements(n)
        const trigger = kids.find((k) => tagName(k) === "TooltipTrigger")
        const content = kids.find((k) => tagName(k) === "TooltipContent")
        if (trigger && content) {
          for (const lang of langs) {
            const a = visibleText(trigger, tables, lang, sf, file)
            const b = visibleText(content, tables, lang, sf, file)
            if (a.text && b.text && !a.unresolved.length && normalize(a.text) === normalize(b.text))
              report("37", file, lineOf(sf, content), lang, b.text, "TooltipContent repeats its trigger's text")
          }
        }
      }
      if (name === "TooltipContent") {
        for (const lang of langs) {
          const b = visibleText(n, tables, lang, sf, file)
          if (b.text && !b.unresolved.length) units.push({ kind: "tooltip", lang, text: b.text, file, line: lineOf(sf, n) })
        }
      }

      // Title and description parts side by side: CardTitle + CardDescription, FieldLabel + FieldDescription.
      const kids = childElements(n)
      for (const d of kids) {
        const m = tagName(d).match(/^(\w*?)Description$/)
        if (!m) continue
        const t = kids.find((k) => new RegExp(`^${m[1]}(?:Title|Label|Heading)$`).test(tagName(k)))
        for (const lang of langs) {
          const dv = visibleText(d, tables, lang, sf, file)
          if (!dv.text) continue
          const tv = t ? visibleText(t, tables, lang, sf, file) : null
          const at = d.children.find((c) => ts.isJsxExpression(c) && c.expression)
          const src = at ? resolveExpr(at.expression, tables, lang, sf, file) : null
          units.push({ kind: kindOfPrefix(m[1]), lang, text: dv.text, title: tv?.text || undefined, file: src?.file ?? file, line: src?.line ?? lineOf(sf, d), group: `${file}:${m[1]}` })
        }
      }
      // description / lead / hint props beside title / label.
      for (const a of attrsOf(n)) {
        const k = a.name.getText()
        if (!["description", "lead", "hint", "subtitle"].includes(k)) continue
        const tAttr = attr(n, "title") ?? attr(n, "label")
        for (const lang of langs) {
          const v = attrValue(a, tables, lang, sf, file)
          if (v?.s == null) continue
          const tv = tAttr ? attrValue(tAttr, tables, lang, sf, file) : null
          units.push({ kind: k === "hint" ? "hint" : "card", lang, text: v.s, title: tv?.s, file: v.file, line: v.line })
        }
      }
      if (name === "Card") {
        cards.total++
        let has = false
        const find = (x) => {
          if (has) return
          if ((ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x)) && tagName(x) === "CardDescription") has = true
          else ts.forEachChild(x, find)
        }
        ts.forEachChild(n, find)
        if (has) cards.described++
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return { units, cards }
}

// ---- MDX ---------------------------------------------------------------------------------------

function checkMdx(file) {
  const src = fs.readFileSync(file, "utf8")
  const units = []
  const fm = src.match(/^---\n([\s\S]*?)\n---\n/)
  const field = (k) => {
    const m = fm?.[1].match(new RegExp(`^${k}:\\s*(.+)$`, "m"))
    return m ? { s: m[1].trim().replace(/^["']|["']$/g, ""), line: fm[1].slice(0, m.index).split("\n").length + 1 } : null
  }
  const lang = file.endsWith(".zh.mdx") ? "zh" : "en"
  const title = field("title")?.s
  const d = field("description")
  if (d) units.push({ kind: "page", lang, text: d.s, title, file, line: d.line })
  const dz = field("descriptionZh")
  if (dz) units.push({ kind: "page", lang: "zh", text: dz.s, file, line: dz.line })
  // The page's first paragraph is its lead.
  const body = fm ? src.slice(fm[0].length) : src
  const offset = fm ? fm[0].split("\n").length - 1 : 0
  const lines = body.split("\n")
  const i = lines.findIndex((l) => /^\p{L}/u.test(l.trim()) && !/^(?:import|export)\b/.test(l))
  if (i >= 0 && !lines.slice(0, i).some((l) => /^#{1,6} /.test(l))) units.push({ kind: "lead", lang, text: lines[i].trim(), title, file, line: offset + i + 1 })
  return units
}

// ---- run ---------------------------------------------------------------------------------------

// The repo-wide ai-slop scanner carries a copy of the rules; it must not drift from this one.
{
  const block = (f) => {
    const t = fs.readFileSync(f, "utf8")
    const a = t.indexOf("// <rules>")
    const b = t.indexOf("// </rules>")
    return a >= 0 && b > a ? t.slice(a, b) : null
  }
  const tells = path.join(repo, ".agents/skills/penguin-harness-dev/reference/ai-slop/copy-tells.mjs")
  if (fs.existsSync(tells) && block(tells) !== block(path.join(site, "scripts/lib/copy-rules.mjs"))) {
    console.error(`check-copy: the rules in ${rel(tells)} differ from scripts/lib/copy-rules.mjs; copy the <rules> block over`)
    process.exit(1)
  }
}

// A probe first: with no violation of 37 left in the baseline, a broken detector would pass in
// silence. Each line of PROBE marked `hit` must be reported, and nothing else.
const PROBE = `export default function P({ name }: { name: string }) {
  return (<div>
    <button aria-label="Save draft">Save draft</button>{/* hit */}
    <span title="Open file">Open file</span>{/* hit */}
    <a title={name}>{name}</a>{/* hit */}
    <Tooltip><TooltipTrigger render={<Button />}>Upload image</TooltipTrigger><TooltipContent>Upload image</TooltipContent></Tooltip>{/* hit */}
    <span className="truncate" title={name}>{name}</span>
    <Tooltip><TooltipTrigger render={<Button aria-label="Upload" />}><UploadIcon /></TooltipTrigger><TooltipContent>Upload</TooltipContent></Tooltip>
    <SidebarMenuButton tooltip="Sessions">Sessions</SidebarMenuButton>
    <SelectTrigger aria-label="Format">Format <SelectValue /></SelectTrigger>
  </div>)
}
`
{
  const dir = path.join(site, "node_modules/.cache/check-copy")
  fs.mkdirSync(dir, { recursive: true })
  const probe = path.join(dir, "probe.tsx")
  fs.writeFileSync(probe, PROBE)
  checkJsx(probe, ["en"])
  const got = findings.splice(0).map((f) => f.line)
  const want = PROBE.split("\n").flatMap((l, i) => (l.includes("/* hit */") ? [i + 1] : []))
  if (got.join() !== want.join()) {
    console.error(`check-copy: the probe for 37 reported lines ${got.join(", ") || "none"}, expected ${want.join(", ")}`)
    process.exit(1)
  }
}

const ls = (dir, re) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => re.test(f)).sort().map((f) => path.join(dir, f)) : [])
const src = path.join(site, "src")
const SURFACES = [
  // [dir, files, languages]
  ["kit", ls(path.join(kit, "src/components"), /\.tsx$/), ["en"]],
  ["examples", ls(path.join(src, "examples"), /\.tsx$/), ["en", "zh"]],
  ["charts", ls(path.join(src, "charts"), /\.tsx$/), ["en"]],
  ["blocks", ls(path.join(src, "blocks"), /\.tsx$/), ["en", "zh"]],
  ["cards", ls(path.join(src, "cards"), /\.tsx?$/), ["en", "zh"]],
  ["pages", [...ls(path.join(src, "pages"), /\.tsx$/), path.join(src, "site/strings.ts")], ["en", "zh"]],
]
const allUnits = []
const cardFiles = []
for (const [surface, files, langs] of SURFACES) {
  for (const file of files) {
    const { tables, pairs } = parse(file)
    const units = []
    // Copy tables (blocks, cards, pages): walk them directly, so nothing depends on how JSX reads them.
    for (const lang of ["en", "zh"]) walkTable(tables[lang], lang, units)
    // Bilingual leaves `{ en, zh }` under a `description` key: a block's or chart's index entry.
    for (const p of pairs) if (kindOfKey(p.key)) for (const lang of ["en", "zh"]) units.push({ kind: "meta", lang, text: p[lang].s, file, line: p[lang].line })
    if (file.endsWith(".tsx")) {
      const j = checkJsx(file, langs)
      units.push(...j.units)
      if (j.cards.total) cardFiles.push({ file, ...j.cards })
      // `export const description = "…"`: a chart's or demo's index entry.
      for (const st of parse(file).sf.statements) {
        if (!ts.isVariableStatement(st)) continue
        for (const d of st.declarationList.declarations)
          if (ts.isIdentifier(d.name) && d.name.text === "description" && d.initializer && ts.isStringLiteralLike(d.initializer))
            units.push({ kind: "meta", lang: "en", text: d.initializer.text, file, line: lineOf(parse(file).sf, d) })
      }
    }
    for (const u of units) allUnits.push({ ...u, surface })
  }
}
for (const f of [...ls(path.join(src, "content/components"), /\.mdx$/), ...ls(path.join(src, "content/docs"), /\.mdx$/)])
  for (const u of checkMdx(f)) allUnits.push({ ...u, surface: "mdx" })


// ---- 42: a page for people is not a spec (DESIGN.md §Voice R13) ----------------------------------
// Docs, component, pattern and design pages: a long list of rules, a paragraph of more than three
// sentences, an en/zh copy table on a page, or a title too long for the sidebar. The full rule
// list and the copy tables belong in the agent's .md, not on the page.
const LIST_MAX = 5
const PARA_MAX = 3
const TITLE_MAX = { en: 28, zh: 12 }
function checkPageBody(file) {
  const raw = fs.readFileSync(file, "utf8")
  const fm = raw.match(/^---\n([\s\S]*?)\n---\n/)
  const lang = file.endsWith(".zh.mdx") ? "zh" : "en"
  const out = []
  const width = (t) => [...t].reduce((n, ch) => n + (/[㐀-鿿＀-￯　-〿]/.test(ch) ? 1 : 0.5), 0)
  for (const [k, l] of [["title", lang], ["titleZh", "zh"]]) {
    const m = fm?.[1].match(new RegExp(`^${k}:\\s*(.+)$`, "m"))
    if (!m) continue
    const t = m[1].trim().replace(/^["']|["']$/g, "")
    const w = l === "zh" ? width(t) : t.length
    if (w > TITLE_MAX[l]) out.push({ line: fm[1].slice(0, m.index).split("\n").length + 1, lang: l, text: t, detail: `title ${Math.round(w)} wide, over ${TITLE_MAX[l]}: name it, move the list to the description` })
  }
  const lines = raw.split("\n")
  let fence = false
  let list = []
  let para = []
  const flushList = () => {
    if (list.length > LIST_MAX) out.push({ line: list[0].i + 1, lang, text: list[0].t.slice(0, 80), detail: `a list of ${list.length} items, over ${LIST_MAX}: keep the rules that show on the page, the rest go to the agent .md` })
    list = []
  }
  const flushPara = () => {
    const t = para.map((p) => p.t).join(" ")
    const n = sentences(t.replace(/`[^`]*`/g, "x"))
    if (para.length && n > PARA_MAX) out.push({ line: para[0].i + 1, lang, text: t.slice(0, 80), detail: `a paragraph of ${n} sentences, over ${PARA_MAX}` })
    para = []
  }
  const start = fm ? fm[0].split("\n").length - 1 : 0
  for (let i = start; i < lines.length; i++) {
    const l = lines[i]
    const t = l.trim()
    if (/^(```|~~~)/.test(t)) { fence = !fence; flushList(); flushPara(); continue }
    if (fence) continue
    if (/^(\d+\.|[-*+])\s+/.test(t)) {
      flushPara()
      // A list of links (a contents list, "see also") is navigation, not rules.
      if (!/^(\d+\.|[-*+])\s+\[[^\]]+\]\([^)]+\)\s*$/.test(t)) list.push({ i, t })
      continue
    }
    if (list.length && /^\s{2,}\S/.test(l)) continue // a list item's continuation
    if (!t) { flushPara(); continue }
    flushList()
    if (/^\|/.test(t)) {
      // A copy table (a column per language) on a page for people.
      const cells = t.split("|").map((c) => c.trim().toLowerCase())
      if (cells.includes("en") && cells.includes("zh")) out.push({ line: i + 1, lang, text: t.slice(0, 80), detail: "an en/zh copy table: it goes to the agent .md" })
      continue
    }
    if (/^(#|<|import |export |\{\/\*)/.test(t)) { flushPara(); continue }
    para.push({ i, t })
  }
  flushList()
  flushPara()
  return out
}
for (const dir of ["content/components", "content/docs", "content/patterns", "content/design"])
  for (const f of ls(path.join(src, dir), /\.mdx$/))
    for (const v of checkPageBody(f)) report("42", f, v.line, v.lang, v.text, v.detail)

// ---- 43: typographic quotes in English UI strings (DESIGN.md §Voice) -----------------------------
// Every string literal, template and JSX text in the demos, blocks and site files that reads as
// English prose: an apostrophe inside a word (don't) or a quoted phrase ("Close"). A template literal
// of several lines with no code punctuation is read line by line. Not code: a string
// with code punctuation in it ({ } < > = ; ( ) or a backtick), a token joined by _ or / or a
// command-line flag (terminal output, a model id), a className, a URL or path, an import, or any
// string with Chinese in it.
const NOT_UI_ATTRS = new Set(["className", "class", "href", "src", "d", "viewBox", "id", "key", "name", "type", "value", "defaultValue", "language", "lang", "code", "pattern"])
const STRAIGHT = /[A-Za-z]'[A-Za-z]|(^|[\s(])"[A-Za-z][^"]*"/
function straightQuotes(file) {
  const { sf } = parse(file)
  const out = []
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    if (ts.isJsxAttribute(node) && NOT_UI_ATTRS.has(node.name.getText(sf))) return
    let text = null
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text
    else if (ts.isTemplateExpression(node)) text = [node.head.text, ...node.templateSpans.map((t) => t.literal.text)].join(" ")
    // JSX text spans lines, so its whitespace collapses to one space before the prose test.
    else if (ts.isJsxText(node)) text = node.getText(sf).replace(/\s+/g, " ")
    if (text != null) {
      const isTemplate = ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)
      // A template of several lines with no code punctuation in it is prose in paragraphs (a long
      // reply, a message): each line is tested on its own. Any other string with a line break is code.
      const parts = isTemplate && text.includes("\n") && !/[{}<>=;]/.test(text) ? text.split("\n") : [text]
      for (const part of parts) {
        // Entities (&apos; &quot;) decode first: their ";" is not code punctuation.
        const shown = decode(part)
        const prose = /[A-Za-z]{2,} [A-Za-z]/.test(shown.replace(/'/g, "")) && !/[{}<>=;()`\\]|\n|https?:|^\.?\/|\w[_/]\w|\s--?[a-z]/.test(shown) && !/[\u3400-\u9fff]/.test(shown)
        if (prose && STRAIGHT.test(shown)) out.push({ line: lineOf(sf, node), text: part.trim() })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}
// Every TypeScript file under src, its folders' folders included: pages, cards, charts (their
// `description`, which /charts.md serves), stress, site's art. Only examples sit in the baseline.
const walkTs = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((e) => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? walkTs(p) : /\.tsx?$/.test(e.name) ? [p] : []
  })
for (const f of walkTs(src)) for (const v of straightQuotes(f)) report("43", f, v.line, "en", v.text, "use ’ “ ” in prose")

// The kit's default strings: no opener (38).
const kitProvider = path.join(kit, "src/components/kit-provider.tsx")
for (const lang of ["en", "zh"]) {
  const walk = (o, k = "") => {
    if (isLeaf(o)) allUnits.push({ kind: "default", lang, text: o.s, file: o.file, line: o.line, surface: "kit", key: k })
    else if (isObj(o)) for (const [kk, v] of Object.entries(o)) walk(v, kk)
  }
  walk(parse(kitProvider).tables[lang])
}
// 43 on the kit's en dictionary: every value there is UI text, a label or a sentence, never code,
// so any straight ' or " in it is a fault (its {placeholders} hold neither).
{
  const walk43 = (o) => {
    if (isLeaf(o)) {
      if (/['"]/.test(o.s)) report("43", o.file, o.line, "en", o.s, "use ’ “ ” in prose")
    } else if (isObj(o)) for (const v of Object.values(o)) walk43(v)
  }
  walk43(parse(kitProvider).tables.en)
}

// Unit dedupe: the same string reached from its table and from the JSX that renders it.
const units = []
const unitSeen = new Set()
for (const u of allUnits) {
  const key = `${u.file}|${u.line}|${u.lang}|${u.text}`
  if (unitSeen.has(key)) {
    // Keep the title one of the two found.
    if (u.title) {
      const prev = units.find((x) => `${x.file}|${x.line}|${x.lang}|${x.text}` === key)
      if (prev && !prev.title) prev.title = u.title
    }
    continue
  }
  unitSeen.add(key)
  units.push(u)
}

for (const u of units) {
  // 38
  const o = opener(u.text)
  // A kit default string is mostly a label ("本页内容" is "On this page"): only a sentence can open badly.
  const sentence = u.kind !== "default" || /[.。!！?？]$/.test(u.text.trim()) || kindOfKey(u.key ?? "")
  if (o && sentence) report("38", u.file, u.line, u.lang, u.text, `opens with "${o}"`)
  // A docs page's description and lead define the component: that is the docs' job (R8), so only 38.
  if (u.kind === "default" || u.kind === "page" || u.kind === "lead") continue
  // 36
  if (u.title && u.kind !== "tooltip") {
    const e = echo(u.title, u.text)
    if (e) report("36", u.file, u.line, u.lang, u.text, `restates "${u.title}" (${Math.round(e.score * 100)}%)`)
  }
  // 39
  const b = overBudget(u.kind, u.text)
  if (b) report("39", u.file, u.line, u.lang, u.text, `${u.kind}: ${b}`)
}
// 40
for (const c of cardFiles)
  if (c.total >= 3 && c.described / c.total > 0.5) report("40", c.file, 1, "en", `${c.described} of ${c.total} cards`, "description on most cards")
// 41: repeated within a file (≥2), or across the files of one surface (≥3: charts, demos).
const DESC_KINDS = new Set(["card", "item", "dialog", "empty", "hint"])
const groups = new Map()
for (const u of units.filter((u) => DESC_KINDS.has(u.kind))) {
  const k = `${u.surface}|${u.lang}|${normalize(u.text)}`
  if (!groups.has(k)) groups.set(k, [])
  groups.get(k).push(u)
}
// A value ("12s", "Online") is not a description: a repeat counts from three words or six characters.
const wordy = (t) => (/[\u3400-\u9fff]/.test(t) ? [...t.replace(/[\s\p{P}]/gu, "")].length >= 6 : t.trim().split(/\s+/).length >= 3)
for (const list of groups.values()) {
  if (!wordy(list[0].text)) continue
  const files = new Set(list.map((u) => u.file))
  const sameFile = list.length >= 2 && files.size === 1
  if (!sameFile && files.size < 3) continue
  const first = list[0]
  report("41", first.file, first.line, first.lang, first.text, `${list.length} times in ${files.size} file${files.size > 1 ? "s" : ""}`)
}

// ---- baseline and output -----------------------------------------------------------------------

const baseKey = (f) => `${f.check}|${f.file}|${f.lang}|${f.text}`
const blocking = findings.filter((f) => BLOCKING.has(f.check))
if (update) {
  const entries = blocking.map((f) => ({ check: f.check, file: f.file, lang: f.lang, text: f.text })).sort((a, b) => baseKey(a).localeCompare(baseKey(b)))
  const body = {
    $comment:
      "Blocking copy violations (checks 37, 38, 42, 43) tolerated until the cleanup in docs/ui-rewrite/copy-cleanup.md. Only shrink it: node scripts/check-copy.mjs --update-baseline.",
    entries,
  }
  fs.writeFileSync(baselineFile, `${JSON.stringify(body, null, 2)}\n`)
  console.log(`wrote ${entries.length} entries to ${rel(baselineFile)}`)
  process.exit(0)
}
const baseline = fs.existsSync(baselineFile) ? JSON.parse(fs.readFileSync(baselineFile, "utf8")).entries : []
const baseSet = new Set(baseline.map(baseKey))
const fresh = blocking.filter((f) => !baseSet.has(baseKey(f)))
const found = new Set(blocking.map(baseKey))
const stale = baseline.filter((b) => !found.has(baseKey(b)))

if (asJson) {
  console.log(JSON.stringify({ units: units.length, findings, fresh, stale }, null, 2))
  process.exit(fresh.length ? 1 : 0)
}

const short = (s) => (s.length > 90 ? `${s.slice(0, 87)}…` : s)
const counts = {}
for (const f of findings) counts[f.check] = (counts[f.check] ?? 0) + 1
console.log(`copy: ${units.length} lines of secondary text checked`)
for (const id of ["36", "39", "40", "41"]) {
  const list = findings.filter((f) => f.check === id)
  if (!list.length) continue
  const by = (l) => list.filter((f) => f.lang === l).length
  console.log(`  warning ${id} ${NAMES[id]}: ${list.length} (en ${by("en")}, zh ${by("zh")})`)
  for (const f of verbose ? list : []) console.log(`    ${f.file}:${f.line} [${f.lang}] ${JSON.stringify(short(f.text))}: ${f.detail}`)
}
for (const id of ["37", "38", "42", "43"]) console.log(`  blocking ${id} ${NAMES[id]}: ${counts[id] ?? 0} (${blocking.filter((f) => f.check === id && baseSet.has(baseKey(f))).length} in the baseline)`)
if (!verbose) console.log("  (--verbose lists every finding)")
for (const s of stale) console.log(`  stale baseline entry, fixed already (drop it with --update-baseline): ${s.check} ${s.file} [${s.lang}] ${JSON.stringify(s.text)}`)
for (const f of fresh) console.error(`${f.file}:${f.line} [${f.lang}] ${f.check} ${NAMES[f.check]}: ${JSON.stringify(short(f.text))} (${f.detail})`)
if (fresh.length) {
  console.error(`\n${fresh.length} new blocking. See packages/kit/DESIGN.md §Voice; a deliberate exception takes copy-ignore-next-line <id>.`)
  process.exit(1)
}

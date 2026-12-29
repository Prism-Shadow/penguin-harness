/**
 * The site's machine-readable docs, read straight from the MDX: the Markdown variant of every page
 * (`/docs/components/button.md`, as ui.shadcn.com serves one), `/llms.txt` and `/llms-full.txt`
 * (llmstxt.org), and the pieces scripts/gen-skill.mjs assembles into the kit's agent skill.
 *
 * A new MDX page under src/content shows up in all of them with no registration: pages are found
 * by globbing, and grouped by src/site/component-groups.ts (a page in no group is listed under
 * "Other", as the component index does).
 *
 * Conversion is line based and only touches what is outside code fences:
 *   <ComponentPreview name="x" />   the source of src/examples/x.tsx in a ```tsx fence
 *   <Callout>…</Callout>             a blockquote
 *   <Steps> / <Step>…</Step>         numbered bold step lines
 *   <KitStringsTable />              the kit's string table, read from kit-provider.tsx
 *   <Image src alt />                a Markdown image
 *   <Use> / <DontUse>                "**Use when**" / "**Don't use when**" over their list
 *   <Do example> / <Dont example>    "**Do**" / "**Don't**", the caption, then the example's source (none for `art`)
 *   <PatternCode example="x" />     the source of src/examples/x.tsx in a ```tsx fence
 *   other JSX tags                   dropped, their text kept
 *   `## Heading \{#id\}`             the explicit-anchor suffix removed
 *   [text](/docs/x#h)                [text](<origin>/docs/x.md#h), so an agent fetches Markdown
 */
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

import { rawSections, splitSections, stripSourceMarkers } from "./design-sections.mjs"
import { smartQuotes, smartQuotesMarkdown } from "./smart-quotes.mjs"
import { fillIn } from "../../src/site/repository.ts"

const here = path.dirname(fileURLToPath(import.meta.url))
export const siteDir = path.resolve(here, "../..")
export const kitDir = path.resolve(siteDir, "../kit")
const ts = createRequire(import.meta.url)("typescript")

export const SITE_NAME = "Penguin Kit"
export const SITE_SUMMARY =
  "Penguin Kit is the PenguinHarness React component kit: Base UI components with the shadcn/ui API (names, parts, props and variants), styled in the PenguinHarness design language. It is a package (`@prismshadow/penguin-kit`), not a copy-paste registry: import every part from it."

/** A tiny YAML subset: `key: value` lines, quoted or bare, and one level of nested maps. */
export function parseFrontmatter(src) {
  const m = src.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!m) return { data: {}, body: src }
  const data = {}
  let parent = null
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^(\s*)([\w-]+):\s*(.*)$/)
    if (!kv) continue
    const [, indent, key, raw] = kv
    let value = raw.trim()
    if (/^".*"$/.test(value)) value = JSON.parse(value)
    else if (/^'.*'$/.test(value)) value = value.slice(1, -1).replace(/''/g, "'")
    else if (value === "true" || value === "false") value = value === "true"
    else if (/^-?\d+(\.\d+)?$/.test(value)) value = Number(value)
    if (indent && parent) parent[key] = value
    else if (value === "") parent = data[key] = {}
    else {
      data[key] = value
      parent = null
    }
  }
  return { data, body: src.slice(m[0].length) }
}

/** Imports a small data-only TS module (component-groups.ts) by transpiling it. */
async function importTs(file) {
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`)
}

/** The kit's built-in string dictionaries, read from the object literals in kit-provider.tsx. */
export function readKitStrings() {
  const file = path.join(kitDir, "src/components/kit-provider.tsx")
  const sf = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const dicts = {}
  const visit = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && ["en", "zh"].includes(n.name.text) && n.initializer && ts.isObjectLiteralExpression(n.initializer)) {
      const d = {}
      for (const p of n.initializer.properties) {
        if (!ts.isPropertyAssignment(p)) continue
        const key = p.name.getText(sf).replace(/^["']|["']$/g, "")
        const v = p.initializer
        d[key] = ts.isStringLiteralLike(v) ? v.text : v.getText(sf)
      }
      dicts[n.name.text] = d
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return dicts
}

/** The pages whose parts stand in more than one file. */
const FILES_OF = { avatar: ["avatar", "agent-avatar"], sidebar: ["sidebar", "sidebar-menu-button"] }

/** The names a page's component files export, in source order (values and types). */
export const kitExportsOf = (slug) => (FILES_OF[slug] ?? [slug]).flatMap(exportsOfFile)

function exportsOfFile(name) {
  const file = path.join(kitDir, "src/components", `${name}.tsx`)
  if (!fs.existsSync(file)) return []
  const sf = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const names = []
  for (const st of sf.statements) {
    const exported = st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause) && !st.moduleSpecifier) {
      for (const el of st.exportClause.elements) names.push({ name: el.name.text, type: st.isTypeOnly || el.isTypeOnly })
    } else if (exported && (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) {
      names.push({ name: st.name.text, type: false })
    } else if (exported && ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) names.push({ name: d.name.text, type: false })
    } else if (exported && (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st))) {
      names.push({ name: st.name.text, type: true })
    }
  }
  return names
}

const byOrder = (a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.title.localeCompare(b.title)

/**
 * A pattern page's agent notes: src/content/patterns/agent/<slug>.md (and .zh.md). The page for
 * people shows the pattern, at most five rules and its do and don't; the complete rule list, the
 * states keyed to AG-UI events, the copy table and the references live here, and are appended to
 * the page's Markdown variant and to the skill's references/patterns/<slug>.md.
 */
function agentNotes(dir, slug) {
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), "utf8") : null)
  return { agentSrc: read(`${slug}.md`), agentZhSrc: read(`${slug}.zh.md`) }
}

/** The agent notes as Markdown, under one `##` heading, their own headings a level down. */
export function agentNotesMarkdown(page, { origin = "", kitStrings, link, lang = "en" } = {}) {
  const src = lang === "zh" && page.agentZhSrc ? page.agentZhSrc : page.agentSrc
  if (!src) return ""
  const heading = lang === "zh" ? "## 完整规则" : "## Full rules"
  const lead =
    lang === "zh"
      ? "页面只展示要点；下面是完整的规则、状态、文案和参考，供 Agent 和评审使用。"
      : "The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers."
  const smart = !(lang === "zh" && page.agentZhSrc)
  const md = mdxToMarkdown(src, { origin, kitStrings, link, lang, smart }).replace(/^(#{2,5}) /gm, "#$1 ")
  return `${heading}\n\n${lead}\n\n${md}`
}

/** Every page of the site, read from disk: docs (with their Chinese versions) and components. */
export async function loadSite() {
  const content = path.join(siteDir, "src/content")
  const read = (dir) =>
    fs
      .readdirSync(path.join(content, dir))
      .filter((f) => f.endsWith(".mdx") && !f.endsWith(".zh.mdx"))
      .map((f) => {
        const slug = f.replace(/\.mdx$/, "")
        const file = path.join(content, dir, f)
        const zhFile = path.join(content, dir, `${slug}.zh.mdx`)
        const src = fs.readFileSync(file, "utf8")
        const { data } = parseFrontmatter(src)
        return {
          kind: dir === "docs" ? "doc" : dir === "patterns" ? "pattern" : "component",
          slug,
          file,
          src,
          zhSrc: fs.existsSync(zhFile) ? fs.readFileSync(zhFile, "utf8") : null,
          // A pattern's full rules, kept off the page for people (DESIGN.md §Voice R13).
          ...(dir === "patterns" ? agentNotes(path.join(content, dir, "agent"), slug) : {}),
          title: smartQuotes(data.title ?? slug),
          titleZh: data.titleZh,
          description: smartQuotes(data.description ?? ""),
          order: data.order,
          group: data.group,
          links: data.links,
          route:
            dir === "docs" ? (slug === "index" ? "/docs" : `/docs/${slug}`) : dir === "patterns" ? `/patterns/${slug}` : `/docs/components/${slug}`,
        }
      })
      .sort(byOrder)
  const docs = read("docs")
  const components = read("components")
  const patterns = fs.existsSync(path.join(content, "patterns")) ? read("patterns") : []
  const { patternGroups } = await importTs(path.join(siteDir, "src/site/pattern-groups.ts"))
  const patternSections = patternGroups
    .map((g) => ({ id: g.id, title: g.title.en, titleZh: g.title.zh, description: g.description.en, pages: patterns.filter((p) => p.group === g.id) }))
    .filter((g) => g.pages.length)
  const { componentGroups } = await importTs(path.join(siteDir, "src/site/component-groups.ts"))
  const groups = componentGroups.map((g) => ({
    id: g.id,
    title: g.title.en,
    pages: g.slugs.map((s) => components.find((c) => c.slug === s)).filter(Boolean),
  }))
  const grouped = new Set(groups.flatMap((g) => g.pages.map((p) => p.slug)))
  const other = components.filter((c) => !grouped.has(c.slug))
  if (other.length) groups.push({ id: "other", title: "Other", pages: other })
  return { docs, components, groups, patterns, patternSections, patternGroupIds: patternGroups.map((g) => g.id), design: await loadDesign() }
}

/** The Design pages (src/site/design-pages.ts), in sidebar order, with what their Markdown is made of. */
export async function loadDesign() {
  const { designPages, designGroups } = await importTs(path.join(siteDir, "src/site/design-pages.ts"))
  const dir = path.join(siteDir, "src/content/design")
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), "utf8") : null)
  const pages = designGroups.flatMap((g) =>
    g.slugs
      .map((slug) => designPages.find((p) => p.slug === slug))
      .filter(Boolean)
      .map((p) => ({
        ...p,
        group: g.title?.en ?? "",
        kind: "design",
        route: p.slug === "index" ? "/design" : `/design/${p.slug}`,
        src: p.custom ? null : read(`${p.slug}.mdx`),
        zhSrc: p.custom ? null : read(`${p.slug}.zh.mdx`),
      }))
  )
  return { pages, groups: designGroups }
}

export const designMdPath = path.join(kitDir, "DESIGN.md")
export const designZhPath = path.join(kitDir, "DESIGN.zh.md")

/** The overview's page list (`<DesignIndex />`) as Markdown links. */
function designIndexMarkdown(design, lang, origin) {
  return design.groups
    .map((g) => {
      const rows = g.slugs
        .filter((s) => s !== "index")
        .map((s) => design.pages.find((p) => p.slug === s))
        .filter(Boolean)
        .map((p) => `- [${p.title[lang]}](${origin}${mdRoute(p.route)}): ${p.description[lang]}`)
      if (!rows.length) return ""
      return g.title ? `### ${g.title[lang]}\n\n${rows.join("\n")}` : rows.join("\n")
    })
    .filter(Boolean)
    .join("\n\n")
}

/**
 * A Design page as Markdown. A page generated from DESIGN.md is its sections verbatim (English), or
 * their DESIGN.zh.md translation (`lang: "zh"`); a hand-written page is its MDX; tokens is a table.
 * Returns null when the page has no Markdown in that language.
 */
export async function designMarkdown(page, design, { origin = "", lang = "en", kitStrings } = {}) {
  const title = page.title[lang]
  const head = `# ${title}\n\n${page.description[lang]}\n\n`
  if (page.sections) {
    if (lang === "en") {
      const raw = rawSections(fs.readFileSync(designMdPath, "utf8"), page.sections)
      const from = page.sections.map((s) => (s === "(intro)" ? "its introduction" : `§${s}`)).join(", ")
      return `${head}Verbatim from \`packages/kit/DESIGN.md\` (${from}), the file agents read.\n\n${raw}\n${await designExtra(page, { origin })}`
    }
    if (!fs.existsSync(designZhPath)) return null
    const zh = splitSections(fs.readFileSync(designZhPath, "utf8"))
    const parts = page.sections.map((h) => zh.find((s) => (s.raw.match(/<!--\s*en:\s*"([^"]*)"/) ?? [])[1] === h))
    if (parts.some((p) => !p)) return null
    const body = stripSourceMarkers(parts.map((p) => p.raw).join("\n\n")).trim()
    return `${head}译自 \`packages/kit/DESIGN.md\`，给人阅读。Agent 读英文原文：[${page.route}.md](${origin}${mdRoute(page.route)})。\n\n${body}\n`
  }
  if (page.custom && page.slug === "tokens") return lang === "en" ? `${head}${await tokensMarkdownBody()}` : null
  const src = lang === "zh" ? page.zhSrc : page.src
  if (!src) return null
  const withIndex = src
    .replace(/<DesignIndex\s*\/>/g, () => designIndexMarkdown(design, lang, origin))
    // The page shows the terms alone; agents also get the Chinese typography rules with their checks.
    .replace(/<Glossary\s*\/>/g, () => `${glossaryMarkdown(lang)}\n\n## ${lang === "zh" ? "中文排版" : "Chinese typography"}\n\n${glossaryTypographyMarkdown()}`)
  return pageMarkdown({ src: withIndex, zhSrc: withIndex }, { origin, lang, kitStrings }).replace(/^# .*\n\n(.*\n\n)?/, head)
}

const md = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ")

/** The Terminology page's terms (`<Glossary />`) as a table, from content/glossary.json. */
function glossaryMarkdown(lang) {
  const g = JSON.parse(fs.readFileSync(path.join(siteDir, "content/glossary.json"), "utf8"))
  const head =
    lang === "zh"
      ? "| English | 中文 | 含义 | 不用 | 状态 |\n| --- | --- | --- | --- | --- |"
      : "| English | Chinese | Meaning | Not | Status |\n| --- | --- | --- | --- | --- |"
  const rows = g.terms.map((t) => {
    const not = (t.forbidden ?? []).map((f) => f.label + (f.anywhere ? (lang === "zh" ? "（任何位置）" : " (anywhere)") : "")).join("; ")
    const status = t.status + (t.pendingId ? ` ${t.pendingId}` : "")
    const meaning = [t.context, t.notes].filter(Boolean).join(". ")
    return `| ${md(t.en)} | ${md(t.zh)} | ${md(meaning)} | ${md(not)} | ${status} |`
  })
  return `${head}\n${rows.join("\n")}`
}

/** The glossary's Chinese typography rules, each with its check (in the Terminology page's `.md`). */
function glossaryTypographyMarkdown() {
  const g = JSON.parse(fs.readFileSync(path.join(siteDir, "content/glossary.json"), "utf8"))
  return g.typography.map((r) => `- ${r.rule} (${r.check})`).join("\n")
}

/** What a generated page's Markdown adds after its DESIGN.md text: the Color page's palette. */
async function designExtra(page) {
  if (page.slug !== "color") return ""
  const palette = (await colorsMarkdown()).replace(/^# Colors\n\n/, "").replace(/^## /gm, "### ")
  return `\n## Palette\n\n${palette}`
}

/** `/design/tokens.md`: the color tokens, then radius, shadow and timing tokens from tokens.css. */
async function tokensMarkdownBody() {
  const colors = (await colorsMarkdown()).replace(/^# Colors\n\n/, "").replace(/^## /gm, "### ")
  const css = fs.readFileSync(path.join(kitDir, "src/styles/tokens.css"), "utf8")
  const rows = []
  for (const m of css.matchAll(/^\s*--((?:radius|shadow|duration|ease)[\w-]*):\s*([^;]+);/gm)) {
    if (m[1].startsWith("ease-spring-")) continue
    // No component uses these; they are on their way out of tokens.css.
    if (m[1] === "duration-toast" || m[1] === "duration-drawer-enter") continue
    rows.push(`| \`--${m[1]}\` | \`${m[2].trim().replace(/\|/g, "\\|")}\` |`)
  }
  return [
    "## Color",
    "",
    colors.trim(),
    "",
    "## Radius, shadow and timing",
    "",
    "The spring easings (`--ease-spring-<family>-<speed>`, a CSS `linear()` each) are left out: they are generated into `tokens.css` with their `--duration-spring-*` settle times.",
    "",
    "| Token | Value |",
    "|---|---|",
    ...rows,
    "",
  ].join("\n")
}

/** The URL of a page's Markdown variant: `/docs.md` for the docs index, else `<route>.md`. */
export const mdRoute = (route) => `${route}.md`

/** Rewrites a site link (`/docs/x#h`) to its Markdown variant on `origin`; other links are kept. */
function rewriteLink(href, origin, link) {
  const mapped = link?.(href)
  if (mapped) return mapped
  const m = href.match(/^(\/(?:docs|patterns)(?:\/[\w/-]*)?)(#[\w-]*)?$/)
  if (!m) return href.startsWith("/") ? `${origin}${href}` : href
  return `${origin}${mdRoute(m[1].replace(/\/$/, ""))}${m[2] ?? ""}`
}

/** Splits MDX into fenced-code and prose chunks, as CommonMark finds fences (see check-snippets.mjs). */
export function splitFences(body) {
  const lines = body.split("\n")
  const chunks = []
  let prose = []
  for (let i = 0; i < lines.length; i++) {
    const open = lines[i].match(/^(\s*)(`{3,}|~{3,})\s*([^\s`]*)(.*)$/)
    if (!open) {
      prose.push(lines[i])
      continue
    }
    const [, indent, run, lang, meta] = open
    const close = new RegExp(`^\\s*${run[0] === "`" ? "`" : "~"}{${run.length},}\\s*$`)
    let j = i + 1
    while (j < lines.length && !close.test(lines[j])) j++
    const code = lines
      .slice(i + 1, j)
      .map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l.trimStart()))
      .join("\n")
    if (prose.length) chunks.push({ type: "prose", text: prose.join("\n") })
    prose = []
    chunks.push({ type: "code", lang, meta: meta.trim(), code })
    i = j
  }
  if (prose.length) chunks.push({ type: "prose", text: prose.join("\n") })
  return chunks
}

const attr = (tag, name) => tag.match(new RegExp(`\\b${name}=(?:"([^"]*)"|\\{"([^"]*)"\\})`))?.slice(1).find((v) => v !== undefined)

function fence(lang, code, meta = "") {
  const body = code.replace(/\s+$/, "")
  const run = body.includes("```") ? "````" : "```"
  return `${run}${lang}${meta ? ` ${meta}` : ""}\n${body}\n${run}`
}

/** Keeps only the fence meta an agent or the snippet check needs: `fragment` and `title`. */
function keptMeta(meta) {
  const kept = []
  if (/\bfragment\b/.test(meta)) kept.push("fragment")
  const title = meta.match(/title="[^"]*"/)
  if (title) kept.push(title[0])
  return kept.join(" ")
}

export function exampleSource(name) {
  const f = path.join(siteDir, "src/examples", `${name}.tsx`)
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null
}

/**
 * MDX body → Markdown. `examples: "inline"` puts each preview's source in a fence (the page .md
 * variants); `"omit"` drops previews (the skill, which links the page instead). `smart` (on unless
 * the source is a Chinese page) gives English prose the typographic quotes the rendered page has
 * (smart-quotes.mjs); fences, code spans, link targets and tags keep their straight marks.
 */
const TEMPLATE_LABELS = {
  en: { use: "Use when", dontUse: "Don't use when", do: "Do", dont: "Don't" },
  zh: { use: "适用于", dontUse: "不适用于", do: "推荐", dont: "避免" },
}

export function mdxToMarkdown(body, { origin = "", examples = "inline", kitStrings, link, lang = "en", smart = true } = {}) {
  const labels = TEMPLATE_LABELS[lang] ?? TEMPLATE_LABELS.en
  const out = []
  let step = 0
  for (const chunk of splitFences(body)) {
    if (chunk.type === "code") {
      // {{origin}} in a fence (a prompt to paste into an agent) is the site's absolute URL; {{clone}}
      // gets the repository (src/site/repository.ts).
      out.push(fence(chunk.lang, fillIn(chunk.code, origin), keptMeta(chunk.meta)))
      continue
    }
    let text = chunk.text
    // An example's source is held out of the text until the end: the passes below (dropping JSX
    // tags, smart quotes) are for prose, and would strip the example's own elements and curl its
    // strings. A held fence stands in as a marker with no quote, tag or bracket in it.
    const held = []
    const hold = (f) => `\u0000${held.push(f) - 1}\u0000`
    // ComponentPreview, possibly spread over several lines.
    text = text.replace(/<ComponentPreview\b([\s\S]*?)\/>/g, (_, attrs) => {
      const name = attr(attrs, "name")
      if (examples === "omit" || !name) return ""
      const src = exampleSource(name)
      return src ? hold(fence("tsx", src, `title="${name}.tsx"`)) : ""
    })
    // A pattern page's collapsed code: the demo's source, or nothing, and then no heading for it.
    text = text.replace(/(^## .*\n+)?<PatternCode\b([\s\S]*?)\/>/gm, (_, heading = "", attrs) => {
      const name = attr(attrs, "example")
      if (examples === "omit" || !name) return ""
      const src = exampleSource(name)
      return src ? heading + hold(fence("tsx", src, `title="${name}.tsx"`)) : heading
    })
    text = text.replace(/<KitStringsTable\s*\/>/g, () => {
      if (!kitStrings) return ""
      const rows = Object.keys(kitStrings.en).map(
        (k) => `| \`${k}\` | ${String(kitStrings.en[k]).replace(/\|/g, "\\|")} | ${String(kitStrings.zh?.[k] ?? "").replace(/\|/g, "\\|")} |`
      )
      return ["| Key | en | zh |", "|---|---|---|", ...rows].join("\n")
    })
    text = text.replace(/<Image\b([\s\S]*?)\/>/g, (_, a) => `![${attr(a, "alt") ?? ""}](${rewriteLink(attr(a, "src") ?? "", origin, link)})`)
    text = text.replace(/<Callout\b([^>]*)>([\s\S]*?)<\/Callout>/g, (_, a, inner) => {
      const title = attr(a, "title")
      const lines = [...(title ? [`**${title}**`, ""] : []), ...inner.trim().split("\n")]
      return lines.map((l) => (l.trim() ? `> ${l}` : ">")).join("\n")
    })
    // Pattern template parts (src/site/pattern-template.tsx).
    text = text.replace(/<Use>/g, `**${labels.use}**\n`).replace(/<DontUse>/g, `**${labels.dontUse}**\n`)
    text = text.replace(/<(Do|Dont)\b([^>]*)>([\s\S]*?)<\/\1>/g, (_, kind, a, inner) => {
      const name = attr(a, "example")
      const src = name && examples !== "omit" ? exampleSource(name) : null
      const head = `**${kind === "Do" ? labels.do : labels.dont}**\n\n${inner.trim()}`
      return src ? `${head}\n\n${hold(fence("tsx", src, `title="${name}.tsx"`))}` : head
    })
    text = text.replace(/<Steps\b[^>]*>|<\/Steps>/g, "")
    text = text.replace(/<Step>([\s\S]*?)<\/Step>/g, (_, s) => `**${++step}. ${s.trim()}**`)
    // Any other JSX element outside code: keep its text, drop the tags. A tag in a code span is what
    // the sentence is about, so it stays.
    text = text.replace(/(`+)(?!`)(?:(?!\n\n)[\s\S])*?[^`]\1(?!`)|<\/?[A-Z][\w.]*\b[^>]*?\/?>/g, (found, code) => (code ? found : ""))
    // A line-break hint in a table cell (<wbr />, where 、 meets a /path) is for the browser only.
    text = text.replace(/<wbr\s*\/?>/g, "")
    // [ \t], not \s: under /m a trailing \s* would also eat the blank line after the heading.
    text = text.replace(/^(#{1,6} .*?)[ \t]*\\\{#[\w-]+\\\}[ \t]*$/gm, "$1")
    text = text.replace(/\]\((\/[^)\s]*)\)/g, (_, href) => `](${rewriteLink(href, origin, link)})`)
    text = smart ? smartQuotesMarkdown(text) : text
    out.push(text.replace(/\u0000(\d+)\u0000/g, (_, i) => held[Number(i)]))
  }
  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/** One page as a Markdown document: title, description, the page URL and the body. */
export function pageMarkdown(page, { origin = "", lang = "en", kitStrings, link } = {}) {
  const src = lang === "zh" && page.zhSrc ? page.zhSrc : page.src
  const { data, body: raw } = parseFrontmatter(src)
  // MDX comments (the zh pages' sync marker among them) are notes for the source, not the reader.
  const body = raw.replace(/^\{\/\*[\s\S]*?\*\/\}\n*/gm, "")
  const title = lang === "zh" && data.titleZh ? data.titleZh : data.title
  const english = !(lang === "zh" && page.zhSrc)
  const description = lang === "zh" && data.descriptionZh ? data.descriptionZh : english ? smartQuotes(data.description ?? "") : data.description
  const head = [`# ${english ? smartQuotes(title ?? "") : title}`, "", description ? `${description}\n` : ""]
  const links = data.links ? Object.entries(data.links).map(([k, v]) => `- ${k === "doc" ? "Base UI docs" : k === "api" ? "Base UI API reference" : k}: ${v}`) : []
  if (links.length) head.push(links.join("\n"), "")
  const notes = page.kind === "pattern" ? agentNotesMarkdown(page, { origin, kitStrings, link, lang }) : ""
  return `${head.join("\n").trimEnd()}\n\n${mdxToMarkdown(body, { origin, kitStrings, link, lang, smart: english })}${notes ? `\n\n${notes}` : ""}\n`
}

/** The `##` sections of an MDX body: [{ heading, text }], text without the heading line. */
export function sections(body) {
  const out = []
  let cur = { heading: "", lines: [] }
  let inFence = null
  for (const line of body.split("\n")) {
    const f = line.match(/^\s*(`{3,}|~{3,})/)
    if (f) inFence = inFence ? (line.trim().startsWith(inFence) ? null : inFence) : f[1]
    const h = !inFence && !f && line.match(/^## (.*)$/)
    if (h) {
      out.push(cur)
      cur = { heading: h[1].replace(/\s*\\\{#[\w-]+\\\}\s*$/, ""), lines: [] }
    } else cur.lines.push(line)
  }
  out.push(cur)
  return out.map((s) => ({ heading: s.heading, text: s.lines.join("\n") }))
}

/** The chart types of /charts, in its tab order (src/pages/charts.tsx). */
const CHART_TYPES = [
  ["area", "Area charts"],
  ["bar", "Bar charts"],
  ["line", "Line charts"],
  ["pie", "Pie charts"],
  ["radar", "Radar charts"],
  ["radial", "Radial charts"],
  ["scatter", "Scatter charts"],
  ["sparkline", "Sparklines"],
  ["tooltip", "Tooltips"],
]

const tsxFiles = (dir) =>
  fs
    .readdirSync(path.join(siteDir, dir))
    .filter((f) => f.endsWith(".tsx"))
    .sort()
    .map((f) => ({ name: f.replace(/\.tsx$/, ""), file: `${dir}/${f}`, src: fs.readFileSync(path.join(siteDir, dir, f), "utf8") }))

/** The site's own pages that are not MDX, with their Markdown variants. */
export const SITE_PAGES = [
  { route: "/charts", title: "Charts", description: "Every chart recipe (area, bar, line, pie, donut, radar, radial, scatter, sparkline, tooltips), each with its full source." },
  { route: "/blocks", title: "Blocks", description: "Whole screens built from the kit (chat, dashboard, settings, files, login…), each with its full source." },
]

/** `/charts.md`: every chart recipe under src/charts, by type, with its source. */
export function chartsMarkdown({ origin = "" } = {}) {
  const charts = tsxFiles("src/charts").map((c) => ({
    ...c,
    title: c.src.match(/export const title = "([^"]*)"/)?.[1] ?? c.name,
    description: c.src.match(/export const description = "([^"]*)"/)?.[1] ?? "",
  }))
  const out = [
    "# Charts",
    "",
    `Chart recipes built from the kit's Chart parts and Recharts (see [Chart](${origin}/docs/components/chart.md)). Each one is a self-contained component: copy the source into your app. Every series takes \`isAnimationActive={false}\`: charts render settled.`,
    "",
  ]
  for (const [type, label] of CHART_TYPES) {
    const ofType = charts.filter((c) => c.name.startsWith(`${type}-`))
    if (!ofType.length) continue
    out.push(`## ${label}`, "")
    for (const c of ofType)
      out.push(`### ${c.title} (${c.name})`, "", c.description ? `${c.description}.\n` : "", fence("tsx", c.src, `title="${c.name}.tsx"`), "")
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n"
}

/** Every block under src/blocks: its name, source, category and what it is. */
export const loadBlocks = () =>
  tsxFiles("src/blocks").map((b) => ({
    ...b,
    description: b.src.match(/description:\s*\{\s*en:\s*"([^"]*)"/)?.[1] ?? "",
    category: b.src.match(/category:\s*"([^"]*)"/)?.[1] ?? "",
  }))

/** `/blocks.md`: every block, with what it is and its source. */
export function blocksMarkdown() {
  const blocks = loadBlocks()
  const out = [
    "# Blocks",
    "",
    "Whole screens built from the kit, to copy into an app and adapt. Each is one file that default-exports the screen.",
    "",
  ]
  for (const b of blocks)
    out.push(`## ${b.name}`, "", `${b.description}${b.description ? "." : ""} Category: ${b.category}.`, "", fence("tsx", b.src, `title="${b.name}.tsx"`), "")
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n"
}

/** A token's value in one block of tokens.css (`:root` for light, `.dark` for dark). */
function tokenValues(selector) {
  const css = fs.readFileSync(path.join(kitDir, "src/styles/tokens.css"), "utf8")
  const values = {}
  for (const m of css.matchAll(new RegExp(`^${selector.replace(".", "\\.")} \\{([\\s\\S]*?)^\\}`, "gm")))
    for (const d of m[1].matchAll(/^\s*--([\w-]+):\s*([^;]+);/gm)) values[d[1]] = d[2].trim()
  return values
}

/** `/colors.md`: the color tokens by family, with their light and dark values from tokens.css. */
export async function colorsMarkdown() {
  const { families } = await importTs(path.join(siteDir, "src/site/color-families.ts"))
  const light = tokenValues(":root")
  const dark = tokenValues(".dark")
  const out = [
    "# Colors",
    "",
    "Every color token of the kit. Components use these names (`bg-muted`, `text-muted-foreground`, `var(--border)`), never a palette class like `bg-blue-500`. Values are from `tokens.css`.",
    "",
  ]
  for (const f of families) {
    out.push(`## ${f.title.en}`, "", f.note ? `${f.note.en}\n` : "", "| Token | Class | Light | Dark |", "|---|---|---|---|")
    for (const t of f.tokens) out.push(`| \`--${t}\` | \`bg-${t}\` | \`${light[t] ?? ""}\` | \`${dark[t] ?? light[t] ?? ""}\` |`)
    out.push("")
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n"
}

/** `/llms.txt`: the page index, grouped like the sidebar, with each page's outline. */
export function llmsTxt(site, { origin = "" } = {}) {
  const entry = (p) => {
    const outline = sections(parseFrontmatter(p.src).body)
      .map((s) => s.heading)
      .filter(Boolean)
    return `- [${p.title}](${origin}${mdRoute(p.route)}): ${p.description}${outline.length ? ` Outline: ${outline.join(", ")}.` : ""}`
  }
  return [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_SUMMARY}`,
    "",
    `Each link is the Markdown variant of a docs page, with every example's source inline. The whole site in one file: [llms-full.txt](${origin}/llms-full.txt). The agent skill: [skills.md](${origin}/skills.md).`,
    "",
    "## Get Started",
    "",
    ...site.docs.map(entry),
    "",
    "## Components",
    "",
    ...site.groups.flatMap((g) => [`### ${g.title}`, "", ...g.pages.map(entry), ""]),
    "## Design",
    "",
    "The design language agents follow (the skill ships it as references/design.md), one page per area of `packages/kit/DESIGN.md`.",
    "",
    ...site.design.pages.map((p) => `- [${p.title.en}](${origin}${mdRoute(p.route)}): ${p.description.en}`),
    "",
    ...(site.patternSections.length
      ? [
          "## Patterns",
          "",
          `When to use which component, and how a flow behaves, as decision rules with live examples. Index: [patterns.md](${origin}/patterns.md).`,
          "",
          ...site.patternSections.flatMap((g) => [`### ${g.title}`, "", ...g.pages.map(entry), ""]),
        ]
      : []),
    "## Pages",
    "",
    ...SITE_PAGES.map((p) => `- [${p.title}](${origin}${mdRoute(p.route)}): ${p.description}`),
  ]
    .join("\n")
    .trimEnd()
    .concat("\n")
}

/** `/llms-full.txt`: every page's Markdown, in llms.txt order, then the site pages (charts, blocks) and Design. */
export function llmsFullTxt(site, { origin = "", kitStrings, extra = [] } = {}) {
  const pages = [...site.docs, ...site.groups.flatMap((g) => g.pages), ...site.patternSections.flatMap((g) => g.pages)]
  return [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_SUMMARY}`,
    "",
    ...pages.map((p) => `---\n\nSource: ${origin}${p.route}\n\n${pageMarkdown(p, { origin, kitStrings }).replace(/^# /, "# ")}`),
    ...extra.map(([route, md]) => `---\n\nSource: ${origin}${route}\n\n${md}`),
  ].join("\n")
}

/** Every generated file of the site, keyed by its URL path (no leading slash). */
export async function agentFiles({ origin = "" } = {}) {
  const site = await loadSite()
  const kitStrings = readKitStrings()
  const files = new Map()
  const extra = [
    ["/charts", chartsMarkdown({ origin })],
    ["/blocks", blocksMarkdown()],
  ]
  for (const p of site.design.pages) {
    const en = await designMarkdown(p, site.design, { origin, kitStrings })
    if (en) {
      files.set(mdRoute(p.route).slice(1), en)
      extra.push([p.route, en])
    }
    const zh = await designMarkdown(p, site.design, { origin, lang: "zh", kitStrings })
    if (zh) files.set(`${p.route.slice(1)}.zh.md`, zh)
  }
  files.set("llms.txt", llmsTxt(site, { origin }))
  files.set("llms-full.txt", llmsFullTxt(site, { origin, kitStrings, extra }))
  for (const [route, md] of extra) files.set(`${route.slice(1)}.md`, md)
  // /colors moved to /design/color (its palette); the old Markdown URL keeps answering.
  files.set("colors.md", await colorsMarkdown())
  for (const p of [...site.docs, ...site.components, ...site.patterns]) {
    files.set(mdRoute(p.route).slice(1), pageMarkdown(p, { origin, kitStrings }))
    if (p.zhSrc) files.set(`${p.route.slice(1)}.zh.md`, pageMarkdown(p, { origin, lang: "zh", kitStrings }))
  }
  files.set("docs/components.md", componentsIndexMarkdown(site, { origin }))
  files.set("patterns.md", patternsIndexMarkdown(site, { origin }))
  // The kit's agent skill, served as ui.lobehub.com serves its own: /skills.md and its references.
  // The skill folder is served as is under /skills/ (SKILL.md links `references/x.md`, which
  // resolves there). /skills.md is the same file one level up, so its relative links are rewritten
  // to `skills/references/x.md`: followed from /skills.md they reach /skills/references/x.md.
  const skillDir = path.join(kitDir, "skills/penguin-kit")
  if (fs.existsSync(path.join(skillDir, "SKILL.md"))) {
    const skill = fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8")
    files.set("skills/SKILL.md", skill)
    files.set("skills.md", skill.replace(/\]\((?!#|[a-z][a-z0-9+.-]*:|\/)([^)\s]+)\)/gi, "](skills/$1)"))
    const refs = path.join(skillDir, "references")
    if (fs.existsSync(refs))
      for (const f of fs.readdirSync(refs, { recursive: true }).filter((f) => f.endsWith(".md")))
        files.set(`skills/references/${f.split(path.sep).join("/")}`, fs.readFileSync(path.join(refs, f), "utf8"))
  }
  return files
}

export function componentsIndexMarkdown(site, { origin = "" } = {}) {
  return [
    "# Components",
    "",
    "Every component, grouped as in the sidebar. Each link is the page's Markdown variant.",
    "",
    ...site.groups.flatMap((g) => [`## ${g.title}`, "", ...g.pages.map((p) => `- [${p.title}](${origin}${mdRoute(p.route)}): ${p.description}`), ""]),
  ]
    .join("\n")
    .trimEnd()
    .concat("\n")
}

/** `/patterns.md`: the pattern pages by group, each link the page's Markdown variant. */
export function patternsIndexMarkdown(site, { origin = "" } = {}) {
  return [
    "# Patterns",
    "",
    "When to use which component, and how a flow behaves. Each page's Markdown variant ends with its full rules.",
    "",
    patternsAbout({ origin }).replace(/^### /gm, "## "),
    "",
    "## Pages",
    "",
    ...site.patternSections.flatMap((g) => [`### ${g.title}`, "", g.description, "", ...g.pages.map((p) => `- [${p.title}](${origin}${mdRoute(p.route)}): ${p.description}`), ""]),
  ]
    .join("\n")
    .trimEnd()
    .concat("\n")
}

/** How to read, apply and write a pattern page (src/content/patterns/agent/_about.md), for agents. */
export function patternsAbout({ origin = "", link } = {}) {
  const file = path.join(siteDir, "src/content/patterns/agent/_about.md")
  return fs.existsSync(file) ? mdxToMarkdown(fs.readFileSync(file, "utf8"), { origin, link }) : ""
}

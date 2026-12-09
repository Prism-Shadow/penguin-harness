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
 *   other JSX tags                   dropped, their text kept
 *   `## Heading \{#id\}`             the explicit-anchor suffix removed
 *   [text](/docs/x#h)                [text](<origin>/docs/x.md#h), so an agent fetches Markdown
 */
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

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

/** The names a kit component file exports, in source order (values and types). */
export function kitExportsOf(slug) {
  const file = path.join(kitDir, "src/components", `${slug}.tsx`)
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
          kind: dir === "docs" ? "doc" : "component",
          slug,
          file,
          src,
          zhSrc: fs.existsSync(zhFile) ? fs.readFileSync(zhFile, "utf8") : null,
          title: data.title ?? slug,
          titleZh: data.titleZh,
          description: data.description ?? "",
          order: data.order,
          links: data.links,
          route: dir === "docs" ? (slug === "index" ? "/docs" : `/docs/${slug}`) : `/docs/components/${slug}`,
        }
      })
      .sort(byOrder)
  const docs = read("docs")
  const components = read("components")
  const { componentGroups } = await importTs(path.join(siteDir, "src/site/component-groups.ts"))
  const groups = componentGroups.map((g) => ({
    id: g.id,
    title: g.title.en,
    pages: g.slugs.map((s) => components.find((c) => c.slug === s)).filter(Boolean),
  }))
  const grouped = new Set(groups.flatMap((g) => g.pages.map((p) => p.slug)))
  const other = components.filter((c) => !grouped.has(c.slug))
  if (other.length) groups.push({ id: "other", title: "Other", pages: other })
  return { docs, components, groups }
}

/** The URL of a page's Markdown variant: `/docs.md` for the docs index, else `<route>.md`. */
export const mdRoute = (route) => `${route}.md`

/** Rewrites a site link (`/docs/x#h`) to its Markdown variant on `origin`; other links are kept. */
function rewriteLink(href, origin, link) {
  const mapped = link?.(href)
  if (mapped) return mapped
  const m = href.match(/^(\/docs(?:\/[\w/-]*)?)(#[\w-]*)?$/)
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
 * variants); `"omit"` drops previews (the skill, which links the page instead).
 */
export function mdxToMarkdown(body, { origin = "", examples = "inline", kitStrings, link } = {}) {
  const out = []
  let step = 0
  for (const chunk of splitFences(body)) {
    if (chunk.type === "code") {
      out.push(fence(chunk.lang, chunk.code, keptMeta(chunk.meta)))
      continue
    }
    let text = chunk.text
    // ComponentPreview, possibly spread over several lines.
    text = text.replace(/<ComponentPreview\b([\s\S]*?)\/>/g, (_, attrs) => {
      const name = attr(attrs, "name")
      if (examples === "omit" || !name) return ""
      const src = exampleSource(name)
      return src ? fence("tsx", src, `title="${name}.tsx"`) : ""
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
    text = text.replace(/<Steps\b[^>]*>|<\/Steps>/g, "")
    text = text.replace(/<Step>([\s\S]*?)<\/Step>/g, (_, s) => `**${++step}. ${s.trim()}**`)
    // Any other JSX element outside code: keep its text, drop the tags.
    text = text.replace(/<\/?[A-Z][\w.]*\b[^>]*?\/?>/g, "")
    text = text.replace(/^(#{1,6} .*?)\s*\\\{#[\w-]+\\\}\s*$/gm, "$1")
    text = text.replace(/\]\((\/[^)\s]*)\)/g, (_, href) => `](${rewriteLink(href, origin, link)})`)
    out.push(text)
  }
  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/** One page as a Markdown document: title, description, the page URL and the body. */
export function pageMarkdown(page, { origin = "", lang = "en", kitStrings, link } = {}) {
  const src = lang === "zh" && page.zhSrc ? page.zhSrc : page.src
  const { data, body } = parseFrontmatter(src)
  const title = lang === "zh" && data.titleZh ? data.titleZh : data.title
  const head = [`# ${title}`, "", data.description ? `${data.description}\n` : ""]
  const links = data.links ? Object.entries(data.links).map(([k, v]) => `- ${k === "doc" ? "Base UI docs" : k === "api" ? "Base UI API reference" : k}: ${v}`) : []
  if (links.length) head.push(links.join("\n"), "")
  return `${head.join("\n").trimEnd()}\n\n${mdxToMarkdown(body, { origin, kitStrings, link })}\n`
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
  ]
    .join("\n")
    .trimEnd()
    .concat("\n")
}

/** `/llms-full.txt`: every page's Markdown, in llms.txt order. */
export function llmsFullTxt(site, { origin = "", kitStrings } = {}) {
  const pages = [...site.docs, ...site.groups.flatMap((g) => g.pages)]
  return [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_SUMMARY}`,
    "",
    ...pages.map((p) => `---\n\nSource: ${origin}${p.route}\n\n${pageMarkdown(p, { origin, kitStrings }).replace(/^# /, "# ")}`),
  ].join("\n")
}

/** Every generated file of the site, keyed by its URL path (no leading slash). */
export async function agentFiles({ origin = "" } = {}) {
  const site = await loadSite()
  const kitStrings = readKitStrings()
  const files = new Map()
  files.set("llms.txt", llmsTxt(site, { origin }))
  files.set("llms-full.txt", llmsFullTxt(site, { origin, kitStrings }))
  for (const p of [...site.docs, ...site.components]) {
    files.set(mdRoute(p.route).slice(1), pageMarkdown(p, { origin, kitStrings }))
    if (p.zhSrc) files.set(`${p.route.slice(1)}.zh.md`, pageMarkdown(p, { origin, lang: "zh", kitStrings }))
  }
  files.set("docs/components.md", componentsIndexMarkdown(site, { origin }))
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
      for (const f of fs.readdirSync(refs).filter((f) => f.endsWith(".md")))
        files.set(`skills/references/${f}`, fs.readFileSync(path.join(refs, f), "utf8"))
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

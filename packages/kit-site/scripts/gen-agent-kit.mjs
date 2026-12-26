#!/usr/bin/env node
/**
 * Writes what an Agent reads about the kit when it makes a page, from the kit's own docs, so that
 * it can't drift from them:
 *
 *   plugins/agent-development/skills/penguin-plugin/kit/
 *     index.md            what somebody meets, and what to read then (content/agent-index.json)
 *     <component>.md      one component: what it is for, its props, how to write it, one example
 *                         (content/agent-examples/<component>.tsx where the site's own don't fit a page)
 *     flows/<flow>.md     one flow with its rules (src/content/patterns), references left out
 *   …/penguin-plugin/SKILL.md, between `<!-- generated:kit-index -->` and its end: the index again.
 *     Every Agent that builds an app opens that file, so the index can't be missed there.
 *
 *   node packages/kit-site/scripts/gen-agent-kit.mjs           write the files
 *   node packages/kit-site/scripts/gen-agent-kit.mjs --check   exit 1 if any file is stale
 *
 * Both stop when a line of the index names a component, a flow, a start or a composition that is not
 * there, and when one of them stands in no line.
 */
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"

import { agentNotesMarkdown, exampleSource, kitDir, kitExportsOf, loadSite, mdxToMarkdown, parseFrontmatter, readKitStrings, sections, siteDir } from "./lib/agent-docs.mjs"

const ts = createRequire(import.meta.url)("typescript")
const repo = path.resolve(siteDir, "../..")
const skillDir = path.join(repo, "plugins/agent-development/skills/penguin-plugin")
const outDir = path.join(skillDir, "kit")
const check = process.argv.includes("--check")
/** The longest example a file carries, in lines. */
const EXAMPLE_LINES = 90
/** What a page may import; an example that needs more can't be copied into one. */
const IMPORTS = new Set(["@prismshadow/penguin-kit", "lucide-react", "recharts", "react"])

const site = await loadSite()
const kitStrings = readKitStrings()
const { groups, instead } = JSON.parse(fs.readFileSync(path.join(siteDir, "content/agent-index.json"), "utf8"))

/** Examples written for a page of an app, where the site's own ones show something else. */
const forPages = path.join(siteDir, "content/agent-examples")
const written = fs.readdirSync(forPages).map((f) => f.replace(/\.tsx$/, ""))

// The index names only what is there, and everything that is there.
const rows = groups.flatMap((g) => g.rows)
const wrong = []
const sameNames = (what, named, real) => {
  for (const n of named) if (!real.has(n)) wrong.push(`agent-index.json names the ${what} "${n}", which isn't there.`)
  for (const n of real) if (!named.has(n)) wrong.push(`The ${what} "${n}" stands in no line of agent-index.json. Add it where somebody meets it.`)
}
const starts = new Set(fs.readdirSync(path.join(skillDir, "starts")))
const compositions = new Set(fs.readdirSync(path.join(skillDir, "compositions")).filter((f) => f.endsWith(".tsx")).map((f) => f.slice(0, -4)))
sameNames("component", new Set([...rows.flatMap((r) => r.parts), ...written, ...Object.keys(instead)]), new Set(site.components.map((c) => c.slug)))
sameNames("flow", new Set(rows.flatMap((r) => r.flow ?? [])), new Set(site.patterns.map((p) => p.slug)))
sameNames("start", new Set(rows.flatMap((r) => r.start ?? [])), starts)
sameNames("composition", new Set(rows.flatMap((r) => r.composition ?? [])), compositions)
if (wrong.length) {
  for (const w of wrong) console.error(w)
  process.exit(1)
}

/** A link inside these files: to the component's or the flow's own file, else its text alone. */
const linkFrom = (up) => (href) => {
  const c = href.match(/^\/docs\/components\/([\w-]+)/)
  if (c && site.components.some((p) => p.slug === c[1])) return `${up}${c[1]}.md`
  const f = href.match(/^\/patterns\/([\w-]+)/)
  if (f && site.patterns.some((p) => p.slug === f[1])) return `${up}flows/${f[1]}.md`
  return undefined
}
const tidy = (md) =>
  md
    .replace(/\[([^\]]+)\]\((?:#|\/)[^)]*\)/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .concat("\n")

// The props of each exported component: the kit's own and those of Base UI under it. What any
// element takes (`onClick`, `aria-label`) goes without saying.
const index = path.join(kitDir, "src/index.ts")
const { options } = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(kitDir, "tsconfig.json"), ts.sys.readFile).config, ts.sys, kitDir)
const program = ts.createProgram([index], { ...options, noEmit: true })
const checker = program.getTypeChecker()
const exported = new Map(
  checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(index))).map((s) => [s.name, s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s])
)
const own = (node) => /\/packages\/kit\/src\/|\/@base-ui\/react\//.test(node?.getSourceFile().fileName ?? "")
/** On every part, or nothing a page needs. */
const LEFT_OUT = new Set(["className", "children", "ref", "render", "style", "nativeButton", "actionsRef", "handle", "aria-label", "aria-labelledby", "aria-describedby"])
/** Tells no more than the prop's name: a page looks it up in the types when it needs it. */
const LONGEST_TYPE = 90
const FLAGS = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope
/** A type on one line, the strings of a union in one order, without `null` and `undefined`. */
function typeText(type) {
  const parts = type.isUnion() ? type.types : [type]
  const texts = [...new Set(parts.map((t) => checker.typeToString(t, undefined, FLAGS)))].filter((t) => t !== "undefined" && t !== "null")
  const text = (texts.includes("true") && texts.includes("false") ? ["boolean", ...texts.filter((t) => t !== "true" && t !== "false")] : texts).sort().join(" | ")
  return text.replace(/\b(?:React|JSX)\.(?=[A-Z])/g, "").replace(/\s+/g, " ")
}
function propsOf(name) {
  const symbol = exported.get(name)
  const node = symbol?.valueDeclaration
  if (!node || !/^[A-Z]/.test(name)) return ""
  const signature = checker.getTypeOfSymbolAtLocation(symbol, node).getCallSignatures()[0]
  const param = signature?.parameters[0]
  if (!param) return ""
  const type = checker.getTypeOfSymbolAtLocation(param, node)
  const seen = new Map()
  for (const part of type.isUnion() ? type.types : [type])
    for (const prop of checker.getPropertiesOfType(part)) {
      const at = prop.valueDeclaration ?? prop.declarations?.[0]
      if (seen.has(prop.name) || !own(at) || LEFT_OUT.has(prop.name)) continue
      const text = typeText(checker.getTypeOfSymbolAtLocation(prop, node)).replace(/, (?:eventDetails|event): [^)]*\)/g, ")")
      const name = `${prop.name}${prop.flags & ts.SymbolFlags.Optional ? "?" : ""}`
      seen.set(prop.name, `\`${text.length > LONGEST_TYPE ? name : `${name}: ${text}`}\``)
    }
  return [...seen.values()].join(", ")
}

/** Whether code runs in a page as it stands: only what a page may import, and no build of its own. */
const runs = (src) => [...src.matchAll(/from "([^"]+)"/g)].every((m) => IMPORTS.has(m[1])) && !src.includes("import.meta")
/** A part that is off or wrong is one state of it, and no example to start from. */
const ONE_STATE = /-(?:invalid|disabled|error|loading|rsc)$/

/** The shortest whole example a page can copy as it is: the demo first, else another of its own. */
function exampleOf(slug) {
  if (written.includes(slug)) return { src: fs.readFileSync(path.join(forPages, `${slug}.tsx`), "utf8") }
  const dir = path.join(siteDir, "src/examples")
  const longer = site.components.map((c) => c.slug).filter((s) => s !== slug && s.startsWith(`${slug}-`))
  const names = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".tsx") && (f === `${slug}.tsx` || f.startsWith(`${slug}-`)) && !longer.some((s) => f.startsWith(`${s}-`) || f === `${s}.tsx`))
    .map((f) => f.slice(0, -4))
  const fits = names
    .map((name) => ({ name, src: exampleSource(name).replace(/^"use client"\n+/, "") }))
    .map((e) => ({ ...e, lines: e.src.split("\n").length }))
    .filter((e) => e.lines <= EXAMPLE_LINES && runs(e.src) && !ONE_STATE.test(e.name))
    // An example that reaches into a part teaches the wrong thing.
    .filter((e) => !/\[&|[\w\]]!["\s]/.test([...e.src.matchAll(/className="([^"]*)"/g)].map((m) => `${m[1]} `).join("")))
    .sort((a, b) => Number(b.name === `${slug}-demo`) - Number(a.name === `${slug}-demo`) || a.lines - b.lines)
  return fits.find((e) => e.lines >= 12) ?? fits[0]
}

/** What a page of an app must leave out of the kit's own examples. */
const SET_UP = "**On an app's page the server has set up `KitProvider`, `TooltipProvider` and `Toaster` already.** Leave them out of yours."

const files = new Map()

for (const p of site.components) {
  const { body } = parseFrontmatter(p.src)
  const all = sections(body)
  const keep = all.filter((s) => s.heading === "Usage" || s.heading === "Composition" || /differs from shadcn\/ui/.test(s.text))
  if (!keep.some((s) => s.heading === "Usage")) keep.unshift(...all.filter((s) => s.heading && !keep.includes(s) && /```tsx/.test(s.text)).slice(0, 1))
  const example = exampleOf(p.slug)
  if (instead[p.slug]) {
    files.set(path.join(outDir, `${p.slug}.md`), tidy([`# ${p.title}`, "", instead[p.slug], "", "## A whole example", "", "```tsx", example.src.trim(), "```"].join("\n")))
    continue
  }
  const usage = keep.map((k) => k.text).join("\n")
  const listed = kitExportsOf(p.slug).filter((e) => !e.type).map((e) => e.name)
  const names = listed.length ? listed : [...new Set([...usage.matchAll(/import \{([^}]+)\} from "@prismshadow\/penguin-kit"/g)].flatMap((m) => m[1].split(",").map((n) => n.trim()).filter(Boolean)))]
  const props = names.map((n) => [n, propsOf(n)]).filter(([, text]) => text)
  // A block that needs a file or a build that a page doesn't have.
  const fits = (text) => text.replace(/```tsx[^\n]*\n[\s\S]*?```\n?/g, (block) => (runs(block) ? block : ""))
  files.set(
    path.join(outDir, `${p.slug}.md`),
    tidy(
      [
        `# ${p.title}`,
        "",
        p.description,
        "",
        `Import from \`@prismshadow/penguin-kit\`: ${names.map((n) => `\`${n}\``).join(", ")}.`,
        "",
        ...(/<(KitProvider|Toaster|TooltipProvider)\b/.test(keep.map((k) => k.text).join("") + (example?.src ?? "")) ? [SET_UP, ""] : []),
        ...(props.length ? ["## Props", "", ...props.map(([n, text]) => `- **${n}** ${text}`), ""] : []),
        ...keep.flatMap((s) => [`## ${s.heading}`, "", mdxToMarkdown(fits(s.text), { examples: "omit", kitStrings, link: linkFrom("") }), ""]),
        ...(example ? ["## A whole example", "", "```tsx", example.src.trim(), "```", ""] : []),
      ].join("\n")
    )
  )
}

for (const p of site.patterns) {
  const { body } = parseFrontmatter(p.src)
  const link = linkFrom("../")
  const notes = agentNotesMarkdown(p, { kitStrings, link }).replace(/\n### References\n[\s\S]*?(?=\n### |$)/, "\n")
  files.set(path.join(outDir, "flows", `${p.slug}.md`), tidy([`# ${p.title}`, "", p.description, "", mdxToMarkdown(body, { examples: "omit", kitStrings, link }), "", notes].join("\n")))
}

const line = (r) => `- ${r.meet}: ${[r.start && `**start \`${r.start}\`**`, r.composition && `**composition \`${r.composition}\`**`, r.parts.join(", "), r.flow && `flow ${[].concat(r.flow).map((f) => `\`${f}\``).join(", ")}`].filter(Boolean).join("; ")}`
const indexText = groups.flatMap((g) => [`**${g.title}**`, "", ...g.rows.map(line), ""]).join("\n").trim()
files.set(
  path.join(outDir, "index.md"),
  `# You meet this, read that

Every part of \`@prismshadow/penguin-kit\`, by what somebody needs it for. Read the files of the lines
you meet before you write: \`<name>.md\` here for each part, \`flows/<flow>.md\` for how it behaves,
copy \`../compositions/<composition>.tsx\` for a piece of a page that is written already, and
\`../starts/<start>/\` for a whole one.

${indexText}
`
)

const skillFile = path.join(skillDir, "SKILL.md")
const skill = fs.readFileSync(skillFile, "utf8")
const block = /<!-- generated:kit-index -->[\s\S]*?<!-- \/generated:kit-index -->/
if (!block.test(skill)) throw new Error("penguin-plugin/SKILL.md has no <!-- generated:kit-index --> block")
files.set(skillFile, skill.replace(block, () => `<!-- generated:kit-index -->\n${indexText}\n<!-- /generated:kit-index -->`))

// The starts and the compositions are copied as they stand, so each page has to fit the kit of this commit. Their
// handlers are checked where the server loads them.
if (check) {
  const modules = (name) => path.join(kitDir, "node_modules", name)
  const all = [...[...starts].map((s) => path.join(skillDir, "starts", s, "ui/app.tsx")), ...[...compositions].map((c) => path.join(skillDir, "compositions", `${c}.tsx`)), ...written.map((s) => path.join(forPages, `${s}.tsx`))]
  const pages = ts.createProgram(all, {
    ...options,
    noEmit: true,
    paths: {
      "@prismshadow/penguin-kit": [index],
      "lucide-react": [modules("lucide-react")],
      recharts: [modules("recharts")],
      react: [modules("@types/react")],
      "react/jsx-runtime": [modules("@types/react/jsx-runtime")],
      "react-dom/client": [modules("@types/react-dom/client")],
    },
  })
  const bad = all.flatMap((f) => [...pages.getSyntacticDiagnostics(pages.getSourceFile(f)), ...pages.getSemanticDiagnostics(pages.getSourceFile(f))])
  for (const d of bad)
    console.error(`${path.relative(repo, d.file.fileName)}:${d.file.getLineAndCharacterOfPosition(d.start).line + 1} ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`)
  if (bad.length) process.exit(1)
}

for (const [file, content] of files)
  for (const [block] of content.matchAll(/```tsx[^\n]*\n[\s\S]*?```/g))
    if (file !== skillFile && !runs(block)) throw new Error(`${path.relative(repo, file)} shows code that can't run in a page:\n${block.slice(0, 400)}`)
for (const [file, content] of files) if (/penguin-kit`: \./.test(content)) throw new Error(`${path.relative(repo, file)} names nothing to import.`)

const stale = []
for (const [file, content] of files) {
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === content) continue
  if (check) stale.push(path.relative(repo, file))
  else {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
  }
}
for (const f of fs.existsSync(outDir) ? fs.readdirSync(outDir, { recursive: true }) : []) {
  const file = path.join(outDir, f)
  if (files.has(file) || fs.statSync(file).isDirectory()) continue
  if (check) stale.push(`${path.relative(repo, file)} (no longer generated)`)
  else fs.rmSync(file)
}
for (const s of stale) console.error(`stale: ${s}`)
const size = [...files].filter(([f]) => f.startsWith(outDir)).map(([, c]) => Buffer.byteLength(c))
console.log(
  stale.length
    ? "The kit for Agents is stale: run node packages/kit-site/scripts/gen-agent-kit.mjs"
    : `${size.length} files, ${Math.round(size.reduce((a, b) => a + b, 0) / 1024)} KB, the longest ${Math.round(Math.max(...size) / 1024)} KB; the index ${Buffer.byteLength(indexText)} bytes, ${rows.length} lines.`
)
process.exitCode = stale.length ? 1 : 0

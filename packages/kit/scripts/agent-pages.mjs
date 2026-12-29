#!/usr/bin/env node
/**
 * What the pages about the kit that Agents read say of its code, written from the code:
 *
 *   plugins/agent-development/skills/penguin-plugin/kit/<component>.md
 *     the names to import, and the props of each part
 *   …/penguin-plugin/SKILL.md, between `<!-- generated:kit-index -->` and its end
 *     the list in kit/index.md again: every Agent that builds an app opens that file
 *
 * Everything else on those pages is prose and is edited there.
 *
 *   node packages/kit/scripts/agent-pages.mjs           write what changed
 *   node packages/kit/scripts/agent-pages.mjs --check   exit 1 if a page is stale, if a component has
 *                                                       none, or if an example, a start or a composition
 *                                                       doesn't fit the kit of this commit
 */
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"

const ts = createRequire(import.meta.url)("typescript")
const kitDir = path.resolve(import.meta.dirname, "..")
const repo = path.resolve(kitDir, "../..")
export const skillDir = path.join(repo, "plugins/agent-development/skills/penguin-plugin")
export const pagesDir = path.join(skillDir, "kit")

/** The pages whose parts stand in more than one file. */
const FILES_OF = { avatar: ["avatar", "agent-avatar"], sidebar: ["sidebar", "sidebar-menu-button"] }

/** Inside other parts, or set up by the server before a page runs: nobody writes them on one. */
const NO_PAGE = new Set(["crash-boundary", "document-reader", "kit-provider", "source-code", "source-editor", "time-wheels"])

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

const index = path.join(kitDir, "src/index.ts")
const { options } = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(kitDir, "tsconfig.json"), ts.sys.readFile).config, ts.sys, kitDir)

/** The kit's types, loaded when the first part is asked for. */
let kit
function loadKit() {
  const program = ts.createProgram([index], { ...options, noEmit: true })
  const checker = program.getTypeChecker()
  const exported = checker.getExportsOfModule(checker.getSymbolAtLocation(program.getSourceFile(index)))
  return { checker, exported: new Map(exported.map((s) => [s.name, s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s])) }
}

// The props of each exported component: the kit's own and those of Base UI under it. What any
// element takes (`onClick`, `aria-label`) goes without saying.
const own = (node) => /\/packages\/kit\/src\/|\/@base-ui\/react\//.test(node?.getSourceFile().fileName ?? "")
/** On every part, or nothing a page needs. */
const LEFT_OUT = new Set(["className", "children", "ref", "render", "style", "nativeButton", "actionsRef", "handle", "aria-label", "aria-labelledby", "aria-describedby"])
/** Tells no more than the prop's name: a page looks it up in the types when it needs it. */
const LONGEST_TYPE = 90
const FLAGS = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope

/** A type on one line, the strings of a union in one order, without `null` and `undefined`. */
function typeText(type) {
  const parts = type.isUnion() ? type.types : [type]
  const texts = [...new Set(parts.map((t) => kit.checker.typeToString(t, undefined, FLAGS)))].filter((t) => t !== "undefined" && t !== "null")
  const text = (texts.includes("true") && texts.includes("false") ? ["boolean", ...texts.filter((t) => t !== "true" && t !== "false")] : texts).sort().join(" | ")
  return text.replace(/\b(?:React|JSX)\.(?=[A-Z])/g, "").replace(/\s+/g, " ")
}

/** The kit's own props first, each file's as they stand in it. The compiler's order depends on what it met before. */
const inOrder = (a, b) => {
  const [x, y] = [a, b].map((node) => node.getSourceFile().fileName)
  const theirs = (file) => Number(!file.includes("/packages/kit/src/"))
  return theirs(x) - theirs(y) || (x === y ? a.pos - b.pos : x < y ? -1 : 1)
}

function propsOf(name) {
  kit ??= loadKit()
  const { checker, exported } = kit
  const symbol = exported.get(name)
  const node = symbol?.valueDeclaration
  if (!node || !/^[A-Z]/.test(name)) return ""
  const param = checker.getTypeOfSymbolAtLocation(symbol, node).getCallSignatures()[0]?.parameters[0]
  if (!param) return ""
  const type = checker.getTypeOfSymbolAtLocation(param, node)
  const seen = new Map()
  for (const part of type.isUnion() ? type.types : [type])
    for (const prop of checker.getPropertiesOfType(part)) {
      const at = prop.valueDeclaration ?? prop.declarations?.[0]
      if (seen.has(prop.name) || !own(at) || LEFT_OUT.has(prop.name)) continue
      const text = typeText(checker.getTypeOfSymbolAtLocation(prop, node)).replace(/, (?:eventDetails|event): [^)]*\)/g, ")")
      const shown = `${prop.name}${prop.flags & ts.SymbolFlags.Optional ? "?" : ""}`
      seen.set(prop.name, { at, text: `\`${text.length > LONGEST_TYPE ? shown : `${shown}: ${text}`}\`` })
    }
  return [...seen.values()]
    .sort((a, b) => inOrder(a.at, b.at))
    .map((p) => p.text)
    .join(", ")
}

/** The line that says what to import. */
export const importLine = (names) => `Import from \`@prismshadow/penguin-kit\`: ${names.map((n) => `\`${n}\``).join(", ")}.`

/** The section with the props of these parts, or nothing where none has any. */
export function propsSection(names) {
  const lines = names.map((n) => [n, propsOf(n)]).filter(([, text]) => text)
  return lines.length ? ["## Props", "", ...lines.map(([n, text]) => `- **${n}** ${text}`), ""] : []
}

/** SKILL.md with the list of kit/index.md in its place. */
export function withIndex(skill, list) {
  const block = /<!-- generated:kit-index -->[\s\S]*?<!-- \/generated:kit-index -->/
  if (!block.test(skill)) throw new Error("penguin-plugin/SKILL.md has no <!-- generated:kit-index --> block")
  return skill.replace(block, () => `<!-- generated:kit-index -->\n${list}\n<!-- /generated:kit-index -->`)
}

/** The whole examples on the pages, each as a file beside its page: what stands above it is blank. */
function examples() {
  const found = new Map()
  for (const f of fs.readdirSync(pagesDir).filter((f) => f.endsWith(".md"))) {
    const text = fs.readFileSync(path.join(pagesDir, f), "utf8")
    const m = /^## A whole example\n\n```tsx\n([\s\S]*?)^```$/m.exec(text)
    if (m) found.set(path.join(pagesDir, `${f}.tsx`), text.slice(0, m.index + m[0].indexOf(m[1])).replace(/[^\n]+/g, "") + m[1])
  }
  return found
}

/** What doesn't fit the kit's types in these pages of an app, one line for each place. */
export function misfits(files) {
  const shown = examples()
  const host = ts.createCompilerHost(options)
  const { fileExists, readFile, getSourceFile } = host
  host.fileExists = (f) => shown.has(f) || fileExists(f)
  host.readFile = (f) => shown.get(f) ?? readFile(f)
  host.getSourceFile = (f, as, ...rest) => (shown.has(f) ? ts.createSourceFile(f, shown.get(f), as) : getSourceFile(f, as, ...rest))
  const all = [...files, ...shown.keys()]
  const modules = (name) => path.join(kitDir, "node_modules", name)
  const given = {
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
  }
  const pages = ts.createProgram(all, given, host)
  return all
    .flatMap((f) => [...pages.getSyntacticDiagnostics(pages.getSourceFile(f)), ...pages.getSemanticDiagnostics(pages.getSourceFile(f))])
    .map((d) => `${path.relative(repo, d.file.fileName).replace(/\.md\.tsx$/, ".md")}:${d.file.getLineAndCharacterOfPosition(d.start).line + 1} ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`)
}

/** The whole pages and pieces of pages that an Agent copies as they stand. */
export const toCopy = () => [
  ...fs.readdirSync(path.join(skillDir, "starts")).map((s) => path.join(skillDir, "starts", s, "ui/app.tsx")),
  ...fs.readdirSync(path.join(skillDir, "compositions")).filter((f) => f.endsWith(".tsx")).map((f) => path.join(skillDir, "compositions", f)),
]

/** A page with its names and props as the code has them now. */
function renewed(slug, page) {
  const line = /^Import from `@prismshadow\/penguin-kit`: (.*)\.$/m
  const said = line.exec(page)?.[1]
  // A page about no component of its own says so in prose, and names nothing.
  if (said === undefined) return page
  const exported = kitExportsOf(slug).filter((e) => !e.type)
  const names = exported.length ? exported.map((e) => e.name) : [...said.matchAll(/`([^`]+)`/g)].map((m) => m[1])
  const bare = page.replace(/^## Props\n[\s\S]*?(?=^#|(?![\s\S]))/m, "")
  const at = /^#{2,} /m.exec(bare)?.index ?? bare.length
  return `${bare.slice(0, at)}${propsSection(names).concat("").join("\n")}${bare.slice(at)}`.replace(line, () => importLine(names))
}

function run(check) {
  const wrong = []
  const stale = []
  const put = (file, content) => {
    if (fs.readFileSync(file, "utf8") === content) return
    stale.push(path.relative(repo, file))
    if (!check) fs.writeFileSync(file, content)
  }
  const list = fs.readFileSync(path.join(pagesDir, "index.md"), "utf8")
  const pages = fs.readdirSync(pagesDir).filter((f) => f.endsWith(".md") && f !== "index.md")
  for (const file of pages) {
    const at = path.join(pagesDir, file)
    put(at, renewed(file.slice(0, -3), fs.readFileSync(at, "utf8")))
    if (!new RegExp(`\\b${file.slice(0, -3)}\\b`).test(list)) wrong.push(`kit/index.md names ${file} in no line. Add it where somebody meets it.`)
  }
  const described = new Set([...pages.map((f) => f.slice(0, -3)), ...Object.values(FILES_OF).flat(), ...NO_PAGE])
  for (const f of fs.readdirSync(path.join(kitDir, "src/components")))
    if (f.endsWith(".tsx") && !described.has(f.slice(0, -4))) wrong.push(`The component ${f} has no page in kit/. Write one, and its line in kit/index.md.`)
  const skill = path.join(skillDir, "SKILL.md")
  put(skill, withIndex(fs.readFileSync(skill, "utf8"), list.slice(list.indexOf("**")).trim()))
  if (check) wrong.push(...misfits(toCopy()))
  for (const w of wrong) console.error(w)
  for (const s of stale) console.log(check ? `stale: ${s}` : `wrote ${s}`)
  if (check && stale.length) console.error("Run node packages/kit/scripts/agent-pages.mjs")
  if (!stale.length && !wrong.length) console.log(`${pages.length} pages say what the kit's code says.`)
  process.exitCode = wrong.length || (check && stale.length) ? 1 : 0
}

if (process.argv[1] === import.meta.filename) run(process.argv.includes("--check"))

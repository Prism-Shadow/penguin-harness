/**
 * How much of the kit stands behind the names an app imports: the lines of the TypeScript files those
 * parts reach in packages/kit/src, each file once, without comments and empty lines.
 *
 * A file is reached by what runs: an import of types alone reaches nothing. The kit's style sheets and
 * other people's packages are not counted.
 */
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"

const ts = createRequire(import.meta.url)("typescript")
const kit = path.resolve(import.meta.dirname, "../../../kit/src")

const files = new Map()
function read(file) {
  if (!files.has(file)) files.set(file, ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS))
  return files.get(file)
}

const resolve = (from, to) => {
  if (!to.startsWith(".")) return undefined
  const at = path.resolve(path.dirname(from), to)
  return [`${at}.ts`, `${at}.tsx`, `${at}/index.ts`, at].find((file) => /\.tsx?$/.test(file) && fs.existsSync(file))
}

/** Whether an import or export brings anything but types. */
function runs(node) {
  const clause = ts.isImportDeclaration(node) ? node.importClause : node
  if (!clause) return true
  if (clause.isTypeOnly || clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return false
  if (clause.name) return true
  const named = ts.isImportDeclaration(node) ? clause.namedBindings : node.exportClause
  return !(named && (ts.isNamedImports(named) || ts.isNamedExports(named)) && named.elements.length && named.elements.every((el) => el.isTypeOnly))
}

function importsOf(file) {
  const out = []
  const walk = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && runs(node)) out.push(node.moduleSpecifier.text)
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteral(node.arguments[0])) out.push(node.arguments[0].text)
    ts.forEachChild(node, walk)
  }
  walk(read(file))
  return out.map((to) => resolve(file, to)).filter(Boolean)
}

/** The names a file gives out, those it passes on included. */
function namesOf(file) {
  const names = new Set()
  for (const node of read(file).statements) {
    if (ts.isExportDeclaration(node)) {
      if (node.exportClause && ts.isNamedExports(node.exportClause)) for (const el of node.exportClause.elements) names.add(el.name.text)
      else if (!node.exportClause) for (const name of namesOf(resolve(file, node.moduleSpecifier.text))) names.add(name)
    } else if (node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      if (node.name) names.add(node.name.text)
      for (const one of node.declarationList?.declarations ?? []) if (ts.isIdentifier(one.name)) names.add(one.name.text)
    }
  }
  return names
}

let homes
/** The file each name of the kit's index comes from. */
function homeOf(name) {
  if (!homes) {
    homes = new Map()
    const index = path.join(kit, "index.ts")
    for (const node of read(index).statements) {
      if (!ts.isExportDeclaration(node)) continue
      const file = resolve(index, node.moduleSpecifier.text)
      for (const one of node.exportClause ? node.exportClause.elements.map((el) => el.name.text) : namesOf(file)) homes.set(one, file)
    }
  }
  if (!homes.has(name)) throw new Error(`the kit gives out no ${name}`)
  return homes.get(name)
}

/** The lines of a source that hold code. */
export function codeLines(source, tsx = true) {
  const file = typeof source === "string" ? ts.createSourceFile(tsx ? "a.tsx" : "a.ts", source, ts.ScriptTarget.Latest, true, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS) : source
  const lines = new Set()
  const lineAt = (at) => file.getLineAndCharacterOfPosition(at).line
  const walk = (node) => {
    // `{/* a note */}` in the markup.
    if (ts.isJsxExpression(node) && !node.expression) return
    const parts = node.getChildren(file).filter((part) => part.kind < ts.SyntaxKind.FirstJSDocNode || part.kind > ts.SyntaxKind.LastJSDocNode)
    if (parts.length) return parts.forEach(walk)
    const text = node.getText(file)
    if (!text.trim()) return
    for (let line = lineAt(node.getStart(file)); line <= lineAt(node.getEnd()); line++) lines.add(line)
  }
  walk(file)
  return lines.size
}

/** The files behind the names, those the files need included. */
export function reached(names) {
  const all = new Set()
  const add = (file) => {
    if (all.has(file)) return
    all.add(file)
    importsOf(file).forEach(add)
  }
  names.forEach((name) => add(homeOf(name)))
  return [...all]
}

export const kitLines = (names) => reached(names).reduce((sum, file) => sum + codeLines(read(file)), 0)

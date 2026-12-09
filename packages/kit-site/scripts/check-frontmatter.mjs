#!/usr/bin/env node
/**
 * Parses the YAML frontmatter of every page under src/content with the same parser the MDX build
 * uses (`yaml`, through remark-mdx-frontmatter). A frontmatter that doesn't parse, such as an
 * unquoted "key: a: b", fails the build of that page, and in dev it blanked every page without a
 * type or test error. Also checks that each page has a title.
 */
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const req = createRequire(createRequire(path.join(root, "package.json")).resolve("remark-mdx-frontmatter"))
const { parse } = req("yaml")

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith(".mdx") ? [path.join(d, e.name)] : []))
const problems = []
const files = walk(path.join(root, "src/content"))
for (const f of files) {
  const m = /^---\n([\s\S]*?)\n---/.exec(fs.readFileSync(f, "utf8"))
  if (!m) continue
  try {
    const data = parse(m[1])
    if (!data || typeof data.title !== "string") problems.push(`${path.relative(root, f)}: no title`)
  } catch (e) {
    problems.push(`${path.relative(root, f)}: ${String(e.message).split("\n")[0]}`)
  }
}
for (const p of problems) console.error(p)
console.log(`frontmatter: ${files.length} pages, ${problems.length} problem(s)`)
process.exit(problems.length ? 1 : 0)

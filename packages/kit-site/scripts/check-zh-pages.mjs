#!/usr/bin/env node
/**
 * Keeps every Chinese page (`<slug>.zh.mdx` under src/content/{components,docs,patterns,design})
 * in step with its English page. Each zh page carries, right after its frontmatter, the hash of the
 * English page it translates:
 *
 *   {/* en: sha256:0123456789ab *\/}
 *
 * The hash covers the English file without its `…Zh:` frontmatter lines (those are written in the
 * English file and are not something the zh page translates). The check fails when an English page
 * changed since its translation, a zh page has no marker, a zh page has no English page, a zh
 * page's table header still names its columns Prop / Type / Default / Description, or a component
 * page's two files disagree on `description` / `descriptionZh`.
 *
 *   node scripts/check-zh-pages.mjs                          check
 *   node scripts/check-zh-pages.mjs --stamp components/button  after updating button.zh.mdx
 *   node scripts/check-zh-pages.mjs --stamp-all              record every page's hash
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const content = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/content")
const DIRS = ["components", "docs", "patterns", "design"]
const MARK = /\{\/\*\s*en:\s*sha256:([0-9a-f]{12})\s*\*\/\}/

export const hashOf = (en) =>
  crypto
    .createHash("sha256")
    .update(en.replace(/^[A-Za-z]+Zh:.*\n/gm, ""))
    .digest("hex")
    .slice(0, 12)

const pages = DIRS.flatMap((dir) =>
  fs
    .readdirSync(path.join(content, dir))
    .filter((f) => f.endsWith(".zh.mdx"))
    .map((f) => {
      const slug = f.slice(0, -".zh.mdx".length)
      return { id: `${dir}/${slug}`, zh: path.join(content, dir, f), en: path.join(content, dir, `${slug}.mdx`) }
    }),
)

const args = process.argv.slice(2)
const stampAll = args.includes("--stamp-all")
const stamp = args.flatMap((a, i) => (args[i - 1] === "--stamp" ? [a] : []))

const problems = []
let stamped = 0
for (const p of pages) {
  if (!fs.existsSync(p.en)) {
    problems.push(`${p.id}: no English page`)
    continue
  }
  const want = hashOf(fs.readFileSync(p.en, "utf8"))
  const zh = fs.readFileSync(p.zh, "utf8")
  const have = MARK.exec(zh)?.[1]
  if (stampAll || stamp.includes(p.id)) {
    const marker = `{/* en: sha256:${want} */}`
    const next = MARK.test(zh) ? zh.replace(MARK, marker) : zh.replace(/^(---\n[\s\S]*?\n---\n)/, `$1\n${marker}\n`)
    if (next === zh && !MARK.test(zh)) problems.push(`${p.id}: no frontmatter to put the marker after`)
    else {
      fs.writeFileSync(p.zh, next)
      stamped++
    }
    continue
  }
  if (!have) problems.push(`${p.id}: no "{/* en: sha256:… */}" marker`)
  else if (have !== want) problems.push(`${p.id}: the English page changed since the translation (${have} → ${want})`)
}
// A zh page's tables head their columns in Chinese (属性 / 类型 / 默认值 / 说明), as the glossary has them.
const ENGLISH_HEADS = new Set(["Prop", "Type", "Default", "Description"])
for (const p of pages) {
  const lines = fs.readFileSync(p.zh, "utf8").split("\n")
  let fenced = false
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    if (fenced || !/^\s*\|/.test(line) || !/^\s*\|[\s:|-]*-[\s:|-]*$/.test(lines[i + 1] ?? "")) return
    const english = line.split("|").map((c) => c.trim()).filter((c) => ENGLISH_HEADS.has(c))
    if (english.length) problems.push(`${p.id}:${i + 1}: table header in English (${english.join(", ")}); write 属性 / 类型 / 默认值 / 说明`)
  })
}

// A component page's two files both carry its `description` and `descriptionZh`, and the registry reads them
// from either, so they must agree: a description rewritten in one file only shows the old copy wherever the
// other is read. (The docs and design pages don't agree yet; they join this check once they do.)
const front = (file) => {
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(fs.readFileSync(file, "utf8"))?.[1] ?? ""
  return Object.fromEntries([...fm.matchAll(/^(description|descriptionZh):\s*(.*)$/gm)].map((m) => [m[1], m[2].trim()]))
}
for (const p of pages.filter((p) => p.id.startsWith("components/"))) {
  if (!fs.existsSync(p.en)) continue
  const en = front(p.en)
  const zh = front(p.zh)
  for (const key of ["description", "descriptionZh"])
    if (en[key] !== zh[key]) problems.push(`${p.id}: ${key} differs between the .mdx and the .zh.mdx; give both files the same line`)
}

const unknown = stamp.filter((id) => !pages.some((p) => p.id === id))
if (unknown.length) problems.push(...unknown.map((id) => `${id}: no such zh page`))

if (stamp.length || stampAll) console.log(`Stamped ${stamped} zh page(s).`)
for (const p of problems) console.error(`  ${p}`)
if (problems.length) {
  console.error(`\nUpdate the Chinese of each page listed, then record it: node scripts/check-zh-pages.mjs --stamp <dir>/<slug>.`)
  process.exit(1)
}
if (!stamp.length && !stampAll) console.log(`zh pages: ${pages.length}, in step with their English pages.`)

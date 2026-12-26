/**
 * Every demo and chart speaks the site language (scripts/lib/demo-i18n.mjs). This fails when a demo has copy
 * with no entry in src/examples/zh.json (a new demo, or edited copy), or when zh.json holds an entry
 * no demo uses any more. A string that stays English maps to itself. It also fails when a Chinese
 * entry ends a phrase in three ASCII dots instead of "…", or when a Chinese value holds an HTML entity
 * (`&nbsp;`, `&hellip;`, `&#…;`): the swap turns JSX text into a JS string, where an entity prints as
 * written, so zh.json holds the characters themselves.
 *
 *   node scripts/check-demo-zh.mjs           check
 *   node scripts/check-demo-zh.mjs --missing print the missing strings as JSON, to translate
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { findCopy, scopedKey } from "./lib/demo-i18n.mjs"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const dir = path.join(root, "src/examples")
const map = JSON.parse(fs.readFileSync(path.join(dir, "zh.json"), "utf8"))

const used = new Set()
const copy = new Set()
const missing = new Map()
// The charts (src/charts) speak the site language the same way; their `export const` index entries stay English.
const sources = [
  [dir, {}],
  [path.join(root, "src/charts"), { skipExports: true }],
]
for (const [d, opts] of sources) {
  for (const f of fs.readdirSync(d).filter((f) => f.endsWith(".tsx")).sort()) {
    for (const h of findCopy(fs.readFileSync(path.join(d, f), "utf8"), f, opts)) {
      copy.add(h.key)
      used.add(h.key)
      used.add(scopedKey(f, h.key))
      if (map[h.key] == null && !missing.has(h.key)) missing.set(h.key, f)
    }
  }
}
const stale = Object.keys(map).filter((k) => !used.has(k))
// Chinese copy takes the ellipsis character; "..." in it reads as an untouched machine translation.
const dots = Object.entries(map).filter(([, v]) => /[\u4e00-\u9fff]/.test(v) && /(?<!\.)\.\.\.(?!\.)/.test(v.replace(/`[^`]*`/g, "")))
const entities = Object.entries(map).filter(([k, v]) => v !== k && /&([a-z]+|#\d+|#x[0-9a-f]+);/i.test(v))

if (process.argv.includes("--missing")) {
  console.log(JSON.stringify(Object.fromEntries(missing), null, 1))
  process.exit(0)
}
for (const [k, f] of missing) console.error(`demo copy with no Chinese in src/examples/zh.json (${f}): ${JSON.stringify(k)}`)
for (const k of stale) console.error(`src/examples/zh.json entry no demo uses: ${JSON.stringify(k)}`)
for (const [k, v] of dots) console.error(`src/examples/zh.json entry uses "..." where Chinese takes "…": ${JSON.stringify(k)} -> ${JSON.stringify(v)}`)
for (const [k, v] of entities) console.error(`src/examples/zh.json value holds an HTML entity, write the character (${JSON.stringify(k)}): ${JSON.stringify(v)}`)
if (missing.size || stale.length || dots.length || entities.length) {
  console.error(`\n${missing.size} missing, ${stale.length} stale, ${dots.length} with "...", ${entities.length} with entities. Add the Chinese (or the English itself, for a string that stays English).`)
  process.exit(1)
}
console.log(`demo copy: ${copy.size} strings, all with Chinese`)

#!/usr/bin/env node
/**
 * Keeps packages/kit/DESIGN.zh.md in step with DESIGN.md. Each zh section carries, under its
 * heading, the English heading it translates and the hash of that English section when it was
 * translated:
 *
 *   ## 颜色
 *   <!-- en: "Color" sha256:0123456789ab -->
 *
 * (the introduction's marker sits under the `#` title). The check fails when an English section
 * changed since its translation, has no translation, or a translation names a section that no longer
 * exists, and lists them. Agents and the skill read the English; the zh file is for the site.
 *
 *   node scripts/check-design-zh.mjs                 check
 *   node scripts/check-design-zh.mjs --stamp Color   after updating 颜色: record the current hash
 *   node scripts/check-design-zh.mjs --stamp-all     record every section's hash (after a full pass)
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { SOURCE_RE, splitSections } from "./lib/design-sections.mjs"

const kitDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../kit")
const enPath = path.join(kitDir, "DESIGN.md")
const zhPath = path.join(kitDir, "DESIGN.zh.md")

/** The first 12 hex digits of the sha256 of an English section's raw text. */
export const hashOf = (raw) => crypto.createHash("sha256").update(raw).digest("hex").slice(0, 12)

const en = splitSections(fs.readFileSync(enPath, "utf8"))
const zhText = fs.readFileSync(zhPath, "utf8")
const zh = splitSections(zhText)
const enHash = new Map(en.map((s) => [s.heading, hashOf(s.raw)]))

const args = process.argv.slice(2)
const stampAll = args.includes("--stamp-all")
const stamp = args.flatMap((a, i) => (args[i - 1] === "--stamp" ? [a] : []))
if (stampAll || stamp.length) {
  let out = zhText
  let n = 0
  out = out.replace(new RegExp(SOURCE_RE.source, "g"), (all, heading) => {
    if (!enHash.has(heading) || !(stampAll || stamp.includes(heading))) return all
    n++
    return `<!-- en: "${heading}" sha256:${enHash.get(heading)} -->`
  })
  const unknown = stamp.filter((h) => !enHash.has(h))
  if (unknown.length) {
    console.error(`No English section ${unknown.map((h) => `"${h}"`).join(", ")} in DESIGN.md.`)
    process.exit(1)
  }
  fs.writeFileSync(zhPath, out)
  console.log(`Stamped ${n} section(s) of DESIGN.zh.md.`)
  process.exit(0)
}

const problems = []
const seen = new Set()
for (const s of zh) {
  const m = s.raw.match(SOURCE_RE)
  if (!m) {
    problems.push(`no marker: zh section "${s.heading}" has no <!-- en: "…" sha256:… --> line`)
    continue
  }
  const [, heading, hash] = m
  seen.add(heading)
  if (!enHash.has(heading)) problems.push(`extra: zh section "${s.heading}" translates "${heading}", which DESIGN.md no longer has`)
  else if (enHash.get(heading) !== hash)
    problems.push(`stale: "${heading}" changed in DESIGN.md since "${s.heading}" was translated (${hash} → ${enHash.get(heading)})`)
}
for (const s of en) if (!seen.has(s.heading)) problems.push(`missing: "${s.heading}" has no translation in DESIGN.zh.md`)

if (problems.length) {
  console.error(`DESIGN.zh.md is out of step with DESIGN.md:\n${problems.map((p) => `  ${p}`).join("\n")}`)
  console.error(
    "\nUpdate the Chinese of each section listed, then record it: node scripts/check-design-zh.mjs --stamp \"<English heading>\" (and rerun node scripts/gen-design.mjs)."
  )
  process.exit(1)
}
console.log(`DESIGN.zh.md: ${en.length} sections, in step with DESIGN.md.`)

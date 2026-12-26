/**
 * Holds the kit's Chinese to the glossary (content/glossary.json). What it reads and the rules are
 * in scripts/lib/glossary.mjs; docs/ui-rewrite/glossary.md explains them for people.
 *
 * The copy predates the glossary, so the gate is a ratchet: content/glossary-baseline.json holds the
 * count of each kind of violation, and the check fails only when a count goes up. When a count goes
 * down, lower the baseline with --update-baseline so it cannot creep back.
 *
 *   node scripts/check-glossary.mjs                    check against the baseline
 *   node scripts/check-glossary.mjs --list [kind]      print every violation (of one kind)
 *   node scripts/check-glossary.mjs --json             print every violation as JSON
 *   node scripts/check-glossary.mjs --update-baseline  write the current counts as the baseline
 */
import fs from "node:fs"
import path from "node:path"

import { checkUnit, collectUnits, loadGlossary, siteRoot } from "./lib/glossary.mjs"

const baselinePath = path.join(siteRoot, "content/glossary-baseline.json")
const args = process.argv.slice(2)

const g = loadGlossary()
const found = []
for (const u of collectUnits()) {
  for (const v of checkUnit(g, u)) found.push({ ...v, source: u.source, file: u.file, line: u.line, key: u.key, zh: u.zh })
}

const kinds = ["missing-term", "pair-forbidden", "forbidden", "spacing", "punctuation", "ascii-ellipsis", "you-formal", "trailing-period"]
const counts = Object.fromEntries(kinds.map((k) => [k, found.filter((v) => v.kind === k).length]))

if (args.includes("--json")) {
  console.log(JSON.stringify(found, null, 1))
  process.exit(0)
}
if (args.includes("--list")) {
  const only = args[args.indexOf("--list") + 1]
  for (const v of found.filter((v) => !only || only.startsWith("--") || v.kind === only)) {
    const where = v.line ? `${v.file}:${v.line}` : `${v.file} ${JSON.stringify(v.key).slice(0, 60)}`
    console.log(`${v.kind}${v.term ? ` [${v.term}]` : ""}  ${where}\n    ${v.detail}\n    zh: ${v.zh.slice(0, 120)}`)
  }
  process.exit(0)
}
if (args.includes("--update-baseline")) {
  fs.writeFileSync(baselinePath, JSON.stringify(counts, null, 2) + "\n")
  console.log(`wrote ${path.relative(process.cwd(), baselinePath)}`)
  process.exit(0)
}

const baseline = fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, "utf8")) : {}
const bySource = {}
for (const v of found) bySource[v.source] = (bySource[v.source] ?? 0) + 1
const byTerm = {}
for (const v of found) if (v.term) byTerm[v.term] = (byTerm[v.term] ?? 0) + 1

let failed = false
const rows = kinds.map((k) => {
  const was = baseline[k] ?? 0
  const now = counts[k]
  if (now > was) failed = true
  return `  ${k.padEnd(16)} ${String(now).padStart(5)}  (baseline ${was})${now > was ? "  ← went up" : now < was ? "  ← went down: run --update-baseline" : ""}`
})
console.log(`glossary: ${found.length} violations`)
console.log(rows.join("\n"))
console.log(`  by source: ${Object.entries(bySource).map(([s, n]) => `${s} ${n}`).join(", ")}`)
console.log(`  by term:   ${Object.entries(byTerm).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}`).join(", ")}`)
if (failed) {
  console.error("\nNew glossary violations. List them with `node scripts/check-glossary.mjs --list <kind>`, and fix the copy (scripts/apply-glossary.mjs fixes the mechanical ones).")
  process.exit(1)
}

/**
 * Writes the generated parts of docs/ui-rewrite/glossary.md from content/glossary.json: the term
 * table, the typography rules, the comparison with the original product, the user's decisions, and
 * the open ones.
 * Each sits between `<!-- glossary:NAME -->` and `<!-- /glossary:NAME -->`; the prose around them
 * is hand-written.
 *
 *   node scripts/gen-glossary.mjs           rewrite the generated parts
 *   node scripts/gen-glossary.mjs --check   fail if they are out of date
 */
import fs from "node:fs"
import path from "node:path"

import { loadGlossary, repoRoot } from "./lib/glossary.mjs"

const mdPath = path.join(repoRoot, "docs/ui-rewrite/glossary.md")
const g = loadGlossary()

const cell = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ")
const forbiddenOf = (t) =>
  (t.forbidden ?? []).map((f) => `${f.label}${f.anywhere ? " (anywhere)" : ""}`).join("; ") || "—"
const statusOf = (t) => (t.status === "pending" ? `pending (${t.pendingId})` : t.decision ? `${t.status} (${t.decision})` : t.status)

const sections = {
  terms: () => {
    const rows = g.terms.map((t) => `| ${cell(t.en)} | **${cell(t.zh)}** | ${cell(t.context)} | ${cell(forbiddenOf(t))} | ${cell(t.notes ?? "")} | ${statusOf(t)} |`)
    return ["| en | zh | Context | Forbidden zh | Notes | Status |", "|---|---|---|---|---|---|", ...rows].join("\n")
  },
  typography: () => {
    const rows = g.typography.map((r) => `| ${cell(r.rule)} | ${cell(r.check)} |`)
    return ["| Rule | Checked by |", "|---|---|", ...rows].join("\n")
  },
  original: () => {
    const mark = { yes: "Agrees", mostly: "Mostly agrees", partly: "Partly", no: "**Disagrees**", "n/a": "—" }
    const rows = g.terms.map((t) => {
      const o = t.original ?? {}
      return `| ${cell(t.en)} | ${cell(t.zh)} | ${mark[o.agrees] ?? cell(o.agrees)} | ${cell(o.summary)} | ${o.example ? "`" + cell(o.example) + "`" : ""} |`
    })
    return ["| en | Glossary | Original | What the original uses | Example |", "|---|---|---|---|---|", ...rows].join("\n")
  },
  decisions: () =>
    (g.decisions ?? [])
      .map((d) => {
        const terms = g.terms.filter((t) => t.decision === d.id).map((t) => t.en)
        return [
          `### ${d.id}. ${d.title}`,
          "",
          `- **Decision:** ${d.ruling}`,
          `- **Reason:** ${d.reason}`,
          ...(d.original ? [`- **Original product:** ${d.original}`] : []),
          ...(terms.length ? [`- **Terms:** ${terms.join(", ")}`] : []),
        ].join("\n")
      })
      .join("\n\n"),
  pending: () =>
    !g.pending.length
      ? "None open."
      : g.pending
      .map((p) =>
        [
          `### ${p.id}. ${p.title}`,
          "",
          `- **Approved table:** ${p.approved}`,
          `- **Original product:** ${p.original}`,
          `- **Case for the original:** ${p.caseOriginal}`,
          `- **Case for the approved table:** ${p.caseApproved}`,
          `- **Recommendation:** ${p.recommendation}`,
        ].join("\n")
      )
      .join("\n\n"),
}

const src = fs.readFileSync(mdPath, "utf8")
let out = src
for (const [name, render] of Object.entries(sections)) {
  const open = `<!-- glossary:${name} -->`
  const close = `<!-- /glossary:${name} -->`
  const re = new RegExp(`${open}[\\s\\S]*?${close}`)
  if (!re.test(out)) throw new Error(`docs/ui-rewrite/glossary.md has no ${open} block`)
  out = out.replace(re, () => `${open}\n${render()}\n${close}`)
}

if (process.argv.includes("--check")) {
  if (out !== src) {
    console.error("docs/ui-rewrite/glossary.md is out of date with content/glossary.json. Run: node scripts/gen-glossary.mjs")
    process.exit(1)
  }
  console.log("glossary.md: in step with glossary.json")
} else {
  fs.writeFileSync(mdPath, out)
  console.log("wrote docs/ui-rewrite/glossary.md")
}

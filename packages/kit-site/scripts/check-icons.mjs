#!/usr/bin/env node
/**
 * Guards DESIGN.md §Iconography in the site's code:
 *
 * 1. No hand-drawn marks. An inline `<svg>` that holds a `<path` in src/examples, src/blocks,
 *    src/site, src/stress, src/cards or src/pages fails, unless its file is listed below as a
 *    non-brand drawing. Brand marks come from Simple Icons through src/site/brand-mark.tsx.
 * 2. `simple-icons` is imported only by that helper, so every mark goes through it (and its
 *    initial fallback for a brand Simple Icons lacks).
 * 3. Kubai icons are the line style (`kubai-icons-react/line`), the one that matches Lucide.
 * 4. The kit stays free of both libraries: packages/kit/src imports neither.
 *
 *   node packages/kit-site/scripts/check-icons.mjs
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const site = path.resolve(here, "..")
const kit = path.resolve(site, "../kit/src")

/** Files allowed to draw inline paths, each with the number of such svgs and why. */
const drawings = {
  "src/site/brand-mark.tsx": [1, "renders the Simple Icons path it is given"],
  "src/examples/icon-set.tsx": [1, "a theme's own plus glyph, the point of the demo"],
  "src/examples/chart-tooltip.tsx": [3, "hand-drawn arrows that annotate the tooltip"],
  "src/site/motion-viz.tsx": [1, "the easing-curve chart"],
}

function walk(dir, exts) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return walk(p, exts)
    return exts.some((x) => e.name.endsWith(x)) ? [p] : []
  })
}

/** The `<svg …>…</svg>` elements in a source file that contain a `<path`. */
function drawnSvgs(src) {
  const found = []
  const re = /<svg\b/g
  let m
  while ((m = re.exec(src))) {
    const end = src.indexOf("</svg>", m.index)
    const body = src.slice(m.index, end === -1 ? undefined : end)
    if (/<path\b/.test(body)) found.push(src.slice(0, m.index).split("\n").length)
  }
  return found
}

const problems = []
const rel = (p, from = site) => path.relative(from, p).split(path.sep).join("/")

const files = ["examples", "blocks", "site", "stress", "cards", "pages"].flatMap((d) =>
  walk(path.join(site, "src", d), [".tsx", ".ts", ".jsx"])
)
for (const file of files) {
  const r = rel(file)
  const src = fs.readFileSync(file, "utf8")
  const lines = drawnSvgs(src)
  const allowed = drawings[r]?.[0] ?? 0
  if (lines.length > allowed)
    problems.push(
      `${r}:${lines.join(",")}: an inline <svg> with a <path> (${lines.length}, allowed ${allowed}). ` +
        "A brand mark comes from brandMark() in src/site/brand-mark.tsx; a UI icon from Lucide or, in PenguinHarness's sidebar, Kubai."
    )
  if (/from\s+["']simple-icons/.test(src) && r !== "src/site/brand-mark.tsx")
    problems.push(`${r}: imports simple-icons directly; use brandMark() from src/site/brand-mark.tsx.`)
  for (const [, spec] of src.matchAll(/from\s+["'](kubai-icons-react[^"']*)["']/g))
    if (spec !== "kubai-icons-react/line")
      problems.push(`${r}: imports ${spec}; PenguinHarness's sidebar uses the line style, kubai-icons-react/line.`)
}
for (const [r, [n]] of Object.entries(drawings)) {
  const file = path.join(site, r)
  const have = fs.existsSync(file) ? drawnSvgs(fs.readFileSync(file, "utf8")).length : 0
  if (have < n) problems.push(`${r}: listed with ${n} drawn svg(s) but has ${have}; lower the count in check-icons.mjs.`)
}

for (const file of walk(kit, [".ts", ".tsx"])) {
  const src = fs.readFileSync(file, "utf8")
  if (/from\s+["'](kubai-icons-react|simple-icons)/.test(src))
    problems.push(`packages/kit/src/${rel(file, kit)}: the kit draws its icons with Lucide only.`)
}

if (problems.length) {
  console.error(`check-icons: ${problems.length} problem(s)\n  ` + problems.join("\n  "))
  process.exit(1)
}
console.log(`check-icons: ${files.length} site files, no hand-drawn marks; kit imports only Lucide`)

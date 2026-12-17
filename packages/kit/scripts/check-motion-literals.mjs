#!/usr/bin/env node
/**
 * Fails when a kit component carries a literal duration or easing curve instead of a token
 * (DESIGN.md §Motion, "No literal timings in components"). Scans src/components/*.tsx and
 * src/styles/style-penguin.css, comments stripped. It rejects:
 *
 *   - Tailwind duration utilities with a number: `duration-200`, `duration-[250ms]`, `duration-[.2s]`
 *     (`duration-0` and token forms such as `duration-(--duration-enter)` are fine);
 *   - a literal curve: `ease-[cubic-bezier(…)]`, `ease-[linear(…)]`, or `cubic-bezier(` / `linear(`
 *     anywhere in a component (the curves live in tokens.css);
 *   - a time in a `transition` or `animation` value: `[transition:opacity_200ms…]`,
 *     `transition: opacity 200ms`, `transitionDuration: "200ms"`, `animation: x 1.2s`;
 *   - a number in a `motion` transition: `duration: 0.2`, `stiffness: 300`, `damping: 30`,
 *     `mass: 1`, `bounce: 0.2`, `visualDuration: 0.3`, `delay: 0.1` (`duration: 0`, the
 *     reduced-motion transition, is allowed). Use a preset from `spring`.
 *
 *   node scripts/check-motion-literals.mjs
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const files = [
  ...fs
    .readdirSync(path.join(root, "src/components"))
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => `src/components/${f}`),
  "src/styles/style-penguin.css",
]

const TIME = String.raw`\d*\.?\d+m?s(?![A-Za-z0-9])`
const rules = [
  { name: "numeric duration utility", re: /(?<![\w-])duration-(?!0\b)\d+\b/g },
  { name: "literal duration utility", re: new RegExp(String.raw`duration-\[[^\]]*?(?<![A-Za-z0-9.-])${TIME}[^\]]*\]`, "g") },
  { name: "literal easing utility", re: /ease-\[(?:cubic-bezier|linear|steps)\(/g },
  { name: "literal curve", re: /(?<![\w-])(?:cubic-bezier|linear)\(\s*-?[\d.]/g },
  {
    name: "time in a transition or animation value",
    re: new RegExp(String.raw`(?:\[|\b)(?:transition|animation)(?:-duration|-delay)?\s*:[^;\]\n"'\`]*?(?<![A-Za-z0-9.-])${TIME}`, "g"),
  },
  {
    name: "time in a transition or animation style prop",
    re: new RegExp(String.raw`\b(?:transition|animation)(?:Duration|Delay)?\s*:\s*["'\`][^"'\`]*?(?<![A-Za-z0-9.-])${TIME}`, "g"),
  },
  {
    name: "number in a motion transition (use a `spring` preset)",
    tsxOnly: true,
    re: /\b(?:duration|stiffness|damping|mass|bounce|visualDuration|restDelta|restSpeed|delay)\s*:\s*(?!0(?![\d.]))\d*\.?\d+\b/g,
  },
]

/** Blanks out comments, keeping line numbers. */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, pre) => pre + " ".repeat(m.length - pre.length))
}

const found = []
for (const rel of files) {
  const src = stripComments(fs.readFileSync(path.join(root, rel), "utf8"))
  for (const rule of rules) {
    if (rule.tsxOnly && !rel.endsWith(".tsx")) continue
    for (const m of src.matchAll(rule.re)) {
      const line = src.slice(0, m.index).split("\n").length
      found.push(`${rel}:${line}: ${rule.name}: ${m[0].slice(0, 80)}`)
    }
  }
}

if (found.length) {
  console.error(found.join("\n"))
  console.error(`\n${found.length} literal timing(s). Use a token from tokens.css (DESIGN.md §Motion) or a \`spring\` preset.`)
  process.exit(1)
}
console.log(`motion literals: none in ${files.length} files`)

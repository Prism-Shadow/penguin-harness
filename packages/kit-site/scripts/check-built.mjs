#!/usr/bin/env node
/**
 * Reads the built site (`dist/`, or the folder given) for what only a build can get wrong:
 *
 * - Durations. The build writes `223ms` as `.223s`; /design/motion reads them from the page's styles,
 *   so every one is read here with the site's own `toMs` and compared with the kit's token.
 * - The first script. A page's text and demos are loaded when it is opened; one eager import of them
 *   puts the whole site into the script every visit waits for.
 * - Internal notes: no file says who asked for a rule or which review it came from (lib/internal-notes.mjs).
 */
import fs from "node:fs"
import path from "node:path"
import { gzipSync } from "node:zlib"

import { toMs } from "../src/site/durations.ts"
import { internalNotes } from "./lib/internal-notes.mjs"

const site = path.resolve(import.meta.dirname, "..")
const dist = path.resolve(process.argv[2] ?? path.join(site, "dist"))
/** The first script, gzipped. Raise it only for something every page draws. */
const FIRST_KIB = 440

const problems = []
const html = fs.readFileSync(path.join(dist, "index.html"), "utf8")
const linked = (pattern) => [...html.matchAll(pattern)].map((m) => path.join(dist, m[1].replace(/^.*\/assets\//, "assets/")))

const durations = (css) => new Map([...css.matchAll(/(--duration-[\w-]+)\s*:\s*([\d.]+m?s)\b/g)].map((m) => [m[1], toMs(m[2])]))
const wanted = durations(fs.readFileSync(path.join(site, "../kit/src/styles/tokens.css"), "utf8"))
const built = durations(linked(/<link[^>]+href="([^"]+\.css)"/g).map((file) => fs.readFileSync(file, "utf8")).join("\n"))
if (!wanted.size) problems.push("tokens.css: no --duration- token found")
for (const [name, ms] of wanted) {
  if (!built.has(name)) problems.push(`${name} is not in the built CSS`)
  else if (Math.abs(built.get(name) - ms) > 0.5) problems.push(`${name} is ${ms}ms in the kit and reads as ${built.get(name)}ms in the built CSS`)
}

const first = linked(/<(?:script|link)[^>]+(?:src|href)="([^"]+\.js)"/g).reduce((sum, file) => sum + gzipSync(fs.readFileSync(file)).length, 0) / 1024
if (first > FIRST_KIB) problems.push(`the first scripts are ${first.toFixed(0)} KiB gzipped, over ${FIRST_KIB}: load what one page needs with that page (src/site/routes.tsx)`)

const texts = fs.readdirSync(dist, { recursive: true }).filter((file) => /\.(?:md|txt|html|js)$/.test(file))
for (const file of texts) {
  for (const note of internalNotes(fs.readFileSync(path.join(dist, file), "utf8"))) problems.push(`${file} publishes an internal note: “${note}”`)
}

if (problems.length) {
  console.error(problems.map((p) => `- ${p}`).join("\n"))
  process.exit(1)
}
console.log(`Built site: ${wanted.size} durations read right, ${first.toFixed(0)} KiB of first scripts (gzipped), no internal note in ${texts.length} files.`)

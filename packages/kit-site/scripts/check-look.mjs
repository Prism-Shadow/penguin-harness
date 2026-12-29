#!/usr/bin/env node
/**
 * The site shows the kit as the product shows it, and on request as it is with no theme. Both looks
 * are held to their source here: every token (colours, spacing, corners, faces, shadows, timing) and
 * every utility the kit uses, in light and dark, in English and Chinese.
 *
 *   product   the site's page        against   the Web App's page (packages/web: index.html, src/styles.css)
 *   kit       the site with ?look=kit   against   a page with Tailwind and the kit's sheet alone
 *
 *   node scripts/check-look.mjs
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { cascade, firstPaint, follow, readSheet } from "./lib/look.mjs"

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const web = path.resolve(site, "../web")
const kit = path.resolve(site, "../kit")

const bare = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kit-look-")), "kit.css")
fs.writeFileSync(bare, ["node_modules/tailwindcss/index.css", "src/styles/index.css", "src/styles/fonts.css"].map((f) => `@import ${JSON.stringify(path.join(kit, f))};\n`).join(""))
const [siteSheet, webSheet, kitSheet] = await Promise.all([path.join(site, "src/app.css"), path.join(web, "src/styles.css"), bare].map(readSheet))
fs.rmSync(path.dirname(bare), { recursive: true })

/**
 * A name the site does not set counts when something in its sheet reads it. The measures of the app's
 * own window do not: the site has no such window, and the kit's parts have a value of their own for them.
 */
const names = (text) => text.match(/--[\w-]+/g) ?? []
const readHere = new Set(siteSheet.rules.flatMap((r) => r.declarations.flatMap(([, value]) => names(value))))
for (const sheet of ["window-chrome", "window-row"])
  for (const name of names(fs.readFileSync(path.join(web, `src/${sheet}.css`), "utf8"))) readHere.delete(name)
/** What the page itself gives the text and boxes in it; its height is each page's own matter. */
const LOOK = /^(color|background|font|line-height|letter-spacing|text|scrollbar|outline|border|-webkit-font|-moz-osx)/

/** Everything one look gives: the root's and the body's properties, and each class's rule. */
function lookOf(sheet, root) {
  const variables = cascade(sheet, root)
  const values = new Map([["root font size", { value: root.fontSize }]])
  const read = (prefix, properties) => {
    for (const [name, value] of properties) if (name.startsWith("--") || prefix.startsWith(".") || LOOK.test(name)) values.set(prefix + name, { value: follow(value, variables), written: value })
  }
  read("", [...variables].filter(([name]) => name.startsWith("--")))
  read("html ", [...variables].filter(([name]) => !name.startsWith("--")))
  for (const type of ["body", "code"]) read(`${type} `, cascade(sheet, { type, classes: [], attributes: {}, lang: root.lang }))
  for (const { selector, declarations } of sheet.rules) {
    if (/^\.(\\.|[\w-])+$/.test(selector)) read(`${selector} `, declarations)
  }
  return values
}

const problems = new Map()
/** Differences that only follow from another one: written alike on both sides. */
const following = new Set()
const problem = (line, where) => problems.set(line, (problems.get(line) ?? new Set()).add(where))
function compare(look, source, ours, theirs, where) {
  for (const [name, wanted] of theirs) {
    const has = ours.get(name)
    if (has?.value === wanted.value) continue
    // A class only one of the two pages uses is no difference.
    if (has === undefined && (name.startsWith(".") || (/^(\w+ )?--/.test(name) && !readHere.has(name.split(" ").at(-1))))) continue
    if (has?.written !== undefined && has.written === wanted.written) following.add(`${look} ${name}`)
    else problem(`${look}: ${name} is ${has?.value ?? "not set"} on the site, ${wanted.value} in ${source}`, where)
  }
}

let compared = 0
for (const dark of [false, true]) {
  for (const lang of ["en", "zh-CN"]) {
    const where = `${dark ? "dark" : "light"} ${lang}`
    const app = firstPaint(path.join(web, "index.html"), { dark, lang })
    if (!app.attributes["data-theme"]) throw new Error("check-look: the Web App's page names no theme before its first paint; scripts/lib/look.mjs reads it wrong")
    const product = lookOf(webSheet, app)
    compare("product", "the Web App", lookOf(siteSheet, firstPaint(path.join(site, "index.html"), { dark, lang })), product, where)
    const plain = lookOf(kitSheet, { type: "html", classes: dark ? ["dark"] : [], attributes: {}, lang, fontSize: "16px" })
    compare("kit", "the kit's own sheet", lookOf(siteSheet, firstPaint(path.join(site, "index.html"), { dark, lang, query: "?look=kit" })), plain, where)
    compared += product.size + plain.size
    // A face the product names has to come with its files.
    for (const token of ["--font-sans", "--font-heading", "--font-mono"]) {
      for (const family of new Set(webSheet.fonts.map((f) => f.family))) {
        if (!product.get(token)?.value.includes(family)) continue
        const files = (sheet) => sheet.fonts.filter((f) => f.family === family).map((f) => f.key).sort().join("\n")
        if (files(siteSheet) !== files(webSheet)) problem(`product: the site does not load all files of ${family}, which ${token} names in the Web App`, where)
      }
    }
  }
}

if (problems.size || following.size) {
  console.error("check-look: the site no longer looks like what it shows. Load the look in src/app.css and index.html as its source does; copy no value.\n")
  for (const [line, where] of [...problems].slice(0, 40)) console.error(`  ${line}${where.size === 4 ? "" : ` (${[...where].join(", ")})`}`)
  if (problems.size > 40) console.error(`  … and ${problems.size - 40} more`)
  if (following.size) console.error(`\n  ${following.size} more values differ because of these.`)
  process.exit(1)
}
console.log(`check-look: the site has the product's look and the kit's own, ${compared} values compared`)

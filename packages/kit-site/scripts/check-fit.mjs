#!/usr/bin/env node
/**
 * Fails when an example of the site doesn't fit where it stands: every component, pattern, design, chart
 * and docs page, every block and every example in a frame of its own, in both languages, from a phone to
 * a wide window. The windows between the usual ones matter most: beside the sidebar a tablet leaves an
 * example less room than a phone does, while `sm:` and `md:` already hold.
 *
 *   node packages/kit-site/scripts/check-fit.mjs [--base http://localhost:7390] [--only board,button]
 *        [--widths 360,768] [--langs zh,en] [--jobs 6] [--json file]
 *
 * Without --base it serves the site itself. It looks at what is drawn, line of text by line of text and
 * control by control:
 *
 * - `cut`: hidden by a box that doesn't scroll, so nobody can reach it.
 * - `out`: past the edge of the box it stands in (one with a border or a fill), or of its frame.
 * - `over`: on another text or control of the same layer.
 * - `page`: the page itself can be moved sideways.
 * - `empty`: the page drew nothing within a minute and a half (a cold server on a busy machine is slow).
 *
 * All pages take some three minutes, so this is for the nightly and for a change to the frame, not for
 * `pnpm test`; `--only` looks at a few pages in seconds.
 *
 * A label that ends in an ellipsis is no finding: that is the rule for one-line labels (DESIGN.md §Long
 * content). In the "Don't" of a pair the fault is the lesson, so only what leaves the box counts.
 */
import fs from "node:fs"
import path from "node:path"

import { chromium } from "@playwright/test"

const site = path.resolve(import.meta.dirname, "..")
const args = {}
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, "")] = process.argv[i + 1]
const list = (value, all) => (value ? value.split(",") : all)
const widths = list(args.widths, ["1440", "1100", "900", "834", "800", "768", "520", "390", "360"]).map(Number)
const langs = list(args.langs, ["en", "zh"])
const jobs = Number(args.jobs ?? 6)

/** Meant to be so, each with its reason: `<page> <example>: <kind> <start of the text>`. */
const MEANT = [
  // The rail is half outside the sidebar, so its edge can be caught from either side.
  "/view/sidebar-demo : cut Toggle sidebar",
  "/view/sidebar-demo : cut 展开或收起侧边栏",
  // A picture of a window that scrolls: a line of its conversation goes on past the edge.
  "/patterns/streaming-output streaming-output: cut ",
  "/patterns/streaming-output streaming-reading-jump: cut ",
]

const names = (dir, end) => fs.readdirSync(path.join(site, "src", dir)).filter((f) => f.endsWith(end) && !f.endsWith(`.zh${end}`)).map((f) => f.slice(0, -end.length))
const under = (at, all) => all.map((n) => (n === "index" ? at : `${at}/${n}`))
const charts = [...new Set(names("charts", ".tsx").map((n) => n.split("-")[0]))]
const pages = [
  "/",
  ...under("/docs", names("content/docs", ".mdx")),
  "/docs/components",
  ...under("/docs/components", names("content/components", ".mdx")),
  "/patterns",
  ...under("/patterns", names("content/patterns", ".mdx")),
  ...under("/design", [...names("content/design", ".mdx"), "tokens"]),
  ...under("/charts", charts),
  "/blocks",
  ...under("/view/blocks", names("blocks", ".tsx").filter((n) => n !== "demo-data")),
  // These stand on their page in a window of their own (component-preview.tsx, isBlockExample).
  ...under("/view", names("examples", ".tsx").filter((n) => /^(sidebar|app-shell)-/.test(n))),
].filter((page) => !args.only || args.only.split(",").some((part) => page.includes(part)))

/** Runs in the page: what doesn't fit in it now. */
function look() {
  const root = document.getElementById("site-page") ?? document.body
  const found = []
  const say = (kind, text, by, at) => {
    const box = at.closest("[data-preview], [data-hero], [data-chart], [data-kind]")
    found.push({ kind, text: text.trim().replace(/\s+/g, " ").slice(0, 40), by: Math.round(by), in: box ? (box.dataset.preview ?? box.dataset.hero ?? box.dataset.chart ?? box.dataset.example ?? box.dataset.kind ?? "") : "" })
    return true
  }
  const scroller = document.getElementById("site-page") ?? document.scrollingElement
  if (scroller.scrollWidth > scroller.clientWidth + 1) say("page", "", scroller.scrollWidth - scroller.clientWidth, root)

  const styles = new Map()
  const styleOf = (el) => styles.get(el) ?? (styles.set(el, getComputedStyle(el)), styles.get(el))
  const boxes = new Map()
  const boxOf = (el) => boxes.get(el) ?? (boxes.set(el, el.getBoundingClientRect()), boxes.get(el))
  const clear = (color) => color === "transparent" || /[,/]\s*0(\.0+)?\)$/.test(color)
  /** A box that one sees: with an edge all round or a fill. */
  const seen = (el) => {
    const s = styleOf(el)
    if (s.display === "inline" || s.display === "contents") return false
    const edge = parseFloat(s.borderLeftWidth) > 0 && parseFloat(s.borderRightWidth) > 0 && !clear(s.borderLeftColor)
    return edge || !clear(s.backgroundColor)
  }

  const things = []
  const add = (el, rect, text, control) => {
    if (rect.width < 3 || rect.height < 3) return
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return
    if (el.closest(".sr-only, .kit-code, .kit-code-plain, .katex, [data-slot=carousel-content], [inert][aria-hidden]") || (el.ariaHidden === "true" && control)) return
    things.push({ el, rect, text, control })
  }
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n; (n = walk.nextNode()); ) {
    if (!n.data.trim() || !n.parentElement || /^(STYLE|SCRIPT|TITLE|OPTION)$/.test(n.parentElement.tagName)) continue
    const range = document.createRange()
    range.selectNodeContents(n)
    for (const rect of range.getClientRects()) add(n.parentElement, rect, n.data, false)
  }
  for (const el of root.querySelectorAll("button, input, select, textarea, [role=checkbox], [role=switch], [role=radio], [role=slider]"))
    add(el, el.getBoundingClientRect(), el.getAttribute("aria-label") || el.textContent || el.placeholder || el.tagName, true)

  for (const thing of things) {
    let { left, right, top, bottom } = thing.rect
    const text = thing.text
    const dont = thing.el.closest('[data-kind="dont"]')
    // A line's box is higher than its letters.
    if (!thing.control) [top, bottom] = [top + (bottom - top) * 0.2, bottom - (bottom - top) * 0.2]
    let free = false
    let told = false
    for (let a = thing.control ? thing.el.parentElement : thing.el; a && a !== root; a = a.parentElement) {
      const s = styleOf(a)
      if (s.display === "contents" || s.display === "inline") continue
      const b = boxOf(a)
      const frame = a.matches(".kit-preview-stage, [data-kind] > div[lang], [data-hero]")
      const past = Math.max(right - b.right, b.left - left)
      const low = Math.max(bottom - b.bottom, b.top - top)
      const sideways = s.overflowX !== "visible"
      const scrolls = /auto|scroll/.test(s.overflowX) && a.scrollWidth > a.clientWidth + 1
      if (!told && !scrolls && past > 2) {
        // In a "Don't" only the box itself counts: what is wrong inside it is the lesson.
        if (sideways && s.textOverflow !== "ellipsis" && !dont && b.width > 2) told = say("cut", text, past, thing.el)
        else if (!sideways && (frame || (!free && !dont && seen(a)))) told = say("out", text, past, thing.el)
      }
      // A line that is cut through its letters. One that is hidden whole is in a box that opens or is clamped.
      if (!told && !dont && !thing.control && s.overflowY === "hidden" && low > 3 && low < bottom - top - 3 && s.webkitLineClamp === "none" && !/auto|scroll/.test(s.overflowX))
        told = say("cut", text, low, thing.el)
      if (sideways) [left, right] = [Math.max(left, b.left), Math.min(right, b.right)]
      if (s.overflowY !== "visible") [top, bottom] = [Math.max(top, b.top), Math.min(bottom, b.bottom)]
      if (right - left < 1 || bottom - top < 1) break
      if (s.position === "fixed") break
      if (s.position === "absolute") free = true
    }
    if (right - left > 1 && bottom - top > 1) thing.shown = { left, right, top, bottom }
  }

  /**
   * The layer a thing is drawn in: a menu lies over a page on purpose, two lines of one layer don't. A
   * drawn dialog stands in the flow, so a positioned box with a fill is a layer too; a button is not.
   */
  const layer = (el) => {
    for (let a = el; a && a !== root; a = a.parentElement) {
      const s = styleOf(a)
      if (/absolute|fixed|sticky/.test(s.position) || s.transform !== "none" || s.translate !== "none") return a
      if (s.position === "relative" && !clear(s.backgroundColor) && !a.matches("button, input, textarea, a")) return a
    }
    return root
  }
  const byLayer = Map.groupBy(things.filter((t) => t.shown), (t) => layer(t.el))
  for (const group of byLayer.values()) {
    group.sort((a, b) => a.shown.top - b.shown.top)
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length && group[j].shown.top < group[i].shown.bottom - 4; j++) {
        const [a, b] = [group[i], group[j]]
        if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el) || (a.control && b.control && a.el.closest("label") === b.el)) continue
        const wide = Math.min(a.shown.right, b.shown.right) - Math.max(a.shown.left, b.shown.left)
        const high = Math.min(a.shown.bottom, b.shown.bottom) - Math.max(a.shown.top, b.shown.top)
        if (wide > 3 && high > 4) say("over", `${a.text.trim().slice(0, 18)} / ${b.text.trim().slice(0, 18)}`, wide, a.el)
      }
  }
  return found
}

let base = args.base
let server
if (!base) {
  const { createServer } = await import("vite")
  server = await createServer({ root: site, configFile: path.join(site, "vite.config.ts"), logLevel: "error", server: { port: 0, strictPort: false } })
  await server.listen()
  base = `http://localhost:${server.httpServer.address().port}`
}
const browser = await chromium.launch()
const found = new Map()
const queue = langs.flatMap((lang) => pages.map((page) => ({ lang, page })))
const add = (page, lang, width, hit) => {
  if (MEANT.some((m) => `${page} ${hit.in}: ${hit.kind} ${hit.text}`.startsWith(m))) return
  // One line for a fault, however many words it touches: the one that is furthest out names it.
  const key = `${page} ${lang} ${hit.kind} ${hit.in || hit.text}`
  const was = found.get(key) ?? { page, lang, ...hit, widths: [] }
  if (!was.widths.includes(width)) was.widths.push(width)
  if (hit.by > was.by) Object.assign(was, { by: hit.by, text: hit.text })
  found.set(key, was)
}
/** One page at every width. Its findings count only once it is through, so a second try counts none twice. */
async function visit(tab, { lang, page }) {
  const hits = []
  await tab.setViewportSize({ width: widths[0], height: 1000 })
  await tab.goto(`${base}${page}?lang=${lang}&mode=light`, { waitUntil: "load", timeout: 90_000 })
  const drawn = await tab
    .waitForFunction(() => (document.getElementById("site-page") ?? document.getElementById("root"))?.innerText.trim() && document.getElementById("root").style.visibility !== "hidden", null, { timeout: 90_000 })
    .catch(() => null)
  if (!drawn) return add(page, lang, widths[0], { kind: "empty", text: "", by: 0, in: "" })
  await tab.evaluate(() => document.fonts.ready.then(() => new Promise((done) => setTimeout(done, 250))))
  for (const width of widths) {
    await tab.setViewportSize({ width, height: 1000 })
    await tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 60)))))
    for (const hit of await tab.evaluate(look)) hits.push([width, hit])
  }
  for (const [width, hit] of hits) add(page, lang, width, hit)
}
await Promise.all(
  Array.from({ length: jobs }, async () => {
    const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: widths[0], height: 1000 } })
    const tab = await context.newPage()
    for (let job; (job = queue.shift()); ) {
      // Vite reloads a page when it meets a package it has not bundled yet: look again, once.
      await visit(tab, job).catch(() => visit(tab, job))
    }
    await context.close()
  })
)
await browser.close()
await server?.close()

const all = [...found.values()].sort((a, b) => a.page.localeCompare(b.page) || a.in.localeCompare(b.in))
if (args.json) fs.writeFileSync(args.json, JSON.stringify(all, null, 1))
for (const f of all) console.log(`${f.page} [${f.lang}] ${f.in ? `${f.in}: ` : ""}${f.kind} “${f.text}” by ${f.by}px at ${f.widths.join(", ")}`)
if (all.length) {
  console.error(`${all.length} places don't fit. An example wraps or stacks by its own room; what is wide by nature scrolls sideways in its frame (scroll on ComponentPreview).`)
  process.exit(1)
}
console.log(`${pages.length} pages fit in ${langs.length} languages at ${widths.length} widths.`)

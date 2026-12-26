import { readdirSync, readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Badge, badgeVariants } from "../src/components/badge"

// An empty Badge must render: shadcn/ui's status dot is `<Badge className="size-2 rounded-full p-0" />`.
// `empty:hidden` was added to the kit twice (R2-api-013, R4-api-001) and broke that dot both times.
// Hide an empty badge where it is used (render it only when it has text), never in the kit.
//
// jsdom has no layout and cannot read the kit's Tailwind source, so this is a source check. It
// fails on any `empty:` variant (empty:hidden, empty:sr-only, empty:invisible, empty:opacity-0,
// empty:w-0 …) or `[&:empty]` / `data-empty:` on the badge, and on any CSS selector in
// src/styles that names a badge and `:empty`, however it is wrapped (:where, :is, :not).
const emptyVariant = /(^|[\s:])(empty:|\[&:empty\]|data-empty:|\[&:where\(:empty\)\]|\[&:is\(:empty\)\])/
const hiddenAlone = /(^|\s)(hidden|sr-only|invisible)(\s|$)/
const badgeHook = /pk-badge|data-slot=["']?badge|data-slot="badge"/

const styles = new URL("../src/styles/", import.meta.url)
const sheets = readdirSync(styles)
  .filter((f) => f.endsWith(".css"))
  .map((f) => ({ file: f, css: readFileSync(new URL(f, styles), "utf8").replace(/\/\*[\s\S]*?\*\//g, "") }))

/** Every rule as { selector, body }, nested rules flattened (selectors are not joined). */
function rules(css: string) {
  const out: { selector: string; body: string }[] = []
  const stack: { selector: string; start: number }[] = []
  let last = 0
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{") {
      stack.push({ selector: css.slice(last, i).split(/[;}]/).pop()!.trim(), start: i + 1 })
      last = i + 1
    } else if (css[i] === "}") {
      const open = stack.pop()
      if (open) out.push({ selector: open.selector, body: css.slice(open.start, i) })
      last = i + 1
    } else if (css[i] === ";") {
      last = i + 1
    }
  }
  return out
}

describe("Badge", () => {
  it("does not hide itself when empty (the status dot)", () => {
    expect(badgeVariants()).not.toMatch(emptyVariant)
    for (const variant of ["default", "secondary", "destructive", "success", "warning", "info", "outline", "ghost", "link"] as const)
      expect(badgeVariants({ variant })).not.toMatch(emptyVariant)
    const html = renderToStaticMarkup(<Badge className="size-2 rounded-full p-0" />)
    const className = /class="([^"]*)"/.exec(html)?.[1] ?? ""
    expect(className).toContain("size-2")
    expect(className).not.toMatch(emptyVariant)
    expect(className).not.toMatch(hiddenAlone)
  })

  it("has no :empty rule for the badge in any stylesheet", () => {
    const all = sheets.flatMap(({ file, css }) => rules(css).map((r) => ({ file, ...r })))
    const badgeRules = all.filter((r) => badgeHook.test(r.selector))
    expect(badgeRules.length).toBeGreaterThan(0)
    for (const r of badgeRules) {
      expect(`${r.file}: ${r.selector}`).not.toMatch(/:empty/)
      expect(`${r.file}: ${r.selector} { ${r.body} }`).not.toMatch(emptyVariant)
    }
    // A selector that targets the badge from outside (`[data-slot=badge]:empty`, `:is(.pk-badge):empty`).
    for (const { file, css } of sheets)
      for (const m of css.matchAll(/[^{};]*:empty[^{};]*\{/g))
        expect(`${file}: ${m[0]}`).not.toMatch(badgeHook)
  })

  it("would catch the ways the dot has been hidden before", () => {
    for (const planted of ["empty:hidden", "empty:sr-only", "empty:invisible", "empty:opacity-0", "empty:w-0", "[&:empty]:hidden", "data-empty:hidden"])
      expect(`h-5 ${planted} px-2`).toMatch(emptyVariant)
    const planted = [
      ".pk-badge:empty { display: none }",
      "[data-slot=badge]:empty { display: none }",
      ".pk-badge:where(:empty) { display: none }",
      ".pk-badge:is(:empty) { display: none }",
    ]
    for (const css of planted) {
      const [r] = rules(css)
      expect(badgeHook.test(r.selector) && /:empty/.test(r.selector)).toBe(true)
    }
    const [nested] = rules(".pk-badge { @apply h-5 empty:sr-only; }")
    expect(nested.body).toMatch(emptyVariant)
  })
})

it("a large badge rounds the button at its end, and leaves one before it alone", () => {
  const classes = badgeVariants({ size: "lg" }).split(" ")
  expect(classes).toContain("[&>button:last-child]:rounded-full")
  expect(classes.filter((c) => /\[&?>button\]/.test(c))).toEqual([])
})

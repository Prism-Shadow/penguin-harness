import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Badge, badgeVariants } from "../src/components/badge"

// An empty Badge must render: shadcn/ui's status dot is `<Badge className="size-2 rounded-full p-0" />`.
// `empty:hidden` was added to the kit twice (R2-api-013, R4-api-001) and broke that dot both times.
// Hide an empty badge where it is used (render it only when it has text), never in the kit.
const hidesWhenEmpty = /(^|[\s:])(empty:)?hidden(\s|$)|:empty/

describe("Badge", () => {
  it("does not hide itself when empty (the status dot)", () => {
    expect(badgeVariants()).not.toMatch(hidesWhenEmpty)
    const html = renderToStaticMarkup(<Badge className="size-2 rounded-full p-0" />)
    const className = /class="([^"]*)"/.exec(html)?.[1] ?? ""
    expect(className).toContain("size-2")
    expect(className).not.toMatch(hidesWhenEmpty)
  })

  it("has no :empty rule in the stylesheet", () => {
    const css = readFileSync(new URL("../src/styles/style-penguin.css", import.meta.url), "utf8")
    const rules = css.match(/\.pk-badge[\w-]*\s*\{[^}]*\}/g) ?? []
    expect(rules.length).toBeGreaterThan(0)
    for (const rule of rules) expect(rule).not.toMatch(/empty|(^|\s)hidden(\s|;)/)
    expect(css).not.toMatch(/\.pk-badge[\w-]*:empty/)
  })
})

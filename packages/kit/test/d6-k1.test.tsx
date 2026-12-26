// Sidebar top-edge fade from review round d6 (package K1).
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const source = (file: string) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8")

const css = source("../src/styles/style-penguin.css")
const rule = (selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const match = css.match(new RegExp(`\\n\\s*${escaped}\\s*\\{([^}]*)\\}`))
  return match?.[1] ?? null
}

describe("SidebarContent scroll fade (d6 K1-01, d5 K1-06)", () => {
  it("fades both edges by default, so a row scrolled under the header is not cut", () => {
    const base = rule(".pk-sidebar-content")
    expect(base).not.toBeNull()
    // The utility is applied once for every scroller (MARK: Scroll edges), not in the recipe.
    expect(css).toMatch(/:is\([^)]*\.pk-sidebar-content[^)]*\) \{\n\s*@apply scroll-fade-y;/)
    expect(base).toContain("no-scrollbar")
    expect(base).not.toContain("--scroll-fade-t-size")
  })

  it("keeps the top edge solid only when the list holds sticky heads", () => {
    const guarded = rule(".pk-sidebar-content:has(.sticky)")
    expect(guarded).not.toBeNull()
    expect(guarded).toMatch(/--scroll-fade-t-size:\s*0px/)
    // The bottom fade (d5 K1-06) is never switched off by the guard.
    expect(guarded).not.toContain("--scroll-fade-b-size")
  })
})

describe("The shared scroll fade lists", () => {
  // The utility's nested rules compile to `:is(<the whole list>):focus-visible`, which weighs as much
  // as the heaviest selector. One `[data-wrap]` in the list made a dialog body's focus rule outrank
  // its own "nothing overflows, no fade".
  it.each(["x", "y"])("scroll-fade-%s: every selector weighs one class", (axis) => {
    const list = css.match(new RegExp(`\\n((?: {2}[.:][^\\n]*\\n)+) {4}@apply scroll-fade-${axis};`))?.[1]
    const selectors = list!
      .replace(/:where\((?:[^()]|\([^()]*\))*\)/g, "")
      .replace(/:is\(|\)|\{/g, "")
      .split(",")
      .map((selector) => selector.trim())
    expect(selectors).toContain(".pk-code-block-content")
    for (const selector of selectors) expect(selector).toMatch(/^\.[\w-]+( \*)?$/)
  })
})

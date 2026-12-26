import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { Separator } from "../src/components/separator"
import { SidebarSeparator } from "../src/components/sidebar"

// DESIGN.md §Elevation, level 1: a card's edge is `ring-1 ring-foreground/10`, with no border and
// no shadow. EntityCard shipped with `shadow-sm` and no ring (R1-b-006).
const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

function rule(selector: string) {
  const m = css.match(new RegExp(`\\n\\s*\\${selector} \\{\\n\\s*@apply ([^;]+);`))
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1]!.split(/\s+/)
}

describe("card elevation", () => {
  // Both share one surface rule (d8 K1 budget); each keeps its own recipe without a shadow.
  it("gives .pk-card and .pk-entity-card the ring in one surface rule", () => {
    const classes = rule(".pk-card, .pk-entity-card")
    expect(classes).toContain("ring-1")
    expect(classes).toContain("ring-foreground/10")
    expect(classes.filter((c) => /^shadow/.test(c))).toEqual([])
  })

  it.each([".pk-card", ".pk-entity-card"])("%s has no shadow", (selector) => {
    expect(rule(selector).filter((c) => /^shadow/.test(c))).toEqual([])
  })
})

// WCAG 1.4.11: a file icon is a graphic that has to reach 3:1. chart-2, chart-3 and chart-5 miss
// it in light or dark (R1-b-008), and a kind takes no step of a ramp: the colours for kinds all
// reach it.
describe("file icon colours", () => {
  it("come from the palette for kinds", () => {
    const classes = rule(".pk-file-icon-variant-color").join(" ")
    expect(classes).toMatch(/text-kind-\d/)
    expect(classes).not.toContain("text-chart-")
  })
})

// V3R4-ca4-005: text-pretty still left 「模型。」 alone on the last line of a Chinese alert
// description. Balanced lines leave no orphan.
describe("alert description wrapping", () => {
  it("balances its lines", () => {
    const classes = rule(".pk-alert-description")
    expect(classes).toContain("text-balance")
    expect(classes).not.toContain("text-pretty")
  })
})

// V3R6-cc-004: QuestionnaireChoiceDescription split 「什/么。」 at 390. Every multi-line
// description wraps with text-pretty (DESIGN.md §Long content).
describe("description wrapping", () => {
  it.each([".pk-questionnaire-choice-description", ".pk-floating-panel-description"])("%s wraps pretty", (selector) => {
    const list = css.match(/:is\(([^)]*)\) \{\n\s*@apply text-pretty;/)?.[1] ?? ""
    expect(list.split(/,\s*/)).toContain(selector)
  })
})

const style = (name: string) => readFileSync(fileURLToPath(new URL(`../src/styles/${name}`, import.meta.url)), "utf8")

// DESIGN.md §Theme packs: a pack restyles surfaces, text, radius, shadows and fonts, never the
// focus ring, the modal scrim or the chart ramp. The bridge once mapped all three onto the pack
// (d1 K1-01): the ring became the primary colour, the scrim hid the page, charts drew in gold.
describe("theme-pack bridge", () => {
  const declared = [...style("theme-pack.css").matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((m) => m[1])

  const kinds = [1, 2, 3, 4, 5, 6, 7].map((n) => `--kind-${n}`)
  it.each(["--ring", "--sidebar-ring", "--overlay", "--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5", ...kinds])(
    "does not map %s",
    (token) => {
      expect(declared).not.toContain(token)
    }
  )

  // Status is drawn as text, an icon or an edge: the text-grade tone, not the fill-grade one,
  // which in a dark pack is 2.9:1 on the card (d1 K1-03).
  it("takes the pack's text-grade tone for destructive", () => {
    expect(style("theme-pack.css")).toMatch(/--destructive:\s*var\(--ui-tone-danger-fg\)/)
  })

  it("rules the sidebar with its own ink over a desktop window's material", () => {
    // An opaque grey lands on whatever the desktop makes of the column, and can match it.
    const css = style("theme-pack.css")
    const vibrant = css.slice(css.indexOf(":root[data-theme][data-vibrancy] {"))
    expect(vibrant.slice(0, vibrant.indexOf("}"))).toMatch(
      /--sidebar-border:\s*color-mix\(in srgb, var\(--sidebar-foreground\) \d+%, transparent\)/,
    )
  })

  it("draws the sidebar's separator in that ink, not in the page's border colour", () => {
    const { className } = SidebarSeparator({}).props as { className: string }
    const drawn = Separator({ className }).props as { className: string }
    expect(drawn.className.split(" ")).toContain("bg-sidebar-border")
    expect(drawn.className.split(" ")).not.toContain("bg-border")
  })
})

// DESIGN.md §Long content: the scroll hint is a fade into the surface and nothing else. Its ink
// band read as a grey bar in light and a black slab in dark (d1 K1-02).
describe("scroll hint", () => {
  const block = style("base.css").match(/@utility scroll-hint-b \{[\s\S]*?\n\}/)?.[0] ?? ""

  it("draws no ink band", () => {
    expect(block).not.toBe("")
    expect(block).not.toMatch(/shadow-soft|scroll-hint-ink/)
  })

  it("covers the padding beyond the sticky box with the surface colour", () => {
    expect(block).toMatch(/box-shadow:\s*0 var\(--pk-sh-cover\) 0 var\(--pk-sh-cover\) var\(--pk-sh-surface\)/)
  })
})

// DESIGN.md §Color: neutrals are achromatic. The lightbox scrim and caption carried a navy cast
// and let the page read through (d1 K1-04).
describe("lightbox tokens", () => {
  it.each(["--lightbox-scrim", "--lightbox-ink"])("%s has no chroma", (token) => {
    const value = style("tokens.css").match(new RegExp(`${token}:\\s*oklch\\(([^)]+)\\)`))?.[1] ?? ""
    expect(value.split(/\s+/)[1]).toBe("0")
  })
})

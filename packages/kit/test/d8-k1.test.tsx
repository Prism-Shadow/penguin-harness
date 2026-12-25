import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8")
const css = read("../src/styles/style-penguin.css")
const chart = read("../src/components/chart.tsx")

function rule(selector: string) {
  const at = css.indexOf(`\n  ${selector} {`)
  if (at < 0) throw new Error(`no rule for ${selector}`)
  return css.slice(at, css.indexOf("\n  }", at))
}

describe("chart axis ticks (d8 K1-01)", () => {
  it("paints Recharts 3 tick values (cartesian and polar) with the muted ink", () => {
    expect(chart).toContain("[&_[class*='-axis-tick-value']]:fill-muted-foreground")
    expect(chart).not.toContain("recharts-cartesian-axis-tick_text")
  })

  it("keeps the live grid, cursor and sector selectors", () => {
    for (const s of ["[&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50", "[&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted", "[&_.recharts-sector[stroke='#fff']]:stroke-transparent"]) {
      expect(chart).toContain(s)
    }
  })
})

describe("muted shapes on a hovered EntityCard (d8 K1-02, DN)", () => {
  it("lays the card's hover wash over the icon tile and secondary badges, under hover: hover", () => {
    expect(css).toMatch(
      // `--pk-wash` is set on a card with a stretched title alone (below).
      /@media \(hover: hover\) \{\n\s*\.pk-entity-card:hover:not\(:active\) :is\(\.pk-entity-card-media-variant-icon, \.pk-badge-variant-secondary\) \{\n\s*--tw-inset-shadow: inset 0 0 0 100vmax var\(--pk-wash, transparent\);/
    )
  })

  it("keeps the card's own hover wash and the tile's base fill", () => {
    // The wash is an inset shadow on the card, so it fades with the shadow (motion wave, K2).
    expect(css).toMatch(/\.pk-item\[data-interactive\] \{\n\s*@apply relative shadow-none;/)
    expect(css).toMatch(/--tw-inset-shadow: inset 0 0 0 100vmax var\(--pk-wash, transparent\);[\s\S]*?&:hover \{\n\s*--pk-wash: var\(--accent\);/)
    expect(rule(".pk-entity-card-media-variant-icon")).toContain("bg-muted")
  })
})

describe("CardAction centred on the title line (d8 K1-03)", () => {
  it("centres its wrapped line in the line-height box (d1 K6-05) and still wraps (d4 K2-02)", () => {
    const r = rule(".pk-card-action")
    expect(r).toContain(" content-center ")
    expect(r).toContain(" items-center ")
    expect(r).toContain(" flex-wrap ")
    expect(r).toContain("h-[calc(var(--text-base)*var(--leading-snug))]")
  })

  it("leaves the stacked row at its own height", () => {
    expect(rule(".pk-card-header[data-stacked] > .pk-card-action")).toContain(" h-auto ")
  })
})

describe("work-group head focus ring (d8 K1-04)", () => {
  it("lets a stuck head and a focused control out of the row's paint clip", () => {
    expect(css).toContain(".pk-message-scroller-item:has([data-stuck], :focus-visible) {\n    overflow-clip-margin: 100vw;")
  })

  it("paints the trigger's ring offset with the surface under the head", () => {
    const r = rule(".pk-trace-collapsible-trigger")
    expect(r).toContain("focus-visible:ring-offset-[var(--trace-sticky-background,var(--background))]")
    expect(r).not.toContain("focus-visible:ring-offset-background")
  })

  it("draws a stuck head's ring as an inset outline over its border-image fill", () => {
    const r = rule(".pk-trace-collapsible-trigger")
    for (const c of ["data-stuck:focus-visible:ring-0", "data-stuck:focus-visible:outline-solid", "data-stuck:focus-visible:-outline-offset-2", "data-stuck:focus-visible:outline-ring"]) {
      expect(r).toContain(c)
    }
  })
})

describe("what stands at the end of a sidebar's row", () => {
  it("goes by the row's 40px under a finger, also inside a SidebarOpenOnly", () => {
    // The rule for a SidebarOpenOnly is the stronger one: under a finger it would put the 40px action 3px too low.
    expect(css).toMatch(/@media not \(pointer: coarse\) \{\n\s*\[data-icon-cell\] ~ \[data-only="open"\] > :is\(\.pk-sidebar-menu-action, \.pk-sidebar-menu-badge\) \{/)
    expect(rule(".pk-sidebar-menu-action")).toContain("pointer-coarse:top-0")
    expect(rule(".pk-sidebar-menu-badge")).toContain("pointer-coarse:top-2.5")
  })
})

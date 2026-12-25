import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  EntityCard,
  EntityCardActions,
  EntityCardContent,
  EntityCardDescription,
  EntityCardFooter,
  EntityCardMedia,
  EntityCardTitle,
} from "../src/components/entity-card"

// jsdom cannot lay out, so these pin the recipe that gives each anatomy its lines (measured with
// Playwright in the d3/d4 K2 reports).
const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

function rule(selector: string) {
  const m = css.match(new RegExp(`\\n\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{\\s*(?:/\\*[^*]*\\*/\\s*)?@apply ([^;]+);`))
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1]!.split(/\s+/)
}

const H = ".pk-entity-card-orientation-horizontal"

// d3 K2-05 (d3-i1-components-004): in a grid row where one card's actions wrap, the other cards'
// titles and buttons stepped. A card with direct-child actions wraps them, spreads its two lines
// apart and keeps a text floor capped at the width the media leaves (at most two lines).
describe("EntityCard with actions (d3 K2-05)", () => {
  it("wraps the actions onto a bottom line, the text floor capped by the media", () => {
    expect(rule(`${H}:has(> .pk-entity-card-actions)`)).toEqual(["flex-wrap", "content-between"])
    expect(rule(`${H}:has(> .pk-entity-card-actions) > .pk-entity-card-content`)).toEqual(["min-w-[min(14rem,100%)]"])
    expect(rule(`${H}:has(> .pk-entity-card-actions):has(> .pk-entity-card-media-variant-icon) > .pk-entity-card-content`)).toEqual([
      "min-w-[min(14rem,100%-var(--spacing)*13)]",
    ])
  })

  it("gives a card without actions or a direct footer no wrap and no floor (a fixed-size card)", () => {
    // No other rule targets the bare horizontal card or its content with a floor or a wrap.
    expect(css).not.toMatch(new RegExp(`\\n\\s*\\${H} \\{`))
    expect(css).not.toMatch(new RegExp(`\\n\\s*\\${H} > \\.pk-entity-card-content \\{`))
  })
})

// d4-g-company-001 (P0): the org chart card (media + content + a direct-child footer, its menu
// outside the article, 240px wide) stayed one nowrap line after K2-05; the footer's full width
// squeezed the name and role to 0px. A direct-child footer is a card-wide line of its own.
describe("EntityCard with a card-wide footer (org chart anatomy)", () => {
  it("wraps a direct-child footer to its own full-width line, actions or not, with no text floor", () => {
    expect(rule(`${H}:has(> .pk-entity-card-footer)`)).toEqual(["flex-wrap", "content-between"])
    expect(rule(`${H} > .pk-entity-card-footer`)).toEqual(["basis-full"])
    expect(css).not.toContain(":has(> .pk-entity-card-footer) > .pk-entity-card-content")
  })

  it("renders the chart card's anatomy with the footer as the card's own child", () => {
    const html = renderToStaticMarkup(
      <EntityCard aria-label="Docs Expert" className="w-60 gap-x-3 gap-y-2 p-3">
        <EntityCardMedia className="size-8" />
        <EntityCardContent className="pe-6">
          <EntityCardTitle>Docs Expert</EntityCardTitle>
          <EntityCardDescription className="line-clamp-1">Docs lead</EntityCardDescription>
        </EntityCardContent>
        <EntityCardFooter className="mt-0">On duty · $3.71 / $10.00</EntityCardFooter>
      </EntityCard>
    )
    expect(html).toContain("pk-entity-card-orientation-horizontal")
    // The footer follows the content as a sibling, not inside it.
    expect(html).toMatch(/<\/div><div data-slot="entity-card-footer" class="pk-entity-card-footer[^"]*">/)
    expect(html).toContain("min-w-0")
    expect(html).not.toContain("entity-card-actions")
  })

  it("keeps a footer inside the content under the text (the grid card)", () => {
    const html = renderToStaticMarkup(
      <EntityCard>
        <EntityCardMedia />
        <EntityCardContent>
          <EntityCardTitle>Charts</EntityCardTitle>
          <EntityCardFooter>v1.2</EntityCardFooter>
        </EntityCardContent>
        <EntityCardActions>Install</EntityCardActions>
      </EntityCard>
    )
    expect(html).toMatch(/entity-card-content[^>]*>.*entity-card-footer.*<\/div><\/div><div data-slot="entity-card-actions"/)
  })
})

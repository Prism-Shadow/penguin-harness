// Review d1 cleanup (L2): one test per kit rule the round added, so none of them drifts back.
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Dock, DockSubBar } from "../src/components/dock"
import { PageHeader, PageHeaderContent, PageHeaderTitle } from "../src/components/page-header"

const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

/** The `@apply` list of a rule, by its exact selector. */
function applied(selector: string) {
  const at = css.indexOf(`\n  ${selector} {\n`)
  if (at < 0) throw new Error(`no rule for ${selector}`)
  const body = css.slice(at, css.indexOf("\n  }", at))
  return (body.match(/@apply ([^;]+);/)?.[1] ?? "").split(/\s+/)
}

describe("DockSubBar", () => {
  const bar = (node: React.ReactNode) =>
    renderToStaticMarkup(<Dock defaultValue="a">{node}</Dock>).match(/<div[^>]*data-slot="dock-sub-bar"[^>]*>/)?.[0] ?? ""

  it("is the pane-header height by default and a 9-unit strip when compact", () => {
    expect(bar(<DockSubBar />)).toContain('data-size="default"')
    expect(bar(<DockSubBar size="sm" />)).toContain('data-size="sm"')
    const classes = applied(".pk-dock-sub-bar")
    expect(classes).toContain("h-(--pane-header-height)")
    expect(classes).toContain("data-[size=sm]:h-9")
  })
})

describe("the sm control contract", () => {
  it("gives Toggle sm the text size and radius of Button sm", () => {
    const button = applied(".pk-button-size-sm")
    const toggle = applied(".pk-toggle-size-sm")
    for (const cls of ["text-[0.8125rem]", "rounded-[min(var(--radius-md),10px)]"]) {
      expect(button).toContain(cls)
      expect(toggle).toContain(cls)
    }
  })
})

describe("PageHeader", () => {
  it("asks for the title's own width, and for 15rem only with a description", () => {
    const html = renderToStaticMarkup(
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Models</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
    )
    // No `flex-1` and no basis utility on the part: either would outrank the recipe's basis.
    const part = html.match(/<div[^>]*data-slot="page-header-content"[^>]*>/)?.[0] ?? ""
    expect(part).toContain(" grow ")
    expect(part).not.toMatch(/flex-1|basis-/)
    const classes = applied(".pk-page-header-content")
    expect(classes).toContain("basis-auto")
    expect(classes).toContain("has-[>.pk-page-header-description]:basis-60")
  })

  it("grows a SearchInput on a line of its own, as it grows an Input", () => {
    const recipe = css.slice(css.indexOf("  .pk-page-header-actions {"))
    const fields = recipe.match(/> \* > :is\(([^)]*)\) \{/)?.[1]
    expect(fields).toContain('[data-slot="input"]')
    expect(fields).toContain('[data-slot="search-input"]')
  })
})

describe("Fold", () => {
  it("never fills its trigger, whose box overhangs the text column", () => {
    const classes = applied(".pk-fold-trigger")
    expect(classes).toContain("-ms-2")
    for (const cls of ["hover:bg-transparent", "dark:hover:bg-transparent", "aria-expanded:bg-transparent"]) {
      expect(classes).toContain(cls)
    }
  })
})

describe("Trace", () => {
  it("keeps the chevron's column on a row with nothing to open", () => {
    // The chevron is a 4-unit mark after a 2-unit gap. Only where a sibling row opens (d2 K1-05):
    // in a list where no row opens there is no column to keep.
    const at = css.indexOf("\n  :is(.pk-trace, .pk-trace-collapsible-content-inner)[data-has-disclosing-trace] .pk-trace-collapsible-trigger[data-static],\n")
    expect(at).toBeGreaterThan(0)
    expect(css.slice(at, css.indexOf("\n  }", at))).toContain("@apply pe-6;")
    expect(css).not.toContain("\n  .pk-trace-collapsible-trigger[data-static] {\n")
    // The mark's column is 16px wide; its box is one line tall so it sits on the first line (d3 K1-03).
    expect(applied(".pk-trace-icon")).toContain("w-4")
    expect(applied(".pk-trace-icon")).toContain("h-[1lh]")
    expect(applied(".pk-trace-collapsible-trigger")).toContain("gap-2")
  })

  it("stops clipping a row's body once it is open and at rest", () => {
    const at = css.indexOf(".pk-trace-collapsible-content[data-open]:not([data-starting-style], [data-ending-style]) {")
    expect(at).toBeGreaterThan(0)
    const body = css.slice(at, css.indexOf("}", at))
    expect(body).toContain("overflow: visible")
    // A discrete height would keep its number for half a duration after the opening has let go of it.
    expect(body).toContain("transition-behavior: normal, normal, allow-discrete")
  })

  it("paints a stuck head's fill and hairline across the scroller", () => {
    const at = css.indexOf(".pk-message-scroller-viewport [data-sticky-head][data-stuck] {")
    const body = css.slice(at, css.indexOf("\n  }", at))
    expect(body).toMatch(/border-image: .* fill 0 \/ 0 \/ 2px 100vw 1px;/)
    expect(css).toContain(".pk-message-scroller-item:has([data-stuck], :focus-visible) {\n    overflow-clip-margin: 100vw;")
  })
})

describe("TimelineLanes", () => {
  it("fades bars at the label column's edge and covers the lane's height with the label", () => {
    expect(css).toContain(".pk-timeline-lanes:has(.pk-timeline-lane-label) {")
    expect(css).toContain("transparent var(--timeline-label-edge),")
    const label = applied(".pk-timeline-lane-label")
    expect(label).toContain("self-stretch")
    expect(label).toContain("content-center")
  })
})

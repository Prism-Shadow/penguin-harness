import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

function rule(selector: string) {
  const at = css.indexOf(`\n  ${selector} {`)
  if (at < 0) throw new Error(`no rule for ${selector}`)
  return css.slice(at, css.indexOf("\n  }", at))
}

// What takes the click is 24px or more, however small the mark is drawn (DESIGN.md §Focus and state).
describe("click targets of 24px", () => {
  it("names the 24px in pixels, so no spacing unit makes them less", () => {
    const tokens = readFileSync(fileURLToPath(new URL("../src/styles/tokens.css", import.meta.url)), "utf8")
    expect(tokens).toContain("--spacing-click: 24px;")
  })

  it("lays a 24px square around the middle of the info popover's mark, out of the flow", () => {
    expect(rule(".pk-info-popover-trigger")).toMatch(/@apply relative after:absolute after:inset-\[calc\(50%-var\(--spacing-click\)\/2\)\] /)
  })

  it("pads a work row to 24px and takes the padding back as margin, so no row moves", () => {
    const r = rule(".pk-trace-collapsible-trigger")
    expect(r).toContain("padding-block: max(0px, (24px - 1lh) / 2);")
    expect(r).toContain("margin-block: min(0px, (1lh - 24px) / 2);")
    // Else the body under an open row lies over the row's lower 2px.
    expect(r).toContain("@apply relative ")
  })

  it("draws the floating ball's handle 24px wide at any spacing unit", () => {
    expect(rule(".pk-floating-ball-handle")).toContain(" min-w-click ")
  })

  it("draws the floating ball's hide button 24px each way at any spacing unit", () => {
    expect(rule(".pk-floating-ball-tuck")).toContain(" min-h-click min-w-click ")
  })

  // At size-5 they are drawn 22.4px; between two of them stand 9px, so neither reaches the other.
  it("lays a 24px square around the middle of a sidebar row's and a group's action", () => {
    const source = readFileSync(fileURLToPath(new URL("../src/components/sidebar.tsx", import.meta.url)), "utf8")
    for (const action of ["menu", "group"]) {
      expect(source).toMatch(new RegExp(`"pk-sidebar-${action}-action [^"]* (?:md:)?after:inset-\\[calc\\(50%-var\\(--spacing-click\\)/2\\)\\]`))
    }
  })

  // What a press there does is ui-gallery/e2e/click-targets.spec.mjs.
  it("ends a switch's click area at the usual gap to its neighbour, a small one's at a tight row's", () => {
    const source = readFileSync(fileURLToPath(new URL("../src/components/switch.tsx", import.meta.url)), "utf8")
    expect(source).toContain(" after:-inset-2 data-[size=sm]:after:-inset-x-1 ")
    expect(rule(".pk-permission-rule-actions")).toContain("gap-1;")
  })
})

// The sidebar's border faded into the page as the pointer reached it, at 1.2:1 to its own rest.
it("lights the sidebar's edge under the pointer as the dock's", () => {
  const light = " hover:after:bg-ring/60 "
  expect(rule(".pk-sidebar-resize-handle")).toContain(light)
  expect(rule(".pk-dock-resize-handle")).toContain(light)
})

// Review d2 (K2, app frame): one test per kit rule the round added, so none of them drifts back.
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Dock, DockClose } from "../src/components/dock"
import { SidebarInset, SidebarMenuSub, SidebarProvider } from "../src/components/sidebar"
import { TitleBar, TitleBarTitle } from "../src/components/title-bar"

const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

/** The body of the first rule with exactly this selector. */
function rule(selector: string) {
  const at = css.indexOf(`${selector} {\n`)
  if (at < 0) throw new Error(`no rule for ${selector}`)
  return css.slice(at, css.indexOf("\n  }", at))
}

describe("Dock", () => {
  it("makes its parent the containing block of a narrow right dock, at zero specificity", () => {
    const media = css.slice(css.indexOf("@media (width < 38rem)"))
    expect(media).toMatch(/^@media \(width < 38rem\) \{\s+:where\(:has\(> \.pk-dock\[data-side="right"\]\)\) \{\s+position: relative;/)
    expect(rule('.pk-dock[data-side="right"] > .pk-dock-inner')).toContain("max-w-full")
  })

  it("sits on the canvas inside the app shell", () => {
    expect(rule(".pk-app-shell-body > .pk-dock")).toContain("bg-background")
  })

  it("has one content gutter, which the sub-bar pads to", () => {
    expect(rule(".pk-dock")).toContain("--dock-gutter: --spacing(3);")
    expect(rule(".pk-dock-sub-bar")).toContain("px-(--dock-gutter)")
  })

  it("draws its close button at the size of every bar action", () => {
    const html = renderToStaticMarkup(
      <Dock defaultValue="a">
        <DockClose />
      </Dock>
    )
    expect(html).toContain("pk-button-size-icon-sm")
  })
})

describe("Sidebar", () => {
  it("lets the inset shrink below its content's width", () => {
    const html = renderToStaticMarkup(
      <SidebarProvider>
        <SidebarInset />
      </SidebarProvider>
    )
    expect(html.match(/<main[^>]*>/)?.[0]).toContain("min-w-0")
  })

  it("leaves display to the recipe on a sub-menu, so icon mode can hide it", () => {
    const html = renderToStaticMarkup(
      <SidebarProvider>
        <SidebarMenuSub />
      </SidebarProvider>
    )
    const part = html.match(/<ul[^>]*data-slot="sidebar-menu-sub"[^>]*>/)?.[0] ?? ""
    expect(part).not.toMatch(/class="[^"]*\bflex\b(?!-)/)
    const body = rule(".pk-sidebar-menu-sub")
    expect(body).toContain("@apply flex ")
    expect(body).toContain("group-data-[collapsible=icon]:hidden")
  })

  it("keeps a header with a large button at one height in both states", () => {
    expect(rule('.pk-sidebar-header:has([data-sidebar="menu-button"][data-size="lg"])')).toContain(
      "min-height: calc(var(--spacing) * 16);"
    )
  })
})

describe("TitleBar", () => {
  it("centres a title on the bar with align=center", () => {
    const html = renderToStaticMarkup(
      <TitleBar platform="mac">
        <TitleBarTitle align="center">penguin-harness</TitleBarTitle>
      </TitleBar>
    )
    expect(html).toContain('data-align="center"')
    // d3-i2-components-006: centred only while the text fits the centred room; otherwise the part
    // sets data-centred="false" and the title stays in the flow (start aligned, flex-1, truncate).
    const body = rule('.pk-title-bar-title[data-align="center"]:not([data-centred="false"])')
    expect(body).toContain("max-width: calc(100% - 2 * var(--title-bar-title-reserve, 6rem));")
    expect(body).toContain("absolute inset-x-0 mx-auto w-fit")
    expect(html).toContain("flex-1 truncate")
  })

  it("rounds the last Windows caption button into the window's corner", () => {
    expect(rule('[data-platform="windows"] > .pk-title-bar-control:last-child')).toContain(
      "border-start-end-radius: var(--title-bar-window-radius, 8px);"
    )
  })
})

describe("PageHeader", () => {
  it("gives a narrow header's search field a full line of its own, first", () => {
    const narrow = css.slice(css.indexOf("@container page-frame (width < 32rem)"))
    const body = narrow.slice(narrow.indexOf('[data-slot="search-input"], [data-grow]) {'))
    expect(body).toMatch(/^[^}]*flex: 1 1 100%;\s+order: -1;/)
  })
})

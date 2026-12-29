// app shell build-out
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { AppShellSkipLink } from "../src/components/app-shell"
import { Dock, DockTab, DockTabList } from "../src/components/dock"
import { KitProvider } from "../src/components/kit-provider"

describe("Dock", () => {
  it("names a tab's close button after the tab", () => {
    const html = renderToStaticMarkup(
      <Dock defaultValue="a">
        <DockTabList>
          <DockTab value="a" onClose={() => {}}>
            README.md
          </DockTab>
        </DockTabList>
      </Dock>
    )
    expect(html).toContain('aria-label="Close README.md"')
    expect(html).toContain('aria-keyshortcuts="Delete"')
    expect(html).toContain('tabindex="-1"')
  })
})

describe("AppShellSkipLink", () => {
  it("links to the main column, hidden until focused, in the provider's words", () => {
    const html = renderToStaticMarkup(<AppShellSkipLink target="page" />)
    expect(html).toContain('href="#page"')
    expect(html).toContain("pk-app-shell-skip-link")
    expect(html).toContain(">Skip to content</a>")
    expect(
      renderToStaticMarkup(
        <KitProvider locale="zh">
          <AppShellSkipLink target="page" />
        </KitProvider>
      )
    ).toContain(">跳到主要内容</a>")
  })
})

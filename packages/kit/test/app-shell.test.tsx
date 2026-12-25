// app shell build-out
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { AppShell, AppShellBody, AppShellSkipLink, AppShellSurface } from "../src/components/app-shell"
import { Dock, DockContent, DockTab, DockTabList } from "../src/components/dock"
import { KitProvider } from "../src/components/kit-provider"
import { Sidebar, SidebarProvider } from "../src/components/sidebar"
import { TitleBar, TitleBarControl, TitleBarControls } from "../src/components/title-bar"

describe("Dock", () => {
  it("keeps a closed dock and every tab's body mounted, inert and hidden", () => {
    const html = renderToStaticMarkup(
      <Dock open={false} defaultValue="a">
        <DockTabList>
          <DockTab value="a">A</DockTab>
          <DockTab value="b">B</DockTab>
        </DockTabList>
        <DockContent value="a">terminal scrollback</DockContent>
        <DockContent value="b">editor draft</DockContent>
      </Dock>
    )
    expect(html).toContain('data-state="closed"')
    expect(html).toContain("inert")
    expect(html).toContain("terminal scrollback")
    expect(html).toContain("editor draft")
  })

  it("marks a dock whose header is on the window's top row, and no other", () => {
    const root = (row?: boolean) =>
      renderToStaticMarkup(<Dock side="right" topRow={row} defaultValue="a" />).match(/<div[^>]*data-slot="dock"[^>]*>/)![0]
    expect(root(true)).toContain("data-on-top-row")
    expect(root()).not.toContain("data-on-top-row")
  })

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

describe("Dock in a narrow window", () => {
  it("lays a right dock over the main column in a narrow window, capped to its width", () => {
    const html = renderToStaticMarkup(
      <Dock side="right" defaultValue="a">
        <DockTabList>
          <DockTab value="a">Terminal</DockTab>
        </DockTabList>
      </Dock>
    )
    // The dock's layout lives in its `.pk-dock` recipe.
    expect(html.match(/<div[^>]*data-slot="dock"[^>]*>/)?.[0]).toContain("pk-dock")
    const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")
    const root = css.match(/\n {2}\.pk-dock \{[^}]*\}/)?.[0] ?? ""
    expect(root).toContain("max-[38rem]:data-[side=right]:absolute")
    expect(root).toContain("max-[38rem]:data-[side=right]:end-0")
    expect(root).toContain("max-[38rem]:data-[side=right]:max-w-full")
    // Capped at its parent's width, not the window's: the parent is its containing block.
    const inner = html.match(/<div[^>]*data-slot="dock-inner"[^>]*>/)?.[0] ?? ""
    expect(inner).not.toContain("100vw")
  })
})

describe("TitleBar", () => {
  it("names the window controls from the kit strings", () => {
    const html = renderToStaticMarkup(
      <KitProvider locale="zh">
        <TitleBar platform="windows">
          <TitleBarControls>
            <TitleBarControl action="minimize" />
            <TitleBarControl action="close" />
          </TitleBarControls>
        </TitleBar>
      </KitProvider>
    )
    expect(html).toContain('aria-label="最小化"')
    expect(html).toContain('aria-label="关闭窗口"')
    expect(html).toContain('data-platform="windows"')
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

describe('AppShell variant="panes"', () => {
  const shell = (open: boolean, props: object = {}) =>
    renderToStaticMarkup(
      <SidebarProvider defaultOpen={open}>
        <AppShell variant="panes" {...props}>
          <AppShellBody>
            <AppShellSurface />
            <Sidebar collapsible="icon" layout="expanded" />
            <AppShellSurface whole />
          </AppShellBody>
        </AppShell>
      </SidebarProvider>
    )
  const tag = (html: string, slot: string) => html.match(new RegExp(`<[a-z]+[^>]*data-slot="${slot}"[^>]*>`))![0]

  it("says how the sidebar stands, for the surfaces, unless the app says there is none", () => {
    expect(tag(shell(true), "app-shell")).toContain('data-sidebar="expanded"')
    expect(tag(shell(false), "app-shell")).toContain('data-sidebar="collapsed"')
    expect(tag(shell(true, { "data-sidebar": "none" }), "app-shell")).toContain('data-sidebar="none"')
    expect(tag(shell(true, { variant: "sheet" }), "app-shell")).not.toContain("data-sidebar")
  })

  it("narrows a collapsed sidebar that keeps its layout, by a mark on its two boxes alone", () => {
    const html = shell(false)
    expect(tag(html, "sidebar-container")).toContain("data-folded")
    expect(tag(html, "sidebar-gap")).toContain("data-folded")
    expect(tag(html, "sidebar")).toContain('data-state="expanded"')
    expect(shell(true)).not.toContain('data-folded=""')
  })

  it("keeps the surfaces from a screen reader and the pointer", () => {
    const both = shell(true).match(/<div[^>]*data-slot="app-shell-surface"[^>]*>/g)!
    expect(both).toHaveLength(2)
    for (const one of both) {
      expect(one).toContain('aria-hidden="true"')
      expect(one).toContain("pointer-events-none")
    }
  })
})

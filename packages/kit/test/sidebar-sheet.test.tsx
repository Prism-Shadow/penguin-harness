// @vitest-environment jsdom
/**
 * On a phone the sidebar is a sheet over the page. A place chosen in it closes it, or the page that
 * was asked for stays covered; a row that opens a menu, folds or acts leaves it open.
 */
import { act } from "react"
import { createPortal } from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import {
  Sidebar,
  SidebarContent,
  SidebarMenuButton,
  SidebarMenuSubButton,
  SidebarProvider,
  useSidebar,
} from "../src/components/sidebar"

let root: Root | null = null
let host: HTMLDivElement | null = null
let sidebar: ReturnType<typeof useSidebar>

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 })
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function Probe() {
  sidebar = useSidebar()
  return null
}

function open(row: React.ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <SidebarProvider>
        <Probe />
        <Sidebar>
          <SidebarContent>{row}</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    ),
  )
  act(() => sidebar.setOpenMobile(true))
  expect(sidebar.isMobile).toBe(true)
}

const click = () => act(() => document.querySelector<HTMLElement>("#row")!.click())

describe("a row in the sidebar's sheet", () => {
  it("closes the sheet when it is a place, also one that isn't the current one", () => {
    const choose = vi.fn()
    open(
      <SidebarMenuButton isActive={false} onClick={choose}>
        <span id="row">Profile</span>
      </SidebarMenuButton>,
    )
    click()
    expect(choose).toHaveBeenCalledOnce()
    expect(sidebar.openMobile).toBe(false)
  })

  it("closes it from a row one level down", () => {
    open(
      <SidebarMenuSubButton id="row" href="#" isActive>
        Running
      </SidebarMenuSubButton>,
    )
    click()
    expect(sidebar.openMobile).toBe(false)
  })

  it("closes it from a link, which leads somewhere by itself", () => {
    open(<SidebarMenuButton render={<a id="row" href="#docs" />}>Docs</SidebarMenuButton>)
    click()
    expect(sidebar.openMobile).toBe(false)
  })

  it("leaves it open for a link in a dialog opened from the sidebar", () => {
    open(createPortal(<a id="row" href="#docs">Docs</a>, document.body))
    click()
    expect(sidebar.openMobile).toBe(true)
  })

  it("leaves it open when the row opens a menu, folds, acts or is disabled", () => {
    for (const row of [
      <SidebarMenuButton key="menu" id="row" isActive aria-haspopup="menu" />,
      <SidebarMenuButton key="fold" id="row" isActive aria-expanded={false} />,
      <SidebarMenuButton key="act" id="row" />,
      <SidebarMenuButton key="disabled" id="row" isActive={false} aria-disabled />,
    ]) {
      open(row)
      click()
      expect(sidebar.openMobile).toBe(true)
      act(() => root!.unmount())
      host!.remove()
    }
  })
})

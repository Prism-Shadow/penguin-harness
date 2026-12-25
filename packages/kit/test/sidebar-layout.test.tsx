// @vitest-environment jsdom
import { act, Profiler } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import {
  Sidebar,
  SidebarColumn,
  SidebarContent,
  SidebarMenuButton,
  SidebarOpenOnly,
  SidebarProvider,
  SidebarRailOnly,
  SidebarSearch,
  SidebarSplitRow,
  useSidebar,
} from "../src/components/sidebar"

// Collapsing the sidebar answers a press, so it does no work per row: a menu button stands through
// it, and with `layout="expanded"` the sidebar's own marks do as well, which every row's styles
// hang on.
declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1600 })
})

beforeEach(() => {
  // Every label is cut, so what decides whether a button has a title is the sidebar's state.
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(200)
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100)
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
  vi.restoreAllMocks()
})

let toggle: () => void
function Toggle() {
  toggle = useSidebar().toggleSidebar
  return null
}

function render(layout?: "state" | "expanded") {
  const rendered = vi.fn()
  const rows = (
    <SidebarContent>
      <Profiler id="row" onRender={rendered}>
        <SidebarMenuButton render={<button type="button" />}>
          <span>A long name</span>
        </SidebarMenuButton>
      </Profiler>
      <SidebarMenuButton tooltip="Agents">
        <span>Agents</span>
      </SidebarMenuButton>
      <SidebarMenuButton icon="A">
        <span>Inbox</span>
      </SidebarMenuButton>
    </SidebarContent>
  )
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <SidebarProvider>
        <Toggle />
        <Sidebar collapsible="icon" layout={layout}>
          {rows}
        </Sidebar>
      </SidebarProvider>,
    ),
  )
  rendered.mockClear()
  return rendered
}

const sidebar = () => host!.querySelector('[data-slot="sidebar"]')!
const point = (el: Element) => act(() => void el.dispatchEvent(new Event("pointerover", { bubbles: true })))
const settle = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))

describe("collapsing the sidebar", () => {
  it("renders no menu button", () => {
    const rendered = render()
    act(() => toggle())
    expect(sidebar().getAttribute("data-state")).toBe("collapsed")
    expect(sidebar().getAttribute("data-collapsible")).toBe("icon")
    expect(rendered).not.toHaveBeenCalled()
  })

  it("keeps the expanded marks with layout=\"expanded\", and useSidebar still says collapsed", () => {
    render("expanded")
    act(() => toggle())
    expect(sidebar().getAttribute("data-state")).toBe("expanded")
    expect(sidebar().getAttribute("data-collapsible")).toBe("")
  })

  it("keeps a row's icon in its cell in both states, the label behind it", () => {
    render("expanded")
    const cells = () => [...host!.querySelectorAll('[data-slot="sidebar-menu-icon"]')]
    const [cell] = cells()
    expect(cell!.closest("[data-icon-cell]")!.textContent).toBe("AInbox")
    expect(cell!.textContent).toBe("A")
    act(() => toggle())
    expect(cells()).toEqual([cell])
  })

  it("says on the column which state shows, and holds the same parts in both", () => {
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
    const parts = (
      <SidebarColumn>
        <SidebarContent keepRows>
          <SidebarOpenOnly list>chats</SidebarOpenOnly>
          <SidebarRailOnly render={<span />}>3</SidebarRailOnly>
        </SidebarContent>
      </SidebarColumn>
    )
    act(() =>
      root!.render(
        <SidebarProvider>
          <Toggle />
          <Sidebar collapsible="icon" layout="expanded">{parts}</Sidebar>
        </SidebarProvider>,
      ),
    )
    const column = host!.querySelector('[data-slot="sidebar-column"]')!
    const held = [...column.querySelectorAll("*")]
    expect(column.getAttribute("data-fold")).toBe("open")
    expect(column.querySelector('[data-keep-rows] > div[data-only="open"][data-list]')!.textContent).toBe("chats")
    expect(column.querySelector('[data-keep-rows] > span[data-only="rail"]')!.textContent).toBe("3")
    act(() => toggle())
    expect(column.getAttribute("data-fold")).toBe("folded")
    expect([...column.querySelectorAll("*")]).toEqual(held)
  })

  it("opens from the folded search row with the caret in the field, and keeps a row's buttons beside it", () => {
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
    act(() =>
      root!.render(
        <SidebarProvider>
          <Toggle />
          <Sidebar collapsible="icon" layout="expanded">
            <SidebarColumn>
              <SidebarSearch aria-label="Search settings" />
              <SidebarSplitRow actions={<button type="button">Help</button>}>
                <SidebarMenuButton icon={<i>A</i>}>Ada</SidebarMenuButton>
              </SidebarSplitRow>
            </SidebarColumn>
          </Sidebar>
        </SidebarProvider>,
      ),
    )
    const field = host.querySelector<HTMLInputElement>('[data-slot="sidebar-search"] input')!
    const icon = () => host!.querySelector<HTMLButtonElement>('[data-slot="sidebar-search"] > button')
    expect(field.getAttribute("aria-label")).toBe("Search settings")
    expect(host.querySelectorAll('[data-slot="sidebar-search"] svg')).toHaveLength(2)
    expect(icon()).toBeNull()
    act(() => toggle())
    expect(icon()!.getAttribute("aria-label")).toBe("Search settings")
    act(() => icon()!.click())
    expect(icon()).toBeNull()
    expect(document.activeElement).toBe(field)
    const beside = host.querySelector('[data-slot="sidebar-split-row"] > [data-only="open"]')!
    expect(beside.textContent).toBe("Help")
    expect(beside.querySelector("[data-icon-cell]")).toBeNull()
  })

  it("titles a cut row while expanded, and leaves it to the tooltip while collapsed", async () => {
    render("expanded")
    const row = host!.querySelectorAll('[data-sidebar="menu-button"]')[1]!
    point(row)
    await settle()
    expect(row.getAttribute("title")).toBe("Agents")
    act(() => toggle())
    point(row)
    await settle()
    expect(row.hasAttribute("title")).toBe(false)
  })
})

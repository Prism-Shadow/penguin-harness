// @vitest-environment jsdom
import { act, Profiler } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { Dock, DockResizeHandle } from "../src/components/dock"
import { Sidebar, SidebarContent, SidebarProvider, SidebarResizeHandle } from "../src/components/sidebar"

// A drag moves the edge on every pointer event, so nothing may render per move: the handle writes
// the size and its own reported value to the DOM, and React hears of it once, at the release.
declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  HTMLElement.prototype.setPointerCapture ??= () => {}
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1600 })
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function render(ui: React.ReactNode) {
  const commits = vi.fn()
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<Profiler id="shell" onRender={commits}>{ui}</Profiler>))
  commits.mockClear()
  return commits
}

const box = (el: Element, width: number, right = width) =>
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => ({ x: right - width, y: 0, top: 0, left: right - width, right, bottom: 800, width, height: 800, toJSON() {} }),
  })

const pointer = (el: Element, type: string, clientX: number) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX })
  Object.defineProperty(event, "pointerId", { value: 1 })
  act(() => void el.dispatchEvent(event))
}

describe("dragging an edge", () => {
  it("sizes the sidebar without rendering, and commits once", () => {
    const moved = vi.fn()
    const committed = vi.fn()
    const commits = render(
      <SidebarProvider>
        <Sidebar>
          <SidebarContent />
          <SidebarResizeHandle onValueChange={moved} onValueCommitted={committed} />
        </Sidebar>
      </SidebarProvider>
    )
    box(host!.querySelector('[data-slot="sidebar-container"]')!, 256)
    const wrapper = host!.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!
    const handle = host!.querySelector<HTMLElement>('[data-slot="sidebar-resize-handle"]')!
    pointer(handle, "pointerdown", 256)
    for (const x of [270, 300, 300, 330]) {
      pointer(handle, "pointermove", x)
      expect(wrapper.style.getPropertyValue("--sidebar-width")).toBe(`${x}px`)
      expect(handle.getAttribute("aria-valuenow")).toBe(String(x))
    }
    expect(commits).not.toHaveBeenCalled()
    // The pointer that stayed where it was changed nothing.
    expect(moved.mock.calls).toEqual([[270], [300], [330]])
    pointer(handle, "pointerup", 330)
    expect(committed.mock.calls).toEqual([[330]])
    expect(handle.getAttribute("aria-valuenow")).toBe("330")
  })

  it("sizes the dock without rendering, and commits once", () => {
    const committed = vi.fn()
    const commits = render(
      <Dock side="right">
        <DockResizeHandle onValueCommitted={committed} />
      </Dock>
    )
    const dock = host!.querySelector<HTMLElement>('[data-slot="dock"]')!
    box(dock, 400, 1600)
    const handle = host!.querySelector<HTMLElement>('[data-slot="dock-resize-handle"]')!
    pointer(handle, "pointerdown", 1200)
    for (const x of [1190, 1100]) {
      pointer(handle, "pointermove", x)
      expect(dock.style.getPropertyValue("--dock-size")).toBe(`${1600 - x}px`)
      expect(handle.getAttribute("aria-valuenow")).toBe(String(1600 - x))
    }
    expect(commits).not.toHaveBeenCalled()
    pointer(handle, "pointerup", 1100)
    expect(committed.mock.calls).toEqual([[500]])
    expect(handle.getAttribute("aria-valuenow")).toBe("500")
  })
})

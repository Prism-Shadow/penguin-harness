// @vitest-environment jsdom
import { act, Profiler } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { Dock, DockResizeHandle } from "../src/components/dock"
import { Sidebar, SidebarContent, SidebarProvider, SidebarResizeHandle } from "../src/components/sidebar"

// A drag moves the edge on every frame, so nothing may render per move: the handle writes the size
// and its own reported value to the DOM, and React hears of it once, at the release.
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

// The browser's frames, run by hand.
const frames = new Map<number, FrameRequestCallback>()
let asked = 0
const frame = () => {
  const due = [...frames.values()]
  frames.clear()
  act(() => due.forEach((run) => run(0)))
}

beforeEach(() => {
  frames.clear()
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
    frames.set((asked += 1), run)
    return asked
  })
  vi.stubGlobal("cancelAnimationFrame", (id: number) => void frames.delete(id))
})

afterEach(() => {
  vi.unstubAllGlobals()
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

const press = (el: Element, key: string) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
  act(() => void el.dispatchEvent(event))
  return event
}

/** An app that keeps the width each edge commits, and can close or fold what the edge sizes. */
const edges = {
  sidebar: ({ shown = true, ...props }: EdgeProps) => (
    <SidebarProvider open={shown}>
      <Sidebar>
        <SidebarContent />
        <SidebarResizeHandle {...props} />
      </Sidebar>
    </SidebarProvider>
  ),
  dock: ({ shown = true, ...props }: EdgeProps) => (
    <Dock side="right" open={shown}>
      <DockResizeHandle {...props} />
    </Dock>
  ),
}
type EdgeProps = {
  shown?: boolean
  onValueChange?: (px: number) => void
  onValueCommitted?: (px: number) => void
}

/** Renders one of them 400 px wide and gives what a drag of its edge touches. */
function edge(which: keyof typeof edges, props: EdgeProps = {}) {
  const Edge = edges[which]
  render(<Edge {...props} />)
  const mounted = root!
  const left = which === "sidebar"
  const sized = host!.querySelector<HTMLElement>(left ? '[data-slot="sidebar-wrapper"]' : '[data-slot="dock"]')!
  const draw = (px: number) =>
    box(left ? host!.querySelector('[data-slot="sidebar-container"]')! : sized, px, left ? px : 1600)
  draw(400)
  return {
    handle: host!.querySelector<HTMLElement>(left ? '[data-slot="sidebar-resize-handle"]' : '[data-slot="dock-resize-handle"]')!,
    root: sized,
    draw,
    /** The size it is drawn at: during a drag the sidebar carries its own. */
    size: () => {
      const property = left ? "--sidebar-width" : "--dock-size"
      const moving = host!.querySelector<HTMLElement>('[data-slot="sidebar"]')?.style.getPropertyValue(property)
      return moving || sized.style.getPropertyValue(property)
    },
    /** Where the pointer is for a box `px` wide. */
    at: (px: number) => (left ? px : 1600 - px),
    set: (next: EdgeProps) => act(() => mounted.render(<Edge {...props} {...next} />)),
  }
}

/** What the pointer does on `el`, and the frame that follows a move. */
const pointer = (el: Element, type: string, clientX: number) => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX })
  Object.defineProperty(event, "pointerId", { value: 1 })
  act(() => void el.dispatchEvent(event))
  if (type === "pointermove") frame()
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
        <main data-beside-sidebar="" />
      </SidebarProvider>
    )
    box(host!.querySelector('[data-slot="sidebar-container"]')!, 256)
    const wrapper = host!.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!
    const sidebar = host!.querySelector<HTMLElement>('[data-slot="sidebar"]')!
    const beside = host!.querySelector<HTMLElement>("main")!
    const handle = host!.querySelector<HTMLElement>('[data-slot="sidebar-resize-handle"]')!
    const rest = wrapper.style.getPropertyValue("--sidebar-width")
    pointer(handle, "pointerdown", 256)
    for (const x of [270, 300, 300, 330]) {
      pointer(handle, "pointermove", x)
      // What stands by the sidebar's edge moves with it.
      for (const el of [sidebar, beside]) expect(el.style.getPropertyValue("--sidebar-width")).toBe(`${x}px`)
      // The page inherits from the provider, and would be restyled with each move.
      expect(wrapper.style.getPropertyValue("--sidebar-width")).toBe(rest)
      expect(handle.getAttribute("aria-valuenow")).toBe(String(x))
    }
    expect(commits).not.toHaveBeenCalled()
    // The pointer that stayed where it was changed nothing.
    expect(moved.mock.calls).toEqual([[270], [300], [330]])
    pointer(handle, "pointerup", 330)
    expect(committed.mock.calls).toEqual([[330]])
    expect(wrapper.style.getPropertyValue("--sidebar-width")).toBe("330px")
    for (const el of [sidebar, beside]) expect(el.style.getPropertyValue("--sidebar-width")).toBe("")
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

  describe.each(["sidebar", "dock"] as const)("of the %s", (which) => {
    it("reports the size the app lays it out at, and the keys start from there", () => {
      // What the browser calls with each box it has laid out.
      let laidOut: (width: number) => void = () => {}
      class Observer {
        static toString = () => "function ResizeObserver() { [native code] }"
        constructor(private callback: (entries: { contentRect: { width: number } }[]) => void) {}
        observe(el: Element) {
          if (!el.matches('[data-slot="sidebar-resize-handle"] > *, [data-slot="dock-inner"]')) return
          laidOut = (width) => act(() => this.callback([{ contentRect: { width } }]))
        }
        unobserve() {}
        disconnect() {}
      }
      const native = globalThis.ResizeObserver
      vi.stubGlobal("ResizeObserver", Observer)
      try {
        const { handle, root, size, at } = edge(which)
        laidOut(400)
        expect(handle.getAttribute("aria-valuenow")).toBe("400")
        // In a drag the handle reports for itself.
        pointer(handle, "pointerdown", at(400))
        pointer(handle, "pointermove", at(440))
        laidOut(430)
        expect(handle.getAttribute("aria-valuenow")).toBe("440")
        pointer(handle, "pointerup", at(440))
        // A double click sent the app back to its own size.
        laidOut(320)
        expect(handle.getAttribute("aria-valuenow")).toBe("320")
        press(handle, which === "sidebar" ? "ArrowRight" : "ArrowLeft")
        expect(size()).toBe("336px")
        // Drawn a pixel off that size, it moves by what the pointer moves.
        box(which === "sidebar" ? host!.querySelector('[data-slot="sidebar-container"]')! : root, 335, which === "sidebar" ? 335 : 1600)
        pointer(handle, "pointerdown", at(334))
        pointer(handle, "pointermove", at(344))
        expect(size()).toBe("346px")
        pointer(handle, "pointermove", at(334))
        pointer(handle, "pointerup", at(334))
        // Hidden with its page, it measures nothing and keeps what it had.
        laidOut(0)
        expect(handle.getAttribute("aria-valuenow")).toBe("336")
      } finally {
        vi.stubGlobal("ResizeObserver", native)
      }
    })

    it("keeps the point of the handle the pointer took", () => {
      const { handle, size, at } = edge(which)
      pointer(handle, "pointerdown", at(397))
      pointer(handle, "pointermove", at(398))
      expect(size()).toBe("401px")
      pointer(handle, "pointermove", at(447))
      expect(size()).toBe("450px")
    })

    it("changes nothing for a press that does not move", () => {
      const moved = vi.fn()
      const committed = vi.fn()
      const { handle, size, at } = edge(which, { onValueChange: moved, onValueCommitted: committed })
      const before = size()
      pointer(handle, "pointerdown", at(397))
      pointer(handle, "pointermove", at(397))
      pointer(handle, "pointerup", at(397))
      expect(size()).toBe(before)
      expect(moved).not.toHaveBeenCalled()
      expect(committed).not.toHaveBeenCalled()
    })

    it("holds a box that is still opening at the size it is drawn, from the press on", () => {
      const { handle, draw, size, at } = edge(which)
      const before = size()
      draw(265)
      pointer(handle, "pointerdown", at(265))
      expect(size()).toBe("265px")
      pointer(handle, "pointermove", at(266))
      expect(size()).toBe("266px")
      pointer(handle, "pointermove", at(265))
      pointer(handle, "pointerup", at(265))
      // Let go where it was taken, it opens on to its own size.
      expect(size()).toBe(before)
    })

    it("lands where it is let go without a transition, and moves as before after that", async () => {
      const during: string[] = []
      const { handle, root, at } = edge(which, { onValueCommitted: () => during.push(root.style.transition) })
      pointer(handle, "pointerdown", at(400))
      pointer(handle, "pointermove", at(440))
      pointer(handle, "pointerup", at(440))
      expect(during).toEqual(["none"])
      await Promise.resolve()
      expect(root.style.transition).toBe("")
      // Both of these go on to another size than the one on screen, so they move there.
      const back: Array<() => void> = [
        () => pointer(handle, "pointerup", at(400)),
        () => void press(document.body, "Escape"),
      ]
      for (const end of back) {
        pointer(handle, "pointerdown", at(400))
        pointer(handle, "pointermove", at(440))
        pointer(handle, "pointermove", at(400))
        const set = vi.spyOn(root.style, "transition", "set")
        end()
        await Promise.resolve()
        expect(set).not.toHaveBeenCalled()
        set.mockRestore()
      }
    })

    it("leaves a press to the scrollbar it reaches over, up to the px the bar ends at", () => {
      const { handle, root, at } = edge(which)
      const line = which === "sidebar" ? 400 : 1200
      handle.getBoundingClientRect = () => ({ left: line - 1.4, top: 0 }) as DOMRect
      const scroller = document.createElement("div")
      const under = { offsetWidth: 611, clientWidth: 600, offsetHeight: 900, clientHeight: 900 }
      for (const [key, value] of Object.entries(under)) {
        Object.defineProperty(scroller, key, { configurable: true, value })
      }
      document.elementsFromPoint = () => [handle, scroller]
      const takes = (x: number) => {
        pointer(handle, "pointerdown", x)
        const took = root.hasAttribute("data-resizing")
        if (took) pointer(handle, "pointerup", at(400))
        return took
      }
      expect(takes(line - 2)).toBe(false)
      expect(takes(line - 1)).toBe(true)
      // With no bar drawn there, all the px that show the edge's cursor take the edge.
      Object.defineProperty(scroller, "clientWidth", { value: 611 })
      expect(takes(line - 2)).toBe(true)
    })

    it("lies over every web page in the app until it is over, however it ends", () => {
      const { handle, at, set } = edge(which)
      const rest = document.body.childElementCount
      const endings: Array<() => void> = [
        () => pointer(handle, "pointerup", at(440)),
        () => pointer(handle, "lostpointercapture", at(440)),
        () => void press(document.body, "Escape"),
        () => set({ shown: false }),
      ]
      for (const end of endings) {
        pointer(handle, "pointerdown", at(400))
        pointer(handle, "pointermove", at(440))
        const sheet = document.body.lastElementChild as HTMLElement
        expect(document.body.childElementCount).toBe(rest + 1)
        expect(sheet.style.position).toBe("fixed")
        end()
        expect(sheet.isConnected).toBe(false)
        expect(document.body.childElementCount).toBe(rest)
      }
    })

    it("writes one size a frame, the newest", () => {
      const moved = vi.fn()
      const { handle, size, at } = edge(which, { onValueChange: moved })
      const move = (px: number) =>
        act(() => void handle.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: at(px) })))
      pointer(handle, "pointerdown", at(400))
      move(480)
      move(420)
      expect(size()).toBe("400px")
      frame()
      expect(size()).toBe("420px")
      // The release waits for no frame.
      move(430)
      pointer(handle, "pointerup", at(430))
      expect(size()).toBe("430px")
      frame()
      expect(moved.mock.calls).toEqual([[420], [430]])
    })

    it("ends when the pointer is lost without a release, at the size it reached", () => {
      const committed = vi.fn()
      const { handle, root, size, at } = edge(which, { onValueCommitted: committed })
      pointer(handle, "pointerdown", at(400))
      pointer(handle, "pointermove", at(440))
      pointer(handle, "lostpointercapture", at(440))
      expect(root.hasAttribute("data-resizing")).toBe(false)
      pointer(handle, "pointermove", at(300))
      expect(size()).toBe("440px")
      expect(committed.mock.calls).toEqual([[440]])
    })

    it("commits once when the capture is lost with the release", () => {
      const committed = vi.fn()
      const { handle, at } = edge(which, { onValueCommitted: committed })
      pointer(handle, "pointerdown", at(400))
      pointer(handle, "pointermove", at(440))
      pointer(handle, "pointerup", at(440))
      pointer(handle, "lostpointercapture", at(440))
      expect(committed.mock.calls).toEqual([[440]])
    })

    it("ends when the edge goes, and keeps the size", () => {
      const committed = vi.fn()
      const { handle, root, at, set } = edge(which, { onValueCommitted: committed })
      pointer(handle, "pointerdown", at(400))
      pointer(handle, "pointermove", at(440))
      set({ shown: false })
      expect(root.hasAttribute("data-resizing")).toBe(false)
      expect(committed.mock.calls).toEqual([[440]])
    })

    it("goes back to the size it started from on Escape, and the page does not hear the key", () => {
      const moved = vi.fn()
      const committed = vi.fn()
      const { handle, root, size, at } = edge(which, { onValueChange: moved, onValueCommitted: committed })
      const before = size()
      const heard = vi.fn()
      document.addEventListener("keydown", heard)
      try {
        pointer(handle, "pointerdown", at(400))
        pointer(handle, "pointermove", at(440))
        expect(press(document.body, "Escape").defaultPrevented).toBe(true)
        expect(heard).not.toHaveBeenCalled()
        expect(root.hasAttribute("data-resizing")).toBe(false)
        expect(size()).toBe(before)
        expect(handle.getAttribute("aria-valuenow")).toBe("400")
        expect(moved.mock.calls).toEqual([[440], [400]])
        pointer(handle, "pointermove", at(500))
        pointer(handle, "pointerup", at(500))
        expect(committed).not.toHaveBeenCalled()
        // Over, the drag has no more use for the key.
        press(document.body, "Escape")
        expect(heard).toHaveBeenCalledOnce()
      } finally {
        document.removeEventListener("keydown", heard)
      }
    })
  })
})

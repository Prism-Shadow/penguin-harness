// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import { DialogFooter } from "../src/components/dialog"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe("a footer's buttons stand on one line or are all stacked", () => {
  let look: () => void = () => undefined
  afterEach(() => vi.unstubAllGlobals())

  it("stacks when the last one wraps, and goes back when it fits", () => {
    class Observer {
      static toString = () => "function ResizeObserver() { [native code] }"
      constructor(callback: () => void) {
        look = callback
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", Observer)
    const host = document.body.appendChild(document.createElement("div"))
    const root = createRoot(host)
    act(() => root.render(<DialogFooter><button>Cancel</button><button>Save</button></DialogFooter>))
    const footer = host.querySelector<HTMLElement>("[data-slot=dialog-footer]")!
    const [first, last] = Array.from(footer.children) as HTMLElement[]
    const box = (el: HTMLElement, top: number) => {
      Object.defineProperty(el, "offsetTop", { value: top, configurable: true })
      Object.defineProperty(el, "offsetHeight", { value: 32, configurable: true })
    }
    box(first!, 0)
    box(last!, 40)
    look()
    expect(footer.hasAttribute("data-stacked")).toBe(true)
    box(last!, 0)
    look()
    expect(footer.hasAttribute("data-stacked")).toBe(false)
    act(() => root.unmount())
  })
})

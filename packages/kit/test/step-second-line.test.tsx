// @vitest-environment jsdom
// A step whose words and figures don't fit one line puts the figures on a second one, in the frame
// it is drawn in. The line decides by the least width its target publishes, and both are measured
// by observers, which a browser calls in the order they were made.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, it, vi } from "vitest"
import { Trace, TraceIcon, TraceLine, TraceMeta, TraceTarget, TraceTitle } from "../src/components/trace"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it("gives a step its second line at once, however often the run opens", { timeout: 30_000 }, () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const observers: { run: ResizeObserverCallback; fresh: Set<Element> }[] = []
  class Observer {
    fresh = new Set<Element>()
    constructor(run: ResizeObserverCallback) {
      observers.push({ run, fresh: this.fresh })
    }
    observe(el: Element) {
      this.fresh.add(el)
    }
    unobserve(el: Element) {
      this.fresh.delete(el)
    }
    disconnect() {}
    static toString() {
      return "function ResizeObserver() { [native code] }"
    }
  }
  vi.stubGlobal("ResizeObserver", Observer)
  /** One frame: each observer hears once of what is new to it. No line changes its size after that. */
  const frame = () =>
    act(() => {
      for (const { run, fresh } of observers) {
        const entries = [...fresh].map((target) => ({ target }) as unknown as ResizeObserverEntry)
        fresh.clear()
        if (entries.length > 0) run(entries, {} as ResizeObserver)
      }
    })
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ font: "", measureText: () => ({ width: 8 }) }) as unknown as CanvasRenderingContext2D
  )
  const real = window.getComputedStyle
  vi.spyOn(window, "getComputedStyle").mockImplementation(
    (el) => new Proxy(real(el), { get: (style, key) => (key === "font" ? "13px mono" : Reflect.get(style, key)) })
  )
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(() => [{}] as unknown as DOMRectList)
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    // Figures on a line of their own have a box as wide as the row.
    return { width: this.matches("[data-meta-wrap] > .pk-trace-meta") ? 230 : 60 } as DOMRect
  })
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => 230)
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => 120)

  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  const show = (open: boolean) =>
    act(() =>
      root.render(
        <>
          {/* A run's heading has no target, so the page measures a line before it measures a text. */}
          <TraceLine>
            <TraceTitle>Done</TraceTitle>
          </TraceLine>
          {open && (
            <Trace>
              {["one", "two", "three"].map((name) => (
                <TraceLine key={name}>
                  <TraceIcon />
                  <TraceTitle>Read</TraceTitle>
                  <TraceTarget code>{`src/harbour/lamp-${name}.ts`}</TraceTarget>
                  <TraceMeta>4ms</TraceMeta>
                </TraceLine>
              ))}
            </Trace>
          )}
        </>
      )
    )
  const secondLines = () => host.querySelectorAll("[data-meta-wrap]").length
  show(false)
  frame()
  for (const opening of ["first", "second"]) {
    show(true)
    frame()
    expect(secondLines(), `${opening} opening`).toBe(3)
    // The second line made the row taller, so the browser reports it again. Measured without its
    // second line, the page would be shorter meanwhile, and the browser would pull a view at its end up.
    const touched = vi.spyOn(Element.prototype, "toggleAttribute")
    for (const { run } of observers) {
      const entries = [...host.querySelectorAll(".pk-trace-line")].map((target) => ({ target }) as unknown as ResizeObserverEntry)
      act(() => run(entries, {} as ResizeObserver))
    }
    expect(secondLines(), `${opening} opening, measured again`).toBe(3)
    expect(touched.mock.calls.filter(([name]) => name === "data-meta-wrap")).toEqual([])
    touched.mockRestore()
    show(false)
    frame()
  }
  act(() => root.unmount())
  host.remove()
})

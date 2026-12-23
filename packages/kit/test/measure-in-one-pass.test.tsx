// @vitest-environment jsdom
// A list's rows are measured together: everything is read before anything is written. A row that
// writes before the next one reads has the browser lay the page out again, once per row.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, it, vi } from "vitest"
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceIcon, TraceLine, TraceMeta, TraceTarget, TraceTitle } from "../src/components/trace"

type Pass = { run: (entries: { target: Element }[]) => void; seen: Set<Element> }

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it("reads every row of a list before it writes to one", { timeout: 30_000 }, () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const passes: Pass[] = []
  class Observer {
    pass: Pass
    constructor(run: Pass["run"]) {
      this.pass = { run, seen: new Set() }
      passes.push(this.pass)
    }
    observe(el: Element) {
      this.pass.seen.add(el)
    }
    unobserve() {}
    disconnect() {}
    static toString() {
      return "function ResizeObserver() { [native code] }"
    }
  }
  vi.stubGlobal("ResizeObserver", Observer)
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ font: "", measureText: () => ({ width: 8 }) }) as unknown as CanvasRenderingContext2D
  )
  const real = window.getComputedStyle
  vi.spyOn(window, "getComputedStyle").mockImplementation(
    (el) => new Proxy(real(el), { get: (style, key) => (key === "font" ? "13px mono" : Reflect.get(style, key)) })
  )

  const host = document.createElement("div")
  document.body.append(host)
  const marks = () => host.querySelectorAll("[data-cut], [data-has-lead-icon]").length
  let written = 0
  let reads = 0
  const read = () => {
    reads += 1
    written = Math.max(written, marks())
  }
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(() => {
    read()
    return [{}] as unknown as DOMRectList
  })
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
    read()
    return this.dataset.truncatePart ? 120 : 0
  })
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => {
    read()
    return 180
  })

  const root = createRoot(host)
  act(() =>
    root.render(
      <Trace>
        {Array.from({ length: 5 }, (_, i) => (
          <TraceCollapsible key={i}>
            <TraceCollapsibleTrigger>
              <TraceLine>
                <TraceIcon />
                <TraceTitle>Read</TraceTitle>
                <TraceTarget code>{`src/harbour/lamp-${i}.ts`}</TraceTarget>
                <TraceMeta>4ms</TraceMeta>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>Done</TraceCollapsibleContent>
          </TraceCollapsible>
        ))}
      </Trace>
    )
  )
  const over = (slot: string) => passes.find(({ seen }) => [...seen].some((el) => (el as HTMLElement).dataset.slot === slot))!
  for (const [slot, mark] of [
    ["truncate", "data-cut"],
    ["trace-line", "data-has-lead-icon"],
  ] as const) {
    const { run, seen } = over(slot)
    const before = marks()
    reads = 0
    written = 0
    act(() => run([...seen].map((target) => ({ target }))))
    expect(reads, slot).toBeGreaterThan(5)
    expect(written, `rows of ${slot} written before the last was read`).toBe(before)
    expect(host.querySelectorAll(`[${mark}]`), slot).toHaveLength(5)
  }
  act(() => root.unmount())
  host.remove()
})

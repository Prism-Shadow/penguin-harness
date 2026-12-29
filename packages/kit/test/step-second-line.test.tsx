// @vitest-environment jsdom
// A step whose words and figures don't fit one line puts the figures on a second one, in the frame
// it is drawn in. The line decides by the least width its target publishes, and both are measured
// by observers, which a browser calls in the order they were made.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, it, vi } from "vitest"
import { fakeResize } from "./fake-resize"
import { Tool } from "../src/components/tool"
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceIcon, TraceLine, TraceMeta, TraceTarget, TraceTitle } from "../src/components/trace"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it("gives a step its second line at once, however often the run opens", { timeout: 30_000 }, () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const resize = fakeResize()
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
  for (const opening of ["first", "second"]) {
    show(true)
    expect(secondLines(), `${opening} opening`).toBe(3)
    // The second line made the row taller, so the browser reports it again. Measured without its
    // second line, the page would be shorter meanwhile, and the browser would pull a view at its end up.
    const touched = new MutationObserver(() => {})
    touched.observe(host, { subtree: true, attributeFilter: ["data-meta-wrap"] })
    resize()
    expect(secondLines(), `${opening} opening, measured again`).toBe(3)
    expect(touched.takeRecords()).toEqual([])
    touched.disconnect()
    show(false)
  }
  act(() => root.unmount())
  host.remove()
})

it("measures figures on a second line by the room their parts take, not by hidden words", { timeout: 30_000 }, () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const resize = fakeResize()
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => 400)
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() => 40)
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(() => [{}] as unknown as DOMRectList)
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ left: 0, right: 60, width: 60 }) as DOMRect)
  // A range over the contents counts the hidden words at their full length.
  const real = document.createRange.bind(document)
  vi.spyOn(document, "createRange").mockImplementation(() =>
    Object.assign(real(), { getBoundingClientRect: () => ({ left: 0, right: 900, width: 900 }) as DOMRect })
  )
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  act(() =>
    root.render(
      <TraceLine>
        <TraceIcon />
        <TraceTitle>Read</TraceTitle>
        <TraceTarget><span data-slot="truncate" data-keep="20">lamp.ts</span></TraceTarget>
        <TraceMeta>
          <span style={{ position: "absolute" }}>Elapsed</span>
          <time>4ms</time>
        </TraceMeta>
      </TraceLine>
    )
  )
  const line = host.querySelector(".pk-trace-line")!
  line.setAttribute("data-meta-wrap", "")
  resize()
  // The row has become wide enough: the figures go back beside the title.
  expect(line.hasAttribute("data-meta-wrap")).toBe(false)
  act(() => root.unmount())
  host.remove()
})

it("measures a line again when its time arrives, also when its own box stays the same", { timeout: 30_000 }, async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  fakeResize()
  const frame = () => act(() => Promise.resolve())
  const width = (el: Element) => (el.matches(".pk-trace-meta, .pk-trace-meta *") && !el.textContent ? 0 : 60)
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => 100)
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(() => [{}] as unknown as DOMRectList)
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return { left: 0, right: width(this), width: width(this) } as DOMRect
  })
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  const show = (time: string | null) =>
    act(() =>
      root.render(
        <TraceLine>
          <TraceTitle>Run</TraceTitle>
          <TraceTarget><span data-slot="truncate" data-keep="20">pnpm test</span></TraceTarget>
          <TraceMeta>{time && <time>{time}</time>}</TraceMeta>
        </TraceLine>
      )
    )
  const line = () => host.querySelector(".pk-trace-line")!.hasAttribute("data-meta-wrap")
  show(null)
  await frame()
  expect(line()).toBe(false)
  show("1.3s")
  await frame()
  expect(line()).toBe(true)
  show(null)
  await frame()
  expect(line()).toBe(false)
  act(() => root.unmount())
  host.remove()
})

// The app gives the head and the body of a run slots of its own.
it.each([
  ["the kit's own slots", {}, {}],
  ["slots the app names", { "data-slot": "head" }, { "data-slot": "body" }],
])("leaves the run's heading alone when one of its steps takes a second line: %s", { timeout: 30_000 }, (_, headSlot, bodySlot) => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  fakeResize()
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => 100)
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(() => [{}] as unknown as DOMRectList)
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ left: 0, right: 60, width: 60 }) as DOMRect)
  const host = document.body.appendChild(document.createElement("div"))
  const flags = new MutationObserver(() => {})
  flags.observe(host, { subtree: true, attributeFilter: ["data-head-meta-wrap"] })
  const root = createRoot(host)
  act(() =>
    root.render(
      <TraceCollapsible variant="group" defaultOpen>
        <TraceCollapsibleTrigger {...headSlot}><TraceLine><TraceTitle>Done</TraceTitle></TraceLine></TraceCollapsibleTrigger>
        <TraceCollapsibleContent {...bodySlot}>
          <Tool>
            <TraceCollapsibleTrigger>
              <TraceLine>
                <TraceTitle>Run</TraceTitle>
                <TraceTarget><span data-slot="truncate" data-keep="50">pnpm test</span></TraceTarget>
                <TraceMeta><time>1.3s</time></TraceMeta>
              </TraceLine>
            </TraceCollapsibleTrigger>
          </Tool>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    )
  )
  const [head, step] = host.querySelectorAll(".pk-trace-line")
  expect(step.hasAttribute("data-meta-wrap")).toBe(true)
  expect(head.hasAttribute("data-meta-wrap")).toBe(false)
  expect(host.querySelector("[data-variant=group]")!.hasAttribute("data-head-meta-wrap")).toBe(false)
  expect(flags.takeRecords()).toEqual([])
  act(() => root.unmount())
  host.remove()
})

// The steps under a pinned heading leave room for two lines only while the run carries the flag.
it.each([
  ["the kit's own slots", {}, {}],
  ["slots the app names", { "data-slot": "head" }, { "data-slot": "body" }],
])("tells the run when its own heading takes a second line, and when it goes: %s", { timeout: 30_000 }, (_, headSlot, bodySlot) => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const resize = fakeResize()
  let room = 100
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => room)
  vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(() => 60)
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(() => [{}] as unknown as DOMRectList)
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ left: 0, right: 60, width: 60 }) as DOMRect)
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  act(() =>
    root.render(
      <TraceCollapsible variant="group" defaultOpen>
        <TraceCollapsibleTrigger {...headSlot}>
          <TraceLine>
            <TraceTitle>Done</TraceTitle>
            <TraceMeta>12 steps</TraceMeta>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent {...bodySlot}>steps</TraceCollapsibleContent>
      </TraceCollapsible>
    )
  )
  const line = host.querySelector(".pk-trace-line")!
  const run = host.querySelector("[data-variant=group]")!
  const told = () => [line.hasAttribute("data-meta-wrap"), run.hasAttribute("data-head-meta-wrap")]
  expect(told()).toEqual([true, true])
  room = 600
  resize()
  expect(told()).toEqual([false, false])
  act(() => root.unmount())
  host.remove()
})

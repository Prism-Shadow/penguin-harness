// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useSwapAnimation } from "../src/lib/presence"

// The height glide of `useSwapAnimation`. jsdom lays nothing out, so the test does: a list of 50 px
// rows in a page whose scroller rests at its end. Whenever the page is laid out shorter than it was
// drawn, the browser would take from the scroll position, for good.

// Before the import: the kit reads its durations once, in an idle moment of its own.
vi.hoisted(() => {
  document.documentElement.style.setProperty("--duration-spring-spatial-default", "300ms")
})

const ROW = 50
let root: Root
let host: HTMLDivElement
let glides: { from: number; to: number; now: number; state: string }[]
let shortest: number

const list = () => host.querySelector<HTMLElement>("ul")!
const running = () => glides.findLast((g) => g.state === "running")

function List({ rows }: { rows: number }) {
  const ref = React.useRef<HTMLUListElement>(null)
  useSwapAnimation(ref, rows, { height: true, fade: false })
  return (
    <ul ref={ref} data-rows={rows} />
  )
}

/** Stands before the list, so its effect runs first, and reads the layout there. */
function Neighbour({ rows }: { rows: number }) {
  React.useLayoutEffect(() => void list().getBoundingClientRect(), [rows])
  return null
}

const show = (rows: number) =>
  act(() =>
    root.render(
      <>
        <Neighbour rows={rows} />
        <List rows={rows} />
      </>
    )
  )

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  glides = []
  shortest = Infinity
  vi.stubGlobal("ResizeObserver", undefined)
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {} }))
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const { style, dataset } = this as HTMLElement
    const height = running()?.now ?? (parseFloat(style.height) || Number(dataset.rows) * ROW)
    shortest = Math.min(shortest, height + (parseFloat(style.marginBottom) || 0))
    return { height } as DOMRect
  })
  Element.prototype.animate = function (frames: { height: string[] }) {
    const [from, to] = frames.height.map(parseFloat) as [number, number]
    const glide = { from, to, now: from, state: "running" }
    glides.push(glide)
    return {
      get playState() {
        return glide.state
      },
      cancel: () => void (glide.state = "idle"),
      addEventListener: () => {},
    } as unknown as Animation
  } as unknown as Element["animate"]
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  delete (Element.prototype as { animate?: unknown }).animate
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("a list that glides to its new height", () => {
  it("never lays the page out shorter than it is drawn", () => {
    show(3)
    shortest = Infinity
    show(2)
    expect(glides).toMatchObject([{ from: 150, to: 100 }])
    expect(shortest).toBeGreaterThanOrEqual(150)
    expect(list().style.marginBottom).toBe("")
    expect(list().style.height).toBe("")
  })

  it("stands still where it fills a box of a height of its own", () => {
    // The browser takes the margin's room from an element that fills a column: here all of it.
    host.style.display = "flex"
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const height = this !== host && (this as HTMLElement).style.marginBottom !== "" ? 0 : 710
      return { height, bottom: height } as DOMRect
    })
    show(3)
    show(2)
    expect(glides).toEqual([])
    expect(list().style.marginBottom).toBe("")
  })

  it("goes on from the height drawn when the next change comes mid-glide", () => {
    show(3)
    show(2)
    running()!.now = 120
    show(3)
    expect(glides.at(-1)).toMatchObject({ from: 120, to: 150 })
  })
})

// @vitest-environment jsdom
// A Fold opened at the lower edge of its scroller:
// - What it opens is brought into view while it grows, by as much as it ends below the edge.
// - What is taller than the scroller goes up by half of it at most.
// - The row the trigger stands in never leaves the top: something taller than the scroller shows its
//   beginning.
// - A box that only scrolls sideways is passed over, and a page that is held is left alone.
// - A box that had room at first, and has more in it only by what opens, goes along from there; the
//   page behind a dialog never does.
// - What fits scrolls nothing, folding scrolls nothing, and the person's own scroll ends it.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Fold, FoldContent, FoldTrigger } from "../src/components/fold"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A scroller 200 high, whose fold starts `at` below its upper edge; the trigger is 30 high and
 *  stands `lower` below the start of its head. */
const HEIGHT = 200
let at = 0
let lower = 0
let grown = 0
/** The content's height once open. */
let full = 0
/** What the scroller holds, and the page. */
let inHost = 0
let inPage = 0
let grow: (height: number) => void
let root: Root
let host: HTMLElement
let scrolled: number[]

const box = (top: number, height: number) => ({ top, bottom: top + height, height }) as DOMRect

beforeEach(async () => {
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => (run(), 0))
  scrolled = []
  grown = 0
  lower = 0
  full = 80
  inHost = HEIGHT + 1
  inPage = HEIGHT
  const watching = new Set<() => void>()
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private run: () => void) {}
      observe() {
        watching.add(this.run)
      }
      unobserve() {}
      disconnect() {
        watching.delete(this.run)
      }
    }
  )
  grow = (height) => {
    grown = height
    for (const run of watching) run()
  }
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(HEIGHT)
  // Only the host has more in it than it shows; the box inside it scrolls sideways alone.
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.slot === "fold-content") return full
    if (this === document.documentElement) return inPage
    return this === host ? inHost : HEIGHT
  })
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.dataset.slot === "fold-trigger") return box(at + lower, 30)
    if (this.dataset.slot === "fold-content") return box(at + lower + 30, grown)
    if (this.dataset.slot === "fold") return box(at, lower + 30 + grown)
    return box(0, HEIGHT)
  })
  host = document.body.appendChild(document.createElement("div"))
  host.style.overflowY = "auto"
  host.scrollBy = ((to: ScrollToOptions) => {
    scrolled.push(to.top!)
    at -= to.top!
  }) as typeof host.scrollBy
  root = createRoot(host)
  await act(async () =>
    root.render(
      <div data-testid="sideways" style={{ overflowY: "auto" }}>
        <Fold>
          <div>
            <p>A head</p>
            <FoldTrigger>Details</FoldTrigger>
          </div>
          <FoldContent>Id</FoldContent>
        </Fold>
      </div>
    )
  )
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** The trigger's press, with the frame after it once the content is there. */
const press = async () => {
  const frames: Array<() => void> = []
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => frames.push(run))
  await act(async () => host.querySelector<HTMLElement>('[data-slot="fold-trigger"]')!.click())
  await act(async () => frames.splice(0).forEach((run) => run()))
}

describe("a Fold at the lower edge", () => {
  it("goes along with what it opens, by as much as that ends below the edge", async () => {
    at = 150
    await press()
    grow(20)
    expect(scrolled).toEqual([])
    grow(50)
    grow(80)
    expect(scrolled).toEqual([30, 30])
    expect(at).toBe(90)
  })

  it("keeps the trigger in view when the content is taller than the scroller", async () => {
    at = 60
    full = 1000
    await press()
    grow(900)
    grow(1000)
    expect(at).toBe(0)
  })

  it("goes up by half the scroller at most for what can't be shown whole", async () => {
    at = 170
    full = 1000
    await press()
    grow(60)
    grow(500)
    grow(1000)
    expect(scrolled).toEqual([60, 40])
    expect(at).toBe(70)
  })

  it("holds to that half when the long content arrives after the opening", async () => {
    at = 170
    await press()
    grow(60)
    full = 1000
    grow(1000)
    expect(scrolled).toEqual([60, 40])
  })

  it("keeps the whole head in view when the trigger stands lower in it", async () => {
    at = 80
    lower = 40
    full = 900
    await press()
    grow(900)
    expect(at).toBe(0)
  })

  it.each([
    ["hidden", 0],
    ["visible", 1],
  ])("with no box that scrolls, moves the page only if it can: %s", async (overflow, times) => {
    inPage = HEIGHT + 1
    host.style.overflowY = "visible"
    document.documentElement.style.overflowY = overflow
    Object.defineProperty(document, "scrollingElement", { value: document.documentElement, configurable: true })
    const page = (document.documentElement.scrollBy = vi.fn())
    at = 150
    await press()
    grow(100)
    expect(page).toHaveBeenCalledTimes(times)
    expect(scrolled).toEqual([])
    document.documentElement.style.overflowY = ""
    Reflect.deleteProperty(document, "scrollingElement")
  })

  it.each([
    ["on a page with nothing below", "static", HEIGHT],
    ["in a dialog over a long page", "fixed", HEIGHT * 9],
  ])("finds the box that has more in it only once it opens, %s", async (_, position, page) => {
    host.style.position = position
    Object.defineProperty(document, "scrollingElement", { value: document.documentElement, configurable: true })
    const moved = (document.documentElement.scrollBy = vi.fn())
    inHost = HEIGHT
    inPage = page
    at = 150
    await press()
    grow(20)
    grow(30)
    inHost = HEIGHT + 60
    grow(80)
    expect(scrolled).toEqual([60])
    expect(moved).not.toHaveBeenCalled()
    Reflect.deleteProperty(document, "scrollingElement")
  })

  it("scrolls nothing for what fits, or while it folds", async () => {
    at = 20
    await press()
    grow(100)
    await press()
    at = 190
    grow(60)
    expect(scrolled).toEqual([])
  })

  it("leaves the scroller to the person who scrolls it", async () => {
    at = 150
    await press()
    document.dispatchEvent(new Event("wheel"))
    grow(100)
    expect(scrolled).toEqual([])
  })
})

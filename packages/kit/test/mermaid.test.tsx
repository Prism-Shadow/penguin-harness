// @vitest-environment jsdom
/**
 * A diagram comes to rest, and leaves what is under it alone (`Mermaid`).
 *
 * - Given a drawing that fits the well only without its padding, when the observer hears of every
 *   width the change of padding makes, the padding gives way once and stays so.
 * - Given a diagram that reaches over the upper edge of the box it scrolls in, when it is drawn in
 *   place of its shorter placeholder, the box scrolls by the difference; one wholly on screen
 *   grows downwards.
 * - Given a diagram being laid out, the box it is laid out in is out of the page's flow and not
 *   seen; nothing of it stays, whether the diagram is drawn, does not parse or is gone by then.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { Mermaid } from "../src/components/mermaid"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** What Mermaid does with a source, and the element it is given to lay the diagram out in. */
const mermaid = vi.hoisted(() => ({
  render: async (_id: string, _source: string, _box?: Element) => ({ svg: "" }),
}))
vi.mock("mermaid", () => ({
  default: {
    initialize() {},
    render: (id: string, source: string, box?: Element) => mermaid.render(id, source, box),
  },
}))

/** Where the diagram stands in the box it scrolls in, and how tall its two states are. */
let top = 0
const HEIGHT = { placeholder: 160, drawn: 297.5 }

let host: HTMLDivElement
let root: Root
let observed: { el: Element; hear: ResizeObserverCallback }[]

beforeEach(() => {
  observed = []
  mermaid.render = async () => ({ svg: `<svg viewBox="0 0 700 100"></svg>` })
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private hear: ResizeObserverCallback) {}
      observe(el: Element) {
        observed.push({ el, hear: this.hear })
      }
      unobserve() {}
      disconnect() {}
    },
  )
  Object.defineProperty(SVGElement.prototype, "viewBox", {
    configurable: true,
    get: () => ({ baseVal: { width: 700 } }),
  })
  host = document.createElement("div")
  host.style.overflowY = "auto"
  Object.defineProperties(host, { clientHeight: { value: 600 }, scrollHeight: { value: 5000 } })
  host.scrollTop = 1000
  document.body.append(host)
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this === host) return { top: 0, bottom: 600 } as DOMRect
    const at = top - (host.scrollTop - 1000)
    const drawn = host.querySelector("svg[viewBox]") !== null
    return { top: at, bottom: at + (drawn ? HEIGHT.drawn : HEIGHT.placeholder) } as DOMRect
  })
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  Reflect.deleteProperty(SVGElement.prototype, "viewBox")
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Every test has a source of its own: a drawing seen before is there at once. */
async function draw(source: string) {
  await act(async () => root.render(<Mermaid>{source}</Mermaid>))
  await vi.waitFor(async () => {
    await act(() => new Promise((done) => setTimeout(done, 20)))
    expect(host.querySelector("[data-slot=mermaid-scroller] svg")).not.toBeNull()
  })
}

it("lets the padding give way once, and rests", async () => {
  await draw("flowchart LR\n  A --> B")
  const scroller = host.querySelector<HTMLElement>("[data-slot=mermaid-scroller]")!
  const observers = observed.filter(({ el }) => el === scroller)
  // The drawing's floor is 600 px (12 of its 14 px labels), the well 610.
  const seen: boolean[] = []
  for (let n = 0; n < 6; n += 1) {
    const padding = "tight" in scroller.dataset ? 9 : 32
    const size = (inlineSize: number) => [{ inlineSize, blockSize: 100 }]
    const entry = { target: scroller, borderBoxSize: size(610), contentBoxSize: size(610 - padding) }
    for (const { hear } of observers) hear([entry] as never, {} as ResizeObserver)
    seen.push("tight" in scroller.dataset)
  }
  expect(seen).toEqual([true, true, true, true, true, true])
})

it("keeps what is under it in place when it is drawn across the upper edge", async () => {
  top = -50
  await draw("flowchart LR\n  C --> D")
  expect(host.scrollTop).toBe(1000 + HEIGHT.drawn - HEIGHT.placeholder)
})

it("grows downwards when it is on screen", async () => {
  top = 50
  await draw("flowchart LR\n  E --> F")
  expect(host.scrollTop).toBe(1000)
})

it.each(["is drawn", "does not parse", "is gone by then"])(
  "lays a diagram out beside the page and leaves nothing, when it %s",
  async (end) => {
    const before = [...document.body.children]
    let settle = () => {}
    let box: HTMLElement | undefined
    mermaid.render = (id, _source, given) =>
      new Promise((resolve, reject) => {
        box = given as HTMLElement
        // As Mermaid does it: its element stands in the one it is given, else in the body.
        const own = document.createElement("div")
        own.id = `d${id}`
        ;(box ?? document.body).append(own)
        settle = () =>
          end === "does not parse"
            ? reject(new Error("Parse error"))
            : resolve({ svg: `<svg viewBox="0 0 700 100"></svg>` })
      })
    await act(async () => root.render(<Mermaid>{`flowchart LR\n  G --> ${end.length}`}</Mermaid>))
    await vi.waitFor(() => expect(document.body.children.length).toBe(before.length + 1))
    expect(box?.isConnected).toBe(true)
    expect(getComputedStyle(box!).position).toBe("fixed")
    expect(getComputedStyle(box!).visibility).toBe("hidden")
    if (end === "is gone by then") await act(async () => root.render(null))
    await act(async () => settle())
    await vi.waitFor(() => expect([...document.body.children]).toEqual(before))
  },
)

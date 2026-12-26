// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"
import { GlideHighlight } from "../src/components/glide-highlight"
import { Segmented, SegmentedItem } from "../src/components/segmented"

// The one indicator that slides to the chosen item (lib/indicator.ts). jsdom lays nothing out, so
// every element gets a 40px box and the n-th child of its parent sits at n × 48px.
declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const saved = ["offsetWidth", "offsetHeight"].map(
  (k) => [k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)!] as const
)
const rect = Element.prototype.getBoundingClientRect
const left = (el: Element) => (el.parentElement ? [...el.parentElement.children].indexOf(el) * 48 : 0)
let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const box = { configurable: true, get: () => 40 }
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", box)
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", box)
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const x = left(this)
    return { x, y: 0, left: x, top: 0, right: x + 40, bottom: 40, width: 40, height: 40, toJSON() {} } as DOMRect
  }
})

afterAll(() => {
  for (const [k, d] of saved) Object.defineProperty(HTMLElement.prototype, k, d)
  Element.prototype.getBoundingClientRect = rect
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function render(node: React.ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

/** Records whether the indicator was told to snap (no transition) since the last call. */
function snapWatch(el: Element) {
  const mo = new MutationObserver(() => {})
  mo.observe(el, { attributes: true, attributeFilter: ["data-snap"] })
  return () => mo.takeRecords().length > 0
}

describe("Segmented's sliding chip", () => {
  it("lands on the chosen option at once, then slides to the next one chosen", () => {
    const el = render(
      <Segmented defaultValue="b" aria-label="Range">
        <SegmentedItem value="a">A</SegmentedItem>
        <SegmentedItem value="b">B</SegmentedItem>
        <SegmentedItem value="c">C</SegmentedItem>
      </Segmented>
    )
    const group = el.querySelector<HTMLElement>("[data-slot=segmented]")!
    const chip = el.querySelector<HTMLElement>("[data-slot=segmented-indicator]")!
    // Placed: the options' own chip gives way to it (the CSS gates on data-indicator).
    expect(group.hasAttribute("data-indicator")).toBe(true)
    expect(chip.getAttribute("aria-hidden")).toBe("true")
    const items = el.querySelectorAll<HTMLElement>("[data-slot=segmented-item]")
    const at = (el: Element) => `${left(el) - left(group)}px`
    expect(chip.style.getPropertyValue("--indicator-x")).toBe(at(items[1]))
    expect(chip.style.getPropertyValue("--indicator-w")).toBe("40px")
    const snapped = snapWatch(chip)
    act(() => items[2].click())
    // The MutationObserver callback runs as a microtask.
    return Promise.resolve().then(() => {
      expect(chip.style.getPropertyValue("--indicator-x")).toBe(at(items[2]))
      expect(at(items[2])).not.toBe(at(items[1]))
      expect(snapped()).toBe(false)
    })
  })
})

describe("GlideHighlight's rest", () => {
  it("follows the rest item when it moves while the pointer is away", async () => {
    const el = render(
      <GlideHighlight restSelector="[aria-current=page]">
        <a href="#">One</a>
        <a href="#" aria-current="page">
          Two
        </a>
        <a href="#">Three</a>
      </GlideHighlight>
    )
    await act(async () => {})
    const fill = el.querySelector<HTMLElement>("[data-slot=glide-highlight-fill]")!
    expect(fill.style.getPropertyValue("--indicator-x")).toBe("96px")
    const links = el.querySelectorAll("a")
    await act(async () => {
      links[1].removeAttribute("aria-current")
      links[2].setAttribute("aria-current", "page")
    })
    expect(fill.style.getPropertyValue("--indicator-x")).toBe("144px")
  })
})

// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { Segmented, SegmentedItem } from "../src/components/segmented"

// A choice too narrow for one row wraps between its options, into even rows. jsdom lays nothing
// out: here an option is as wide as its label (10px a character), and the well as its room.
declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const GAP = 3
const PAD = 3
let room = 1000
let root: Root | null = null
let host: HTMLDivElement
let resized: Array<{ run: () => void; watched: Set<Element> }> = []
/** Pixels to a character: another font has other widths. */
let advance = 10
/** How far the raised chip reaches: it keeps its place of before until it is moved. */
let chip = 0
/** What whole pixels take from the well: each option is rounded up and the well down. */
let lost = 0

const isWell = (el: Element) => el.getAttribute("data-slot") === "segmented"
const items = (el: Element) => [...el.querySelectorAll("[data-slot=segmented-item]")]
const wide = (el: Element) => el.textContent!.length * advance
/** One row of options, all as wide as the widest. */
const oneRow = (el: Element) => {
  const all = items(el)
  return all.length * Math.max(...all.map(wide)) + (all.length - 1) * GAP + 2 * PAD
}
const saved = {
  clientWidth: Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")!,
  scrollWidth: Object.getOwnPropertyDescriptor(Element.prototype, "scrollWidth")!,
  offsetLeft: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetLeft")!,
  offsetWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth")!,
  rect: Element.prototype.getBoundingClientRect,
}

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Object.defineProperty(Element.prototype, "clientWidth", {
    configurable: true,
    get(this: Element) {
      return isWell(this) ? Math.min(room, this.hasAttribute("data-wrap") ? room : oneRow(this) - lost) : 0
    },
  })
  Object.defineProperty(Element.prototype, "scrollWidth", {
    configurable: true,
    get(this: Element) {
      return isWell(this) ? Math.max(this.clientWidth, chip, this.hasAttribute("data-wrap") ? 0 : oneRow(this)) : 0
    },
  })
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get(this: HTMLElement) {
      const well = this.parentElement
      return well && isWell(well) && items(well).includes(this) ? Math.max(...items(well).map(wide)) : 0
    },
  })
  Object.defineProperty(HTMLElement.prototype, "offsetLeft", {
    configurable: true,
    get(this: HTMLElement) {
      const at = this.parentElement ? items(this.parentElement).indexOf(this) : -1
      return at < 0 ? 0 : PAD + at * (this.offsetWidth + GAP)
    },
  })
  Element.prototype.getBoundingClientRect = function (this: Element) {
    return new DOMRect(0, 0, wide(this), 20)
  }
})

afterAll(() => {
  Object.defineProperty(Element.prototype, "clientWidth", saved.clientWidth)
  Object.defineProperty(Element.prototype, "scrollWidth", saved.scrollWidth)
  Object.defineProperty(HTMLElement.prototype, "offsetLeft", saved.offsetLeft)
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", saved.offsetWidth)
  Element.prototype.getBoundingClientRect = saved.rect
})

beforeEach(() => {
  resized = []
  advance = 10
  chip = 0
  lost = 0
  vi.stubGlobal(
    "ResizeObserver",
    class {
      watched = new Set<Element>()
      constructor(callback: () => void) {
        resized.push({ run: callback, watched: this.watched })
      }
      observe(el: Element) {
        this.watched.add(el)
      }
      unobserve() {}
      disconnect() {}
    }
  )
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root?.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function show(labels: string[]) {
  act(() =>
    root!.render(
      <Segmented defaultValue={labels[0]!} aria-label="Range" style={{ columnGap: GAP, paddingLeft: PAD }}>
        {labels.map((label) => (
          <SegmentedItem key={label} value={label}>
            {label}
          </SegmentedItem>
        ))}
      </Segmented>
    )
  )
  return host.querySelector<HTMLElement>("[data-slot=segmented]")!
}
/** The columns it wrapped into, or null on one row. */
const cols = (el: HTMLElement) => (el.hasAttribute("data-wrap") ? el.style.getPropertyValue("--cols") : null)
const resize = (to: number) => {
  room = to
  act(() => resized.forEach(({ run }) => run()))
}

describe("a Segmented too narrow for its options", () => {
  it("stays on one row while every label fits", () => {
    room = 1000
    expect(cols(show(["Light", "Dark", "System"]))).toBeNull()
  })

  it("stays on one row when only the rounding to whole pixels says it is too wide", () => {
    room = 1000
    lost = 1.24
    expect(cols(show(["All", "Blocked", "Overdue", "Waiting"]))).toBeNull()
  })

  it("wraps between options, into rows as even as they come", () => {
    // Five of 50px: 268 in a row. Four fit in 230, but 3 + 2 is evener than 4 + 1.
    room = 230
    expect(cols(show(["Small", "Tiny", "Mid", "Large", "Huge"]))).toBe("3")
    // Four of 50px: two fit in 120, so two rows of two; one fits in 60, so a column.
    act(() => root!.render(null))
    room = 160
    expect(cols(show(["Small", "Tiny", "Mid", "Large"]))).toBe("2")
    act(() => root!.render(null))
    room = 60
    expect(cols(show(["Small", "Tiny", "Mid", "Large"]))).toBe("1")
  })

  it("goes back to one row when the room is there again, and wraps once more when it is gone", () => {
    room = 1000
    const el = show(["Light", "Dark", "System"])
    resize(150)
    expect(cols(el)).toBe("2")
    resize(1000)
    expect(cols(el)).toBeNull()
    resize(150)
    expect(cols(el)).toBe("2")
  })

  it("stands on one row while the raised chip still reaches past it", () => {
    room = 1000
    const el = show(["This period", "Last period"])
    chip = 230
    show(["12", "11"])
    expect(cols(el)).toBeNull()
    chip = 354
    resize(354)
    expect(cols(el)).toBeNull()
  })

  it("measures again when its labels change", () => {
    room = 150
    const el = show(["On", "Off", "Auto"])
    expect(cols(el)).toBeNull()
    expect(cols(show(["Always", "Never", "Automatic"]))).toBe("1")
    expect(el.isConnected).toBe(true)
    expect(cols(show(["On", "Off", "Auto"]))).toBeNull()
  })

  it("measures again when a font arrives that sets its labels wider", () => {
    // Across the full width the well keeps its own size: only its options grow.
    room = 200
    const el = show(["Light", "Dark", "System"])
    expect(cols(el)).toBeNull()
    advance = 12
    act(() => resized.filter(({ watched }) => watched.has(items(el)[0]!)).forEach(({ run }) => run()))
    expect(cols(el)).toBe("2")
  })
})

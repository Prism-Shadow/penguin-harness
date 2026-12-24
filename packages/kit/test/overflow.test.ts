// @vitest-environment jsdom
// A line cut by less than a pixel is cut: `scrollWidth` and `clientWidth` are whole pixels and miss it.
import { afterEach, describe, expect, it } from "vitest"
import { overflowPx } from "../src/lib/text"

/** jsdom lays nothing out: a box of `room` px (its edges included) around a text of `text` px. */
function line({ room, text, padding = 0 }: { room: number; text: number; padding?: number }) {
  const el = document.createElement("span")
  el.textContent = "a name"
  el.style.padding = `0 ${padding}px`
  document.body.append(el)
  Object.defineProperty(el, "clientWidth", { value: Math.round(room) })
  Object.defineProperty(el, "scrollWidth", { value: Math.max(Math.round(room), Math.round(text + 2 * padding)) })
  el.getBoundingClientRect = () => ({ width: room }) as DOMRect
  Range.prototype.getBoundingClientRect = () => ({ width: text }) as DOMRect
  return el
}

const own = Object.getOwnPropertyDescriptor(Range.prototype, "getBoundingClientRect")
afterEach(() => {
  document.body.replaceChildren()
  if (own) Object.defineProperty(Range.prototype, "getBoundingClientRect", own)
  else delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect
})

describe("overflowPx", () => {
  it("sees a text a hair too long, which whole pixels call as long as its room", () => {
    expect(overflowPx(line({ room: 419, text: 419.28 }))).toBeCloseTo(0.28)
    expect(overflowPx(line({ room: 418.73, text: 420 }))).toBeCloseTo(1.27)
  })
  it("says 0 for a text that fits, also where layout's own rounding differs", () => {
    expect(overflowPx(line({ room: 420, text: 420 }))).toBe(0)
    expect(overflowPx(line({ room: 420, text: 420.02 }))).toBe(0)
    expect(overflowPx(line({ room: 420, text: 300 }))).toBe(0)
  })
  it("leaves the padding out of the room", () => {
    expect(overflowPx(line({ room: 100, text: 80, padding: 10 }))).toBe(0)
    expect(overflowPx(line({ room: 100, text: 80.5, padding: 10 }))).toBeCloseTo(0.5)
  })
  it("takes the whole pixels where they already say more than one", () => {
    expect(overflowPx(line({ room: 100, text: 140 }))).toBe(40)
  })
  it("says 0 for an empty box", () => {
    const el = line({ room: 100, text: 0 })
    el.replaceChildren()
    expect(overflowPx(el)).toBe(0)
  })
})

// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { ClampedText, ClampedTextContent, ClampedTextTrigger } from "../src/components/clamped-text"

// "Show more" is a row of its own: drawn a frame after its text, it pushes the page below it. A
// ResizeObserver answers too late for the first frame, so here it never answers. jsdom lays nothing
// out: a text is one line for every 10 characters, and a clamped box holds two of them.
let root: Root
let host: HTMLDivElement
/** Reads of the layout and writes to a text's style, in the order they came. */
let passes: string[]

const lines = (el: Element) => Math.ceil(el.textContent!.length / 10)
const isText = (el: Element) => el.getAttribute("data-slot") === "clamped-text-content"

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  passes = []
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) {
    if (!isText(this)) return 0
    passes.push(host.querySelector("button") ? "read after a toggle" : "read")
    return lines(this) * 20
  })
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(function (this: Element) {
    return isText(this) ? Math.min(lines(this), 2) * 20 : 0
  })
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const show = (...texts: string[]) =>
  act(() =>
    root.render(
      texts.map((text, i) => (
        <ClampedText key={i} lines={2}>
          <ClampedTextContent>{text}</ClampedTextContent>
          <ClampedTextTrigger />
        </ClampedText>
      ))
    )
  )
const toggles = () => host.querySelectorAll("[data-slot=clamped-text-trigger]").length

const LONG = "A mission that runs over more than its two lines."

it("has Show more from the first frame, and only where the text is cut", () => {
  show(LONG, "Short.")
  expect(toggles()).toBe(1)
})

it("follows a text that changes while its box keeps its height", () => {
  show("Just on two lines.")
  expect(toggles()).toBe(0)
  show(LONG)
  expect(toggles()).toBe(1)
  show("Short.")
  expect(toggles()).toBe(0)
})

it("measures the texts that come together before it draws a toggle", () => {
  show(LONG, LONG, LONG)
  expect(toggles()).toBe(3)
  expect(passes).toEqual(["read", "read", "read"])
})

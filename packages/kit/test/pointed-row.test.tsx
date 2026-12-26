// @vitest-environment jsdom
/** Which row of a MessageScroller lights up: the one that is pointed at, not one that slides past. */
import * as React from "react"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  MessageScroller, MessageScrollerContent, MessageScrollerFrame, MessageScrollerProvider, MessageScrollerViewport,
  TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceLine, TraceTitle,
} from "../src/index"

const globals = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
globals.IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
const view = () => host.querySelector<HTMLElement>('[data-slot="message-scroller-viewport"]')!
const rows = () => [...host.querySelectorAll<HTMLElement>(".pk-trace-collapsible-trigger")]
const titles = () => [...host.querySelectorAll<HTMLElement>(".pk-trace-title")]
/** The numbers of the rows that light up. */
const lit = () => rows().flatMap((row, i) => (row.hasAttribute("data-pointed") ? [i] : []))

const fire = (el: Element, type: string, at: [number, number], pointerType = "mouse") => {
  const event = new MouseEvent(type, { bubbles: type !== "pointerleave", clientX: at[0], clientY: at[1] })
  Object.defineProperty(event, "pointerType", { value: pointerType })
  el.dispatchEvent(event)
}
/** The person moves the pointer onto a row: the browser says `over`, then `move`. */
const point = (i: number, at: [number, number]) => {
  fire(titles()[i], "pointerover", at)
  fire(titles()[i], "pointermove", at)
}
/** The list slides and a row comes under the pointer, which stays: `over` alone. */
const pass = (i: number, at: [number, number]) => fire(titles()[i], "pointerover", at)

const list = [0, 1, 2, 3].map((i) => (
  <TraceCollapsible key={i}>
    <TraceCollapsibleTrigger><TraceLine><TraceTitle>{`Step ${i}`}</TraceTitle></TraceLine></TraceCollapsibleTrigger>
    {i < 3 && <TraceCollapsibleContent>Text</TraceCollapsibleContent>}
  </TraceCollapsible>
))
const SCROLLERS = {
  MessageScrollerViewport: (
    <MessageScrollerProvider>
      <MessageScroller>
        <MessageScrollerViewport><MessageScrollerContent>{list}</MessageScrollerContent></MessageScrollerViewport>
      </MessageScroller>
    </MessageScrollerProvider>
  ),
  // The one a conversation of the app is drawn in.
  MessageScrollerFrame: <MessageScrollerFrame>{list}</MessageScrollerFrame>,
}

describe.each(Object.entries(SCROLLERS))("%s", (_name, scroller) => {
  beforeEach(async () => {
    vi.useFakeTimers()
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
    await act(async () => root.render(scroller))
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  describe("the row the pointer points at", () => {
    it("lights up at once when the pointer moves onto it, and goes out as the pointer leaves", () => {
      point(0, [10, 10])
      expect(lit()).toEqual([0])
      point(1, [10, 40])
      expect(lit()).toEqual([1])
      fire(view(), "pointerleave", [10, 400])
      expect(lit()).toEqual([])
      vi.runAllTimers()
      expect(lit()).toEqual([])
    })

    it("goes out as the list takes it away from a resting pointer, and no row on the way lights up", () => {
      let top = 0
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ top }) as DOMRect)
      point(0, [10, 10])
      for (let frame = 0; frame < 60; frame++) {
        top -= 20
        pass(1 + (frame % 2), [10, 10])
        expect(lit()).toEqual([])
        vi.advanceTimersByTime(16)
        expect(lit()).toEqual([])
      }
      // The list has come to rest: the row that is there now lights up.
      pass(2, [10, 10])
      vi.advanceTimersByTime(200)
      expect(lit()).toEqual([2])
      expect(vi.getTimerCount()).toBe(0)
    })

    it("stays lit while the list slides and the row is still under the pointer", () => {
      let top = 0
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ top }) as DOMRect)
      point(0, [10, 10])
      for (const part of [rows()[0], titles()[0], rows()[0]]) {
        top -= 4
        fire(part, "pointerover", [10, 10])
        expect(lit()).toEqual([0])
        vi.advanceTimersByTime(16)
      }
      vi.runAllTimers()
      expect(lit()).toEqual([0])
    })

    it("does not take a row that still slides under the pointer for one that has come to rest", () => {
      let top = 0
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ top }) as DOMRect)
      point(0, [10, 10])
      pass(1, [10, 10])
      for (let i = 0; i < 20; i++) {
        top -= 1
        vi.advanceTimersByTime(60)
        expect(lit()).toEqual([])
      }
      vi.advanceTimersByTime(200)
      expect(lit()).toEqual([1])
    })

    it("counts a real move and a press at once, also while the list slides", () => {
      point(0, [10, 10])
      pass(1, [10, 10])
      point(2, [11, 10])
      expect(lit()).toEqual([2])
      pass(1, [11, 10])
      fire(titles()[1], "pointerdown", [11, 10])
      expect(lit()).toEqual([1])
    })

    it("lights no row that has nothing to open, none under a finger, and none that has gone", () => {
      point(3, [10, 10])
      expect(rows()[3].hasAttribute("data-static")).toBe(true)
      expect(lit()).toEqual([])
      for (const type of ["pointerover", "pointermove", "pointerdown"]) fire(titles()[0], type, [10, 20], "touch")
      vi.runAllTimers()
      expect(lit()).toEqual([])
      pass(1, [10, 10])
      const gone = rows()[1]
      gone.remove()
      vi.runAllTimers()
      expect(gone.hasAttribute("data-pointed")).toBe(false)
    })
  })

  describe("the styles of a pointed row", () => {
    const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8")
    const css = read("../src/styles/base.css")

    it("read the mark inside a MessageScroller and the pointer everywhere else", () => {
      const [row, line] = [rows()[0], host.querySelector(".pk-trace-line")!]
      expect(row.className).toContain("pointed:text-foreground")
      expect(line.className).toContain("in-pointed:text-foreground")
      for (const el of [row, line]) expect(el.className).not.toMatch(/(^|\s)(hover:|in-\[[^\]]*hover)/)
      const variant = (name: string) => css.slice(css.indexOf(`@custom-variant ${name} {`)).split("\n}\n")[0]
      expect(variant("pointed")).toContain("&:where([data-pointed], :hover:not(.pk-message-scroller-viewport *))")
      expect(variant("in-pointed")).toContain("button:hover:not(.pk-message-scroller-viewport .pk-trace-collapsible-trigger), [data-pointed]")
    })
  })
})

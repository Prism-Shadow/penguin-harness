// @vitest-environment jsdom
/**
 * Endless animations nobody sees stand still (lib/out-of-sight.ts).
 * - Given a running mark that is scrolled away, it is marked as out of sight, and no longer when it
 *   is back.
 * - Given an element that also starts something that ends (a page's way out), it is never held.
 * - Given an element that a scroll moves, it is never looked at.
 * - Given the light over a line, only its band is watched: the words stop and go with it.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { KitProvider } from "../src/components/kit-provider"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const watched = new Set<Element>()
let look: (entries: Partial<IntersectionObserverEntry>[]) => void
vi.stubGlobal(
  "IntersectionObserver",
  class {
    constructor(callback: typeof look) {
      look = callback
    }
    observe = (el: Element) => watched.add(el)
    unobserve = (el: Element) => watched.delete(el)
  }
)

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  act(() => root.render(<KitProvider>{null}</KitProvider>))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  watched.clear()
})

/** An element that runs these animations, by their number of turns; one of them has just begun. */
function running(...turns: number[]): HTMLElement {
  const el = document.body.appendChild(document.createElement("i"))
  el.getAnimations = () => turns.map((iterations) => ({ effect: { target: el, getTiming: () => ({ iterations }) } }) as never)
  begin(el)
  return el
}
const begin = (el: Element) => el.dispatchEvent(new Event("animationstart", { bubbles: true }))
const see = (el: Element, isIntersecting: boolean) => look([{ target: el, isIntersecting }])
const held = (el: Element) => el.hasAttribute("data-out-of-sight")

it("holds an endless animation while its element is out of sight", () => {
  const mark = running(Infinity)
  see(mark, true)
  expect(held(mark)).toBe(false)
  see(mark, false)
  expect(held(mark)).toBe(true)
  see(mark, true)
  expect(held(mark)).toBe(false)
})

it("never holds what ends, also where it starts beside an endless one", () => {
  const leaving = running(1)
  see(leaving, false)
  expect(held(leaving)).toBe(false)
  expect(watched.has(leaving)).toBe(false)

  const mark = running(Infinity)
  see(mark, false)
  mark.getAnimations = () => leaving.getAnimations().map(() => ({ effect: { target: mark, getTiming: () => ({ iterations: 1 }) } }) as never)
  begin(mark)
  expect(held(mark)).toBe(false)
  see(mark, false)
  expect(held(mark)).toBe(false)
})

it("forgets an element that is gone, and leaves the words under a light to its band", () => {
  const gone = running(Infinity)
  gone.remove()
  see(gone, false)
  expect(watched.has(gone)).toBe(false)

  const words = document.body.appendChild(document.createElement("span"))
  words.dataset.shimmer = "text"
  begin(words)
  expect(watched.has(words)).toBe(false)
})

it("leaves alone what a scroll moves, however often that starts", () => {
  const moved = document.body.appendChild(document.createElement("div"))
  moved.setAttribute("data-moved-by-scroll", "")
  begin(moved)
  expect(watched.has(moved)).toBe(false)
})

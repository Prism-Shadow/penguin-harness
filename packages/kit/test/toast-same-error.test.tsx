// @vitest-environment jsdom
/**
 * Given an error that stands, when the same words are said again, there still is one toast, and its
 * time starts anew (toast.tsx); other words, or another description, make a second one.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { Toaster, toast } from "../src/components/toast"

let root: Root
beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers()
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.spyOn(document, "hasFocus").mockReturnValue(true)
  root = createRoot(document.body.appendChild(document.createElement("div")))
  await act(async () => root.render(<Toaster />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const say = (what: () => unknown) => act(async () => void what())
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
/** How many toasts are on screen, without those that are on their way out. */
const shown = () => document.querySelectorAll("[data-slot=toast]:not([data-ending-style])").length

it("shows the same error once, its time started anew", async () => {
  await say(() => toast.error("Not saved"))
  await wait(4_000)
  await say(() => toast.add({ type: "error", title: "Not saved" }))
  expect(shown()).toBe(1)
  await wait(4_000)
  expect(shown()).toBe(1)
  await wait(2_000)
  expect(shown()).toBe(0)
})

it("keeps two different errors apart, and says a success as often as it happens", async () => {
  await say(() => toast.error("Not saved"))
  await say(() => toast.error("Not saved", { description: "The disk is full." }))
  await say(() => toast.success("Saved"))
  await say(() => toast.success("Saved"))
  expect(shown()).toBe(4)
})

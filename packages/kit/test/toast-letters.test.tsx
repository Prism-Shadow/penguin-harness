// @vitest-environment jsdom
/**
 * A toast comes once its letters are loaded (components/toast.tsx).
 *
 * - Given letters the page has shown already, or a browser that can't tell, when a toast is added,
 *   then it is there at once.
 * - Given letters that are still to load, then it comes when they are there, or after a short while.
 * - Given one that waits, when it is changed, added again or closed, then it comes once as it is by
 *   then, or never.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { Toaster, toast } from "../src/components/toast"

let root: Root
let loaded: () => void
const fonts = { check: vi.fn(() => false), load: vi.fn(() => new Promise<unknown>((done) => (loaded = () => done([])))) }
const shown = () => [...document.querySelectorAll("[data-slot=toast-title]")].map((title) => title.textContent)

beforeEach(async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  Object.defineProperty(document, "fonts", { configurable: true, value: fonts })
  fonts.check.mockReturnValue(false)
  root = createRoot(document.body.appendChild(document.createElement("div")))
  await act(async () => root.render(<Toaster />))
})
afterEach(async () => {
  await act(async () => toast.close())
  await act(async () => root.unmount())
  document.body.replaceChildren()
  delete (document as { fonts?: unknown }).fonts
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it("is there at once with letters the page has", async () => {
  fonts.check.mockReturnValue(true)
  await act(async () => void toast("Saved"))
  expect(shown()).toEqual(["Saved"])
  expect(fonts.load).not.toHaveBeenCalled()
})

it("comes when its letters are there", async () => {
  await act(async () => void toast("Saved"))
  expect(shown()).toEqual([])
  await act(async () => loaded())
  expect(shown()).toEqual(["Saved"])
})

it("does not wait long for them", async () => {
  vi.useFakeTimers()
  await act(async () => void toast("Saved"))
  await act(async () => vi.advanceTimersByTime(100))
  expect(shown()).toEqual(["Saved"])
  await act(async () => loaded())
  expect(shown()).toEqual(["Saved"])
})

it("comes as it is by then", async () => {
  await act(async () => {
    const id = toast("Saving")
    toast.update(id, { title: "Saved" })
  })
  await act(async () => loaded())
  expect(shown()).toEqual(["Saved"])
})

it("comes once when it is added again", async () => {
  await act(async () => void toast("First", { id: "one" }))
  const first = loaded
  await act(async () => void toast("Second", { id: "one" }))
  await act(async () => first())
  expect(shown()).toEqual([])
  await act(async () => loaded())
  expect(shown()).toEqual(["Second"])
})

it("never comes once it is closed, and says so", async () => {
  const onClose = vi.fn()
  await act(async () => {
    const id = toast("Saved", { onClose })
    toast.close(id)
  })
  await act(async () => loaded())
  expect(shown()).toEqual([])
  expect(onClose).toHaveBeenCalledOnce()
})

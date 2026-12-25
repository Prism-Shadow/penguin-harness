// @vitest-environment jsdom
/**
 * How long a toast stays, and when two are one (toast.tsx).
 *
 * - Given a success and an error, when the Toaster's time is over, the success is gone and the error
 *   stays until it is closed. A `duration` in the call wins for both.
 * - Given an error that stands, when the same words are said again, there still is one toast; other
 *   words make a second one.
 * - Given a toast that was an error, when the same toast says success, it goes after its time.
 * - Given a promise that fails, its error stays.
 * - Given a toast with an action, it stays, and goes once the action was pressed.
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
/** The titles on screen, newest first, without those that are on their way out. */
const shown = () =>
  [...document.querySelectorAll("[data-slot=toast]:not([data-ending-style]) [data-slot=toast-title]")].map(
    (title) => title.textContent
  )

it("keeps an error until it is closed, and lets a success go", async () => {
  await say(() => toast.success("Saved"))
  await say(() => toast.error("Not saved"))
  await wait(6_000)
  expect(shown()).toEqual(["Not saved"])
  await wait(600_000)
  expect(shown()).toEqual(["Not saved"])
  await say(() => toast.error("Shortly", { duration: 1_000 }))
  await wait(1_500)
  expect(shown()).toEqual(["Not saved"])
})

it("shows the same error once", async () => {
  await say(() => toast.error("Not saved"))
  await say(() => toast.add({ type: "error", title: "Not saved" }))
  expect(shown()).toEqual(["Not saved"])
  await say(() => toast.error("Not saved", { description: "The disk is full." }))
  expect(shown()).toHaveLength(2)
})

it("lets a toast go that turned from an error into a success", async () => {
  await say(() => toast.error("Not saved", { id: "save" }))
  await say(() => toast.success("Saved", { id: "save" }))
  expect(shown()).toEqual(["Saved"])
  await wait(6_000)
  expect(shown()).toEqual([])
})

it("keeps the error of a promise", async () => {
  await say(() => toast.promise(Promise.reject(new Error("no")), { loading: "Saving", success: "Saved" }).catch(() => {}))
  await say(() => toast.promise(Promise.reject(new Error("no")), { loading: "Sending", success: "Sent", error: "Not sent" }).catch(() => {}))
  await wait(60_000)
  expect(shown()).toHaveLength(2)
})

it("keeps a toast with an action, and closes it with the press", async () => {
  const open = vi.fn()
  await say(() => toast.success("Exported", { action: { label: "Open", onClick: open } }))
  await wait(60_000)
  expect(shown()).toEqual(["Exported"])
  await act(async () => document.querySelector<HTMLElement>("[data-slot=toast-action]")!.click())
  expect(open).toHaveBeenCalledOnce()
  expect(shown()).toEqual([])
})

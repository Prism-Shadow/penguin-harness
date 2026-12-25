// @vitest-environment jsdom
/** The room of a Workbench page's scroll bar, noted for the veils (src/workbench/page-bar.ts). */
import { afterEach, expect, it, vi } from "vitest"
import { notePageBar } from "../src/workbench/page-bar"

const root = document.documentElement
afterEach(() => vi.unstubAllGlobals())

it("notes the bar's room, and holds it while the parts keep the room without a bar", async () => {
  let measure = () => {}
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        measure = callback
      }
      observe() {}
      disconnect() {}
    }
  )
  // jsdom doesn't know the property.
  let gutter = ""
  Object.defineProperty(root.style, "scrollbarGutter", { get: () => gutter })
  const wide = (width: number) => vi.spyOn(root, "clientWidth", "get").mockReturnValue(width)
  const noted = async () => {
    root.style.setProperty("--told", gutter)
    await Promise.resolve()
    return [root.hasAttribute("data-bar-room-kept"), root.style.getPropertyValue("--page-bar")]
  }
  const stop = notePageBar()
  wide(window.innerWidth - 15)
  measure()
  expect(await noted()).toEqual([false, "15px"])

  gutter = "stable"
  wide(window.innerWidth)
  measure()
  expect(await noted()).toEqual([true, "15px"])

  gutter = ""
  measure()
  expect(await noted()).toEqual([false, "0px"])
  stop()
})

// @vitest-environment jsdom
/** The room of a Workbench page's scroll bar, noted for the veils (src/workbench/page-bar.ts). */
import { afterEach, expect, it, vi } from "vitest"
import { notePageBar } from "../src/workbench/page-bar"

const root = document.documentElement
afterEach(() => vi.unstubAllGlobals())

it("notes the bar's room, and holds it while a veil has taken the bar away", () => {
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
  const wide = (width: number) => vi.spyOn(root, "clientWidth", "get").mockReturnValue(width)
  const noted = () => [root.hasAttribute("data-page-bar"), root.style.getPropertyValue("--page-bar")]
  notePageBar()
  wide(window.innerWidth - 15)
  measure()
  expect(noted()).toEqual([true, "15px"])

  root.style.overflowY = "hidden"
  wide(window.innerWidth)
  measure()
  expect(noted()).toEqual([true, "15px"])

  root.style.overflowY = ""
  measure()
  expect(noted()).toEqual([false, "0px"])
})

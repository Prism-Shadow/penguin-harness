// @vitest-environment jsdom
/**
 * The room a page frame keeps for its scrollbar (page-header.tsx, `PageFrame`).
 *
 * Given the app's first page frame,
 * When it has mounted and no observer has told anything yet,
 * Then it has the scrollbar's room already, so its first paint is right;
 * and a frame after it starts with that room, without laying the page out to read it.
 *
 * Given two page frames, and scrollbars that become wider,
 * When the browser has laid them out,
 * Then each of them keeps the new room, and a frame mounted later starts with it;
 * and a frame that is hidden, and so has no width, keeps the room it had.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterAll, beforeAll, expect, it, vi } from "vitest"

let scrollbar = 11
let PageFrame: typeof import("../src")["PageFrame"]
let root: Root
const host = document.createElement("div")

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor() {
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  ;({ PageFrame } = await import("../src/components/page-header"))
  document.body.append(host)
  root = createRoot(host)
})
afterAll(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const frames = () => [...host.querySelectorAll<HTMLElement>('[data-slot="page-frame"]')]
const rooms = () => frames().map((frame) => frame.style.getPropertyValue("--frame-scrollbar"))

it("has the scrollbar's room before the first paint, and reads it there once", () => {
  const read = vi.fn(() => 800)
  const own = (["offsetWidth", "clientWidth"] as const).map(
    (name) => [name, Object.getOwnPropertyDescriptor(name === "offsetWidth" ? HTMLElement.prototype : Element.prototype, name)!] as const
  )
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: read })
  Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get: () => 800 - scrollbar })
  try {
    act(() => root.render(<PageFrame key="a" />))
    expect(rooms()).toEqual(["11px"])
    act(() => root.render(["a", "b"].map((key) => <PageFrame key={key} />)))
    expect(rooms()).toEqual(["11px", "11px"])
    expect(read).toHaveBeenCalledTimes(1)
  } finally {
    Object.defineProperty(HTMLElement.prototype, ...own[0]!)
    Object.defineProperty(Element.prototype, ...own[1]!)
  }
})

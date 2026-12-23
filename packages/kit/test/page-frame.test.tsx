// @vitest-environment jsdom
/**
 * The room a page frame keeps for its scrollbar (page-header.tsx, `PageFrame`).
 *
 * Given two page frames that mount together, each with a scrollbar beside its column,
 * When the browser has laid them out,
 * Then each of them keeps the scrollbar's room, and a frame mounted later starts with it;
 * and a frame that is hidden, and so has no width, keeps the room it had.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterAll, beforeAll, expect, it, vi } from "vitest"

const SCROLLBAR = 11
let laidOut: (elements: Element[], width: number) => void
let PageFrame: typeof import("../src")["PageFrame"]
let root: Root
const host = document.createElement("div")

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(tell: (entries: unknown[]) => void) {
        laidOut = (elements, width) =>
          tell(
            elements.map((target) => {
              Object.defineProperty(target, "offsetWidth", { configurable: true, value: width })
              Object.defineProperty(target, "clientWidth", {
                configurable: true,
                value: Math.max(0, width - SCROLLBAR),
              })
              // A padded frame: its content box is narrower than its scrollbar leaves it.
              return {
                target,
                borderBoxSize: [{ inlineSize: width }],
                contentBoxSize: [{ inlineSize: Math.max(0, width - SCROLLBAR - 24) }],
              }
            })
          )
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

it("keeps the scrollbar's room on every frame, whichever mounted together", () => {
  act(() => root.render(["a", "b"].map((key) => <PageFrame key={key} />)))
  laidOut(frames(), 800)
  expect(rooms()).toEqual(["11px", "11px"])

  act(() => root.render(["a", "b", "c"].map((key) => <PageFrame key={key} />)))
  expect(rooms()).toEqual(["11px", "11px", "11px"])

  laidOut(frames(), 0)
  expect(rooms()).toEqual(["11px", "11px", "11px"])
})

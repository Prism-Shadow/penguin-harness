// @vitest-environment jsdom
// Rows of a list without motion (`animate={false}`) are not measured as others come and go; the
// first change that is shown again moves them.
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { MotionItem, MotionList } from "../src/components/motion-list"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const HEIGHT = 20
const measured = vi.fn()
const original = HTMLElement.prototype.getBoundingClientRect
let host: HTMLElement
let root: ReturnType<typeof createRoot>
// Noted as it shows: on a busy machine a row can be there before the test looks.
const farthest = new Map<string, number>()
const note = () => {
  styles.takeRecords()
  for (const { dataset, style } of host.querySelectorAll<HTMLElement>("[data-row]")) {
    const down = parseFloat(style.transform.split(",")[1] ?? "0")
    if (Math.abs(down) > Math.abs(farthest.get(dataset.row!) ?? 0)) farthest.set(dataset.row!, down)
  }
}
const styles = new MutationObserver(note)

// Nothing here goes by the clock, and on a busy machine the first draw alone takes seconds.
vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => {
  // Each row stands under those before it. A leaving one is lifted out of the flow.
  HTMLElement.prototype.getBoundingClientRect = function () {
    if (!this.dataset.row) return original.call(this)
    measured(this.dataset.row)
    const rows = Array.from(this.parentElement!.children) as HTMLElement[]
    const top = rows.filter((row) => row === this || !row.dataset.motionPopId).indexOf(this) * HEIGHT
    return new DOMRect(0, top, 100, HEIGHT)
  }
  globalThis.DOMRect ??= class {
    constructor(
      public x: number,
      public y: number,
      public width: number,
      public height: number,
    ) {}
    get top() {
      return this.y
    }
    get left() {
      return this.x
    }
    get right() {
      return this.x + this.width
    }
    get bottom() {
      return this.y + this.height
    }
  } as unknown as typeof DOMRect
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  styles.observe(host, { subtree: true, attributeFilter: ["style"] })
})
afterEach(() => {
  act(() => root.unmount())
  styles.disconnect()
  host.remove()
  HTMLElement.prototype.getBoundingClientRect = original
})

const show = (rows: string[], animate: boolean) =>
  act(async () => {
    farthest.clear()
    root.render(
      <ul>
        <MotionList animate={animate}>
          {rows.map((row) => (
            // `motion` lifts out only what has a size.
            <MotionItem
              key={row}
              data-row={row}
              layoutDependency={rows.join()}
              render={<li />}
              style={{ width: 100, height: HEIGHT }}
            />
          ))}
        </MotionList>
      </ul>,
    )
  })
/** How far down from its place a row has shown at most since the last change, on its way there. */
const shift = (row: string) => {
  note()
  return farthest.get(row) ?? 0
}
/** `motion` measures and moves in the frame after a change, and in the one after that at the latest. */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 3; i += 1) await new Promise((done) => requestAnimationFrame(done))
  })
/** `motion` takes its layout feature in after the first render. */
const showFirst = async (rows: string[]) => {
  await show(rows, true)
  await act(() => import("../src/lib/motion-features"))
  await settle()
}

it("measures no row of a still list, and all of them once it moves again", async () => {
  await showFirst(["b", "c"])
  measured.mockClear()
  await show(["a", "b", "c"], true)
  await settle()
  expect(measured).toHaveBeenCalledWith("b")

  await settle()
  measured.mockClear()
  await show(["z", "a", "b", "c"], false)
  await settle()
  await show(["y", "z", "a", "b", "c"], false)
  await settle()
  expect(measured).not.toHaveBeenCalled()

  await show(["x", "y", "z", "a", "b", "c"], true)
  expect(measured).toHaveBeenCalledWith("b")
  expect(shift("b")).toBeLessThan(0)
})

it("moves the rows for a change that brings a still list back to what it last showed", async () => {
  await showFirst(["b", "c"])
  await show(["a", "b", "c"], false)
  await settle()
  measured.mockClear()

  await show(["b", "c"], true)
  expect(measured).toHaveBeenCalledWith("b")
  expect(shift("b")).toBeGreaterThan(0)

  // And only for that one: the same rows again are no change.
  await settle()
  measured.mockClear()
  await show(["b", "c"], true)
  expect(measured).not.toHaveBeenCalled()
})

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

beforeEach(() => {
  // Each row stands under those before it.
  HTMLElement.prototype.getBoundingClientRect = function () {
    if (!this.dataset.row) return original.call(this)
    measured(this.dataset.row)
    const top = Array.from(this.parentElement!.children).indexOf(this) * HEIGHT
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
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  HTMLElement.prototype.getBoundingClientRect = original
})

const show = (rows: string[], animate: boolean) =>
  act(async () => {
    root.render(
      <ul>
        <MotionList animate={animate}>
          {rows.map((row) => (
            <MotionItem key={row} data-row={row} layoutDependency={rows.join()} render={<li />} />
          ))}
        </MotionList>
      </ul>,
    )
  })
const settle = () => act(() => new Promise((done) => setTimeout(done, 200)))

it("measures no row of a still list, and all of them once it moves again", async () => {
  await show(["b", "c"], true)
  // `motion` brings its layout feature after the first render.
  await settle()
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
  expect(host.querySelector<HTMLElement>('[data-row="b"]')!.style.transform).toContain(`-${HEIGHT}px`)
})

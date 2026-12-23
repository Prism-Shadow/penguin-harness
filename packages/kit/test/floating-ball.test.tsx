// @vitest-environment jsdom
/**
 * The room a floating ball has (floating-ball.tsx). A panel, a sidebar or a message box beside it
 * gives its area another size in every frame, so nothing may render for a size as such.
 *
 * - Given an area that changes its size, the ball and what it holds are rendered only as the area
 *   becomes too narrow for it (`hideBelow`), where it goes, or wide enough again.
 * - Given no limit, it is there before anything is measured, and no size renders it.
 */
import { act, Profiler } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { FloatingBall, FloatingBallTrigger } from "../src"

let resize: ((width: number) => void) | null = null
let root: Root
let host: HTMLElement
let renders = 0

const ball = () => host.querySelector('[data-slot="floating-ball-wrapper"]')

const show = (hideBelow?: number) =>
  act(() =>
    root.render(
      <Profiler id="ball" onRender={() => (renders += 1)}>
        <FloatingBall hideBelow={hideBelow}>
          <FloatingBallTrigger aria-label="Panels" />
        </FloatingBall>
      </Profiler>
    )
  )

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(run: (entries: unknown[]) => void) {
        resize = (width) => act(() => run([{ contentRect: { width, height: 600 } }]))
      }
      observe() {}
      disconnect() {}
    }
  )
  resize = null
  renders = 0
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it("renders only as the room for it comes and goes", () => {
  show(300)
  expect(ball()).toBeNull()
  resize!(800)
  expect(ball()).not.toBeNull()
  const before = renders
  for (let width = 799; width >= 300; width -= 20) resize!(width)
  expect(renders).toBe(before)
  resize!(299)
  expect(ball()).toBeNull()
  resize!(301)
  expect(ball()).not.toBeNull()
})

it("is there without being measured where it has no limit", () => {
  show()
  expect(ball()).not.toBeNull()
  const before = renders
  resize?.(200)
  expect(renders).toBe(before)
})

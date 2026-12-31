// @vitest-environment jsdom
/**
 * The room a floating ball has (floating-ball.tsx). A panel, a sidebar or a message box beside it
 * gives its area another size in every frame, so nothing may render for a size as such.
 *
 * - Given an area that changes its size, the ball and what it holds are rendered only as the area
 *   becomes too narrow for it (`hideBelow`), where it goes, or wide enough again.
 * - Given no limit, it is there before anything is measured, and no size renders it.
 * - Given `tuckable={false}`, it is in sight: no × beside it, and a value that says tucked is read as
 *   not tucked.
 */
import { act, Profiler } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { fakeResize } from "./fake-resize"
import { FloatingBall, FloatingBallTrigger } from "../src"

let resize: ((width: number) => void) | null = null
let root: Root
let room = 0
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
  const again = fakeResize()
  resize = (to) => {
    room = to
    again()
  }
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => room)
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

it("can't be put away where it is the way out", () => {
  const value = { side: "right" as const, y: 1, tucked: true }
  const draw = (tuckable: boolean) =>
    act(() =>
      root.render(
        <FloatingBall value={value} tuckable={tuckable}>
          <FloatingBallTrigger aria-label="Leave" />
        </FloatingBall>
      )
    )
  draw(true)
  expect(ball()!.hasAttribute("data-tucked")).toBe(true)
  expect(host.querySelector('[data-slot="floating-ball-tuck"]')).not.toBeNull()
  draw(false)
  expect(ball()!.hasAttribute("data-tucked")).toBe(false)
  expect(host.querySelectorAll("button")).toHaveLength(1)
})

// The browser would coast on from a quick drag, and Chrome takes the next tap for the one that stops it.
it("takes a finger's moves for itself until the finger is up", () => {
  act(() =>
    root.render(
      <FloatingBall>
        <FloatingBallTrigger aria-label="Panels" />
      </FloatingBall>
    )
  )
  const button = host.querySelector<HTMLElement>('[data-slot="floating-ball-trigger"]')!
  button.setPointerCapture = () => {}
  const pointer = (type: string) =>
    act(() => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 })
      Object.defineProperty(event, "pointerId", { value: 1 })
      button.dispatchEvent(event)
    })
  const taken = () => {
    const event = new Event("touchmove", { bubbles: true, cancelable: true })
    button.dispatchEvent(event)
    return event.defaultPrevented
  }
  expect(taken()).toBe(false)
  pointer("pointerdown")
  expect(taken()).toBe(true)
  pointer("pointerup")
  expect(taken()).toBe(false)
})

// @vitest-environment jsdom
/**
 * Where the floating ball stands (floating-ball.tsx). jsdom lays nothing out, so the test says how
 * large the area is.
 *
 * - Given an area whose size changes in every frame, the ball keeps to its side and height without
 *   its content being rendered again; under `hideBelow` it is gone, and it comes back in place.
 * - Dragged, it stands at the pointer in the same step, and settles on the nearer side when let go.
 * - Tucked, it waits past its edge, and its handle stands at its height.
 */
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { FloatingBall, FloatingBallTrigger, type FloatingBallValue } from "../src"

let resize: (width: number, height: number) => void = () => {}
let root: Root
let host: HTMLElement
let renders = 0
let last: FloatingBallValue | null = null

const slot = (name: string) => host.querySelector<HTMLElement>(`[data-slot="floating-ball-${name}"]`)
const at = () => slot("wrapper")?.style.transform

function Face() {
  renders += 1
  return <FloatingBallTrigger aria-label="Panels" />
}

function Page({ start, hideBelow }: { start?: FloatingBallValue; hideBelow?: number }) {
  return (
    <FloatingBall
      defaultValue={start}
      hideBelow={hideBelow}
      onValueChange={(next) => {
        last = next
      }}
    >
      <Face />
    </FloatingBall>
  )
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(run: (entries: unknown[]) => void) {
        resize = (width, height) => run([{ contentRect: { width, height } }])
      }
      observe() {}
      disconnect() {}
    }
  )
  renders = 0
  last = null
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it("follows its area without a render", () => {
  act(() => root.render(<Page start={{ side: "right", y: 1, tucked: false }} hideBelow={300} />))
  expect(slot("wrapper")).toBeNull()
  act(() => resize(800, 600))
  expect(at()).toBe("translate(736px, 536px)")
  const before = renders
  for (let i = 1; i <= 20; i += 1) act(() => resize(800 - i * 10, 600 - i))
  expect(at()).toBe("translate(536px, 516px)")
  expect(renders).toBe(before)
  act(() => resize(299, 580))
  expect(slot("wrapper")).toBeNull()
  act(() => resize(400, 580))
  expect(at()).toBe("translate(336px, 516px)")
})

it("stands at the pointer that drags it, and settles on the nearer side", () => {
  act(() => root.render(<Page start={{ side: "right", y: 0, tucked: false }} />))
  act(() => resize(800, 600))
  const button = slot("trigger")!
  button.setPointerCapture = () => {}
  slot("wrapper")!.parentElement!.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600)
  slot("wrapper")!.getBoundingClientRect = () => new DOMRect(736, 16, 48, 48)
  const point = (type: string, x: number, y: number) =>
    button.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }))
  act(() => void point("pointerdown", 750, 30))
  act(() => void point("pointermove", 600, 200))
  expect(slot("wrapper")!.hasAttribute("data-dragging")).toBe(true)
  expect(at()).toBe("translate(586px, 186px)")
  const before = renders
  point("pointermove", 114, 310)
  expect(at()).toBe("translate(100px, 296px)")
  expect(renders).toBe(before)
  act(() => void point("pointerup", 114, 310))
  expect(slot("wrapper")!.hasAttribute("data-dragging")).toBe(false)
  expect(at()).toBe("translate(16px, 296px)")
  expect(last).toMatchObject({ side: "left", tucked: false })
})

it("waits past its edge while tucked, with a handle at its height", () => {
  act(() => root.render(<Page start={{ side: "left", y: 0.5, tucked: true }} />))
  act(() => resize(800, 600))
  expect(at()).toBe("translate(-64px, 276px)")
  expect(slot("handle")!.style.top).toBe("276px")
  act(() => resize(800, 400))
  expect(slot("handle")!.style.top).toBe("176px")
  act(() => slot("handle")!.click())
  expect(at()).toBe("translate(16px, 176px)")
})

// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "../src/components/context-menu"
import { focusIsVisible } from "./keyboard-focus"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../src/components/tooltip"

// The delegated tooltip path (under a TooltipProvider) closes at once on a press or Escape, and
// swaps at once when keyboard focus moves from one open tooltip to the next, as Base UI's own
// tooltip and the pointer's delay group do (DESIGN.md §Motion; motion-popup skips the transition
// for [data-instant]). Leaving with the pointer still fades.
declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  vi.restoreAllMocks()
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function render() {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <TooltipProvider delay={0} closeDelay={0}>
        {["a", "b"].map((id) => (
          <Tooltip key={id}>
            <TooltipTrigger render={<button id={id} />}>{id}</TooltipTrigger>
            <TooltipContent>{`${id} tip`}</TooltipContent>
          </Tooltip>
        ))}
      </TooltipProvider>
    )
  )
}

const popup = (text: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="tooltip-content"]')].find((el) => el.textContent?.includes(text))
// The pointer comes from elsewhere each time: over what is under one at rest no hint opens.
let place = 0
const hover = (id: string) => {
  const at = { bubbles: true, pointerType: "mouse", clientX: ++place }
  act(() => {
    for (const type of ["pointerover", "pointermove"]) document.getElementById(id)!.dispatchEvent(new PointerEvent(type, at))
  })
}
const focus = (id: string) =>
  act(async () => {
    const el = document.getElementById(id)!
    el.focus()
    el.dispatchEvent(new FocusEvent("focusin", { bubbles: true, relatedTarget: document.body }))
    await new Promise((resolve) => setTimeout(resolve, 10))
  })

describe("delegated Tooltip, instant closes", () => {
  it("closes at once on a press of its trigger", () => {
    render()
    hover("a")
    // Held across the close: once unmounted, the node keeps the attributes it left with.
    const shown = popup("a tip")!
    expect(shown.hasAttribute("data-instant")).toBe(false)
    act(() => void document.getElementById("a")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" })))
    // The transition is skipped: never a fade over what the press opens from the same trigger.
    expect(shown.getAttribute("data-instant")).toBe("dismiss")
  })

  it("closes at once on Escape", () => {
    render()
    hover("a")
    const shown = popup("a tip")!
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })))
    expect(shown.getAttribute("data-instant")).toBe("dismiss")
  })

  it("still fades out when the pointer leaves", () => {
    render()
    hover("a")
    const shown = popup("a tip")!
    act(() => void document.getElementById("a")!.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse", relatedTarget: document.body })))
    expect(shown.hasAttribute("data-instant")).toBe(false)
  })
})

describe("delegated Tooltip and the pointer", () => {
  const at = (el: Element, left: number, top: number) => {
    el.getBoundingClientRect = () => new DOMRect(left, top, 40, 20)
  }
  const move = (x: number, y: number) =>
    act(() => void document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse", clientX: x, clientY: y })))
  const open = () => popup("a tip") !== undefined && !popup("a tip")!.hasAttribute("data-closed")

  it("lets it through to what the tooltip lies over, and still stays while the pointer rests on it", () => {
    render()
    hover("a")
    const shown = popup("a tip")!
    expect(shown.closest(".pointer-events-none")).not.toBeNull()

    // The tooltip stands over its button; the pointer goes up onto it, then off to the side.
    const button = document.getElementById("a")!
    at(button, 0, 100)
    at(shown, 0, 74)
    act(
      () =>
        void button.dispatchEvent(
          new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse", relatedTarget: document.body, clientX: 20, clientY: 100 })
        )
    )
    expect(open()).toBe(true)
    move(20, 84)
    expect(open()).toBe(true)
    move(20, 80)
    expect(open()).toBe(true)
    move(200, 80)
    expect(open()).toBe(false)
  })
})

describe("delegated Tooltip, on a control whose popup is open", () => {
  it("stays shut while the menu it opened is open, and comes back once that has closed", () => {
    render()
    const trigger = document.getElementById("a")!
    trigger.setAttribute("aria-haspopup", "menu")
    trigger.setAttribute("aria-expanded", "true")
    hover("a")
    expect(popup("a tip")).toBeUndefined()
    act(() => void trigger.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse", relatedTarget: document.body })))
    trigger.setAttribute("aria-expanded", "false")
    hover("a")
    expect(popup("a tip")).toBeDefined()
  })

  it("stays shut on a row whose right-click menu is open", async () => {
    host = document.createElement("div")
    document.body.append(host)
    root = createRoot(host)
    act(() =>
      root!.render(
        <TooltipProvider delay={0} closeDelay={0}>
          <ContextMenu>
            <Tooltip>
              <TooltipTrigger render={<ContextMenuTrigger render={<button id="row" />} />}>row</TooltipTrigger>
              <TooltipContent>row tip</TooltipContent>
            </Tooltip>
            <ContextMenuContent>
              <ContextMenuItem>Copy</ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        </TooltipProvider>
      )
    )
    await act(async () => void document.getElementById("row")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })))
    expect(document.querySelector('[role="menu"]')).not.toBeNull()
    hover("row")
    expect(popup("row tip")).toBeUndefined()
  })
})

describe("delegated Tooltip, keyboard sweep", () => {
  it("opens the first at once with its entrance, then swaps to the next with none", async () => {
    focusIsVisible()
    render()
    await focus("a")
    expect(popup("a tip")?.hasAttribute("data-instant")).toBe(false)
    await act(async () => {
      document.getElementById("a")!.blur()
    })
    await focus("b")
    expect(popup("b tip")?.getAttribute("data-instant")).toBe("delay")
  })
})

// @vitest-environment jsdom
import { act, createContext, useContext } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { focusIsVisible } from "./keyboard-focus"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../src/components/tooltip"

// P4-parity-b-009: Escape on a menu handed focus back to its trigger, the trigger's Tooltip
// opened on that focus, and the next Escape went to the tooltip instead of the sheet around it.

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})

// The pointer comes from elsewhere each time: over what is under one at rest no hint opens.
let place = 0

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
      <TooltipProvider delay={0}>
        <button id="before">Before</button>
        <Tooltip>
          <TooltipTrigger render={<button id="trigger" aria-haspopup="menu" />}>More</TooltipTrigger>
          <TooltipContent>More actions</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<button id="other" />}>Other</TooltipTrigger>
          <TooltipContent>Another one</TooltipContent>
        </Tooltip>
        <div role="menu">
          <button id="item" role="menuitem">
            Rename
          </button>
        </div>
      </TooltipProvider>
    )
  )
}

async function focusFrom(from: HTMLElement | null) {
  const trigger = document.getElementById("trigger")!
  await act(async () => {
    from?.focus()
    trigger.focus()
    trigger.dispatchEvent(new FocusEvent("focusin", { bubbles: true, relatedTarget: from }))
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  return document.querySelector('[data-slot="tooltip-content"]')
}

describe("Tooltip on returned focus", () => {
  it("opens when the person moves focus to the trigger", async () => {
    focusIsVisible()
    render()
    expect(await focusFrom(document.getElementById("before"))).not.toBeNull()
  })

  it("stays shut when a menu hands focus back", async () => {
    render()
    expect(await focusFrom(document.getElementById("item"))).toBeNull()
  })
})

const InnerContext = createContext("outside")

function ContextValue() {
  return <span data-testid="ctx-value">{useContext(InnerContext)}</span>
}

describe("Delegated Tooltip behaviour", () => {
  it("does not open on focus after a mouse click (pointerdown -> focus)", async () => {
    render()
    const trigger = document.getElementById("trigger")!
    await act(async () => {
      trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }))
      trigger.focus()
      trigger.dispatchEvent(new FocusEvent("focusin", { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull()
  })

  it("does not open on focus when :focus-visible is false", async () => {
    render()
    const trigger = document.getElementById("trigger")!
    const origMatches = trigger.matches.bind(trigger)
    trigger.matches = (sel: string) => (sel === ":focus-visible" ? false : origMatches(sel))
    await act(async () => {
      trigger.focus()
      trigger.dispatchEvent(new FocusEvent("focusin", { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull()
  })

  it("honours per-trigger delay and closeDelay (with no 80ms floor)", () => {
    vi.useFakeTimers()
    try {
      host = document.createElement("div")
      document.body.append(host)
      root = createRoot(host)
      act(() =>
        root!.render(
          <TooltipProvider delay={500} closeDelay={0}>
            <Tooltip>
              <TooltipTrigger delay={40} closeDelay={0} render={<button id="fast" />}>
                Fast
              </TooltipTrigger>
              <TooltipContent>Fast tip</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger delay={0} closeDelay={120} render={<button id="slow-close" />}>
                Slow close
              </TooltipTrigger>
              <TooltipContent>Slow close tip</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )
      )

      const fast = document.getElementById("fast")!
      act(() => {
        fast.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse", clientX: ++place }))
      })
      act(() => {
        vi.advanceTimersByTime(30)
      })
      expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull()
      act(() => {
        vi.advanceTimersByTime(15)
      })
      expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toBe("Fast tip")

      // closeDelay={0}: closes immediately without any hardcoded 80ms delay
      act(() => {
        fast.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse" }))
      })
      expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull()

      // Per-trigger closeDelay={120}: stays open at 80ms, closes after 120ms
      const slowClose = document.getElementById("slow-close")!
      act(() => {
        slowClose.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse", clientX: ++place }))
      })
      expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toBe("Slow close tip")
      act(() => {
        slowClose.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse" }))
        vi.advanceTimersByTime(80)
      })
      expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toBe("Slow close tip")
      act(() => {
        vi.advanceTimersByTime(50)
      })
      expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it("preserves React context provided below TooltipProvider inside TooltipContent", () => {
    host = document.createElement("div")
    document.body.append(host)
    root = createRoot(host)
    act(() =>
      root!.render(
        <TooltipProvider delay={0}>
          <InnerContext.Provider value="inside-subtree">
            <Tooltip>
              <TooltipTrigger render={<button id="ctx-btn" />}>Hover</TooltipTrigger>
              <TooltipContent>
                <ContextValue />
              </TooltipContent>
            </Tooltip>
          </InnerContext.Provider>
        </TooltipProvider>
      )
    )
    const btn = document.getElementById("ctx-btn")!
    act(() => {
      btn.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse", clientX: ++place }))
    })
    expect(document.querySelector('[data-testid="ctx-value"]')?.textContent).toBe("inside-subtree")
  })
})

describe("a trigger that took the place of the element under the pointer", () => {
  const shown = () => document.querySelector('[data-slot="tooltip-content"]')
  async function point(type: string, init: MouseEventInit = {}) {
    await act(async () => {
      const event = new MouseEvent(type, { bubbles: true, clientX: ++place, ...init })
      Object.defineProperty(event, "pointerType", { value: "mouse" })
      document.getElementById("trigger")!.dispatchEvent(event)
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
  }

  it("has its tooltip at the next move, though it never heard that the pointer came", async () => {
    render()
    await point("pointermove")
    expect(shown()?.textContent).toContain("More actions")
  })

  it("has its tooltip when the pointer comes back, though it never heard that the pointer left", async () => {
    render()
    await point("pointerover")
    expect(shown()).not.toBeNull()
    // Another control's tooltip takes its place.
    await act(async () => {
      const event = new MouseEvent("pointerover", { bubbles: true, clientX: ++place })
      Object.defineProperty(event, "pointerType", { value: "mouse" })
      document.getElementById("other")!.dispatchEvent(event)
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(shown()?.textContent).toContain("Another one")
    await point("pointerover")
    expect(shown()?.textContent).toContain("More actions")
  })

  it("does not open it over what was pressed before the first move", async () => {
    render()
    await point("pointerdown")
    await point("pointermove")
    expect(shown()).toBeNull()
  })

  it("does not open it again at a move after a press has closed it", async () => {
    render()
    await point("pointerover")
    expect(shown()).not.toBeNull()
    await point("pointerdown")
    await point("pointermove")
    expect(document.querySelector('[data-slot="tooltip-content"][data-open]')).toBeNull()
  })
})

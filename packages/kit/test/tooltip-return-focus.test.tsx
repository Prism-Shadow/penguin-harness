// @vitest-environment jsdom
import { act, createContext, useContext } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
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

afterEach(() => {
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
        fast.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }))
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
        slowClose.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }))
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
      btn.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }))
    })
    expect(document.querySelector('[data-testid="ctx-value"]')?.textContent).toBe("inside-subtree")
  })

  it("keeps hoverable popup open when pointer moves from trigger into popup and closes on popup leave", () => {
    host = document.createElement("div")
    document.body.append(host)
    root = createRoot(host)
    act(() =>
      root!.render(
        <TooltipProvider delay={0} closeDelay={0}>
          <Tooltip>
            <TooltipTrigger render={<button id="hover-btn" />}>Hover</TooltipTrigger>
            <TooltipContent>Hoverable content</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )
    )
    const btn = document.getElementById("hover-btn")!
    act(() => {
      btn.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }))
    })
    const popup = document.querySelector<HTMLElement>('[data-slot="tooltip-content"]')!
    expect(popup).not.toBeNull()
    act(() => {
      btn.dispatchEvent(
        new PointerEvent("pointerout", {
          bubbles: true,
          pointerType: "mouse",
          relatedTarget: popup,
        })
      )
      popup.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }))
    })
    expect(document.querySelector('[data-slot="tooltip-content"]')).not.toBeNull()
    act(() => {
      popup.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse" }))
    })
    expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull()
  })
})

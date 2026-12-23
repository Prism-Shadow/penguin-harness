// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"

describe("FloatingPanelContent", () => {
  it("portals into the given container", async () => {
    const React = await import("react")
    const { act } = React
    const { createRoot } = await import("react-dom/client")
    const { FloatingPanel, FloatingPanelContent, FloatingPanelTitle } = await import("../src/components/floating-panel")
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const stage = document.createElement("div")
    const host = document.createElement("div")
    document.body.append(stage, host)
    const root = createRoot(host)
    await act(async () => {
      root.render(
        <FloatingPanel defaultOpen>
          <FloatingPanelContent container={stage} className="absolute">
            <FloatingPanelTitle>Side question</FloatingPanelTitle>
          </FloatingPanelContent>
        </FloatingPanel>
      )
    })
    const panel = stage.querySelector("[data-slot=floating-panel-content]")
    expect(panel).not.toBeNull()
    expect(panel!.className).toContain("absolute")
    expect(panel!.className).not.toMatch(/(^|\s)fixed(\s|$)/)
    act(() => root.unmount())
  })
})

describe("FloatingPanelContent's grip", () => {
  let close: (() => Promise<void>) | null = null
  afterEach(async () => {
    await close?.()
    close = null
  })
  /** A panel of 400 x 300 px with its top left corner at 1184, 684, and what a drag of its grip touches. */
  async function panel(placement: "bottom-right" | "bottom-left" | "top-right" | "top-left" = "bottom-right") {
    const { act } = await import("react")
    const { createRoot } = await import("react-dom/client")
    const { FloatingPanel, FloatingPanelContent, FloatingPanelTitle } = await import("../src/components/floating-panel")
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    HTMLElement.prototype.setPointerCapture ??= () => {}
    Object.assign(window, { innerWidth: 1600, innerHeight: 1000 })
    const host = document.body.appendChild(document.createElement("div"))
    const root = createRoot(host)
    const toggled = vi.fn()
    await act(async () =>
      root.render(
        <FloatingPanel defaultOpen onOpenChange={toggled}>
          <FloatingPanelContent placement={placement}>
            <FloatingPanelTitle>Side question</FloatingPanelTitle>
          </FloatingPanelContent>
        </FloatingPanel>
      )
    )
    close = () => act(async () => root.unmount()).then(() => host.remove())
    const popup = document.querySelector<HTMLElement>('[data-slot="floating-panel-content"]')!
    const grip = document.querySelector<HTMLElement>('[data-slot="floating-panel-resize-grip"]')!
    popup.getBoundingClientRect = () => new DOMRect(1184, 684, 400, 300)
    const send = (el: EventTarget, event: Event) => void act(() => void el.dispatchEvent(event))
    return {
      popup,
      toggled,
      size: () => [popup.style.width, popup.style.height],
      pointer: (type: string, clientX: number, clientY: number) => {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY })
        Object.defineProperty(event, "pointerId", { value: 1 })
        send(grip, event)
      },
      escape: () => {
        const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
        send(grip, event)
        return event
      },
    }
  }
  /** What lies over the page during a drag, so that a web page in a frame does not take the pointer. */
  const sheets = () => [...document.body.children].filter((el) => (el as HTMLElement).style.zIndex === "2147483647")

  // Pressed 5px inside the panel, 10px outwards.
  it.each([
    ["bottom-right", 1189, 689, -10],
    ["bottom-left", 1579, 689, 10],
    ["top-right", 1189, 979, -10],
    ["top-left", 1579, 979, 10],
  ] as const)("follows the hand from where it was pressed, at the %s", async (placement, x, y, outwards) => {
    const { pointer, size } = await panel(placement)
    pointer("pointerdown", x, y)
    pointer("pointermove", x + outwards, y + (placement.startsWith("top") ? 10 : -10))
    expect(size()).toEqual(["410px", "310px"])
  })

  it("ends a drag whose pointer is lost without a release, at the size it reached", async () => {
    const { popup, pointer, size } = await panel()
    pointer("pointerdown", 1186, 686)
    pointer("pointermove", 1146, 666)
    expect(size()).toEqual(["440px", "320px"])
    pointer("lostpointercapture", 1146, 666)
    pointer("pointermove", 1086, 606)
    expect(size()).toEqual(["440px", "320px"])
    expect(popup.hasAttribute("data-resizing")).toBe(false)
  })

  it("takes a drag back on Escape, and leaves the panel open", async () => {
    const { popup, pointer, size, escape, toggled } = await panel()
    pointer("pointerdown", 1186, 686)
    pointer("pointermove", 1126, 626)
    expect(size()).toEqual(["460px", "360px"])
    expect(escape().defaultPrevented).toBe(true)
    expect(size()).toEqual(["", ""])
    expect(popup.hasAttribute("data-resizing")).toBe(false)
    pointer("pointermove", 1086, 606)
    expect(size()).toEqual(["", ""])
    // The next Escape is the panel's again.
    expect(toggled).not.toHaveBeenCalled()
    escape()
    expect(toggled.mock.calls[0]?.[0]).toBe(false)
  })

  it("lies over the page during a drag, also over a web page in a frame, and is gone with it", async () => {
    const { pointer } = await panel()
    pointer("pointerdown", 1186, 686)
    expect(sheets()).toHaveLength(1)
    pointer("pointerup", 1186, 686)
    expect(sheets()).toHaveLength(0)
    pointer("pointerdown", 1186, 686)
    pointer("pointermove", 1126, 626)
    // The panel goes in the middle of a drag.
    await close!()
    expect(sheets()).toHaveLength(0)
  })
})

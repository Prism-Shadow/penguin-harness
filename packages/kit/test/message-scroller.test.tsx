// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { KitProvider } from "../src/components/kit-provider"
import {
  MessageScroller,
  MessageScrollerContent,
  MessageScrollerFloatingButton,
  MessageScrollerFrame,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "../src/components/message-scroller"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function render(node: React.ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

function Thread({ label }: { label?: string }) {
  return (
    <MessageScrollerProvider>
      <MessageScroller>
        <MessageScrollerViewport aria-label={label}>
          <MessageScrollerContent>
            <MessageScrollerItem messageId="m1">Hello</MessageScrollerItem>
          </MessageScrollerContent>
        </MessageScrollerViewport>
      </MessageScroller>
    </MessageScrollerProvider>
  )
}

describe("MessageScrollerViewport", () => {
  it("names its region in the KitProvider locale", () => {
    const en = render(<Thread />)
    expect(en.querySelector('[role="region"]')!.getAttribute("aria-label")).toBe("Messages")
    act(() => root?.unmount())
    const zh = render(
      <KitProvider locale="zh">
        <Thread />
      </KitProvider>
    )
    expect(zh.querySelector('[role="region"]')!.getAttribute("aria-label")).toBe("消息")
  })

  it("keeps a name the app passes", () => {
    const el = render(
      <KitProvider locale="zh">
        <Thread label="会话记录" />
      </KitProvider>
    )
    expect(el.querySelector('[role="region"]')!.getAttribute("aria-label")).toBe("会话记录")
  })
})

// d2 K1-01: a head counts as stuck from reaching its sticky line until it has fully left it, so a
// head pushed up by the end of its own row keeps its fill over what slides under it.
describe("stuck heads", () => {
  function stuckAt(top: number, height = 32) {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb))
    const el = render(
      <MessageScrollerFrame>
        <div data-sticky-head="" aria-expanded="true" style={{ position: "sticky", top: "10px" }}>
          head
        </div>
      </MessageScrollerFrame>
    )
    const viewport = el.querySelector<HTMLElement>('[data-slot="message-scroller-viewport"]')!
    const head = el.querySelector<HTMLElement>("[data-sticky-head]")!
    Object.defineProperty(viewport, "scrollTop", { value: 200, configurable: true })
    viewport.getBoundingClientRect = () => ({ top: 0 }) as DOMRect
    head.getBoundingClientRect = () => ({ top, bottom: top + height }) as DOMRect
    act(() => {
      viewport.dispatchEvent(new Event("scroll"))
      for (const cb of frames.splice(0)) cb(0)
    })
    vi.unstubAllGlobals()
    return head.hasAttribute("data-stuck")
  }

  it("is stuck pinned at its line and while its row's end pushes it up", () => {
    expect(stuckAt(10)).toBe(true)
    expect(stuckAt(-6)).toBe(true)
    expect(stuckAt(-21)).toBe(true)
  })

  it("is not stuck in the flow below its line, or once it has fully left it", () => {
    expect(stuckAt(40)).toBe(false)
    expect(stuckAt(-22)).toBe(false)
    expect(stuckAt(-40)).toBe(false)
  })
})

describe("MessageScrollerFloatingButton", () => {
  it("is the jump button's look and place, for a host with its own scroll", () => {
    const el = render(<MessageScrollerFloatingButton aria-label="Back to latest" />)
    const button = el.querySelector("button")!
    expect(button.getAttribute("data-slot")).toBe("message-scroller-floating-button")
    expect(button.className).toContain("pk-message-scroller-button")
    expect(button.className).toContain("pk-button")
  })
})

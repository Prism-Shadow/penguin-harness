// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  MessageScroller,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "../src/components/message-scroller"

// d4 K1-05: rows present on load render in full (data-fresh) until the default position is set,
// so the scroller never measures 10rem placeholders; they do not enter (no data-enter: nothing
// animates on load). d3 K1-02 (the jump button) does not depend on this.
describe("MessageScrollerItem on load (d4 K1-05)", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("lays out initial rows at their real height for two frames, without an entrance", () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal("cancelAnimationFrame", () => {})
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    act(() =>
      root.render(
        <MessageScrollerProvider>
          <MessageScroller>
            <MessageScrollerViewport>
              <MessageScrollerContent>
                <MessageScrollerItem messageId="a">A</MessageScrollerItem>
                <MessageScrollerItem messageId="b">B</MessageScrollerItem>
              </MessageScrollerContent>
            </MessageScrollerViewport>
          </MessageScroller>
        </MessageScrollerProvider>
      )
    )
    const items = () => [...host.querySelectorAll<HTMLElement>("[data-slot=message-scroller-item]")]
    expect(items().every((el) => el.hasAttribute("data-fresh"))).toBe(true)
    expect(items().some((el) => el.hasAttribute("data-enter"))).toBe(false)
    const run = () => act(() => frames.splice(0).forEach((cb) => cb(0)))
    run()
    run()
    run()
    expect(items().some((el) => el.hasAttribute("data-fresh"))).toBe(false)
    act(() => root.unmount())
    host.remove()
  })
})

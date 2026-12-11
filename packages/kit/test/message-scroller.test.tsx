// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { KitProvider } from "../src/components/kit-provider"
import {
  MessageScroller,
  MessageScrollerContent,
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

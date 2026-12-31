// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import {
  MessageScroller,
  MessageScrollerContent,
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

// d2 K1-01: a head counts as stuck from reaching its sticky line until it has fully left it, so a
// head pushed up by the end of its own row keeps its fill over what slides under it.
describe("a scroller at its end whose box changes size", () => {
  // jsdom lays nothing out: the viewport's sizes and offset are set here as a browser would, and
  // the observers fire when the test says so.
  const observers = new Set<() => void>()
  let before: typeof ResizeObserver
  beforeAll(() => {
    before = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      constructor(private callback: () => void) {}
      observe() {
        observers.add(this.callback)
      }
      unobserve() {}
      disconnect() {
        observers.delete(this.callback)
      }
    } as unknown as typeof ResizeObserver
  })
  afterAll(() => {
    globalThis.ResizeObserver = before
  })

  async function open() {
    const viewport = render(<Thread />).querySelector<HTMLElement>('[role="region"]')!
    const box = { width: 600, height: 400, content: 2000, top: 1600 }
    const clamp = (top: number) => Math.max(0, Math.min(top, box.content - box.height))
    Object.defineProperties(viewport, {
      clientWidth: { get: () => box.width },
      clientHeight: { get: () => box.height },
      scrollHeight: { get: () => box.content },
      scrollTop: { get: () => box.top, set: (top: number) => void (box.top = clamp(top)) },
    })
    await new Promise((done) => requestAnimationFrame(done))
    return {
      box,
      viewport,
      /** Lays the box out at `width`, where its content is `content` tall, and tells the observers. */
      layOut(width: number, content: number, { told = true } = {}) {
        Object.assign(box, { width, content, top: Math.min(box.top, Math.max(0, content - box.height)) })
        if (told) for (const tell of [...observers]) tell()
      },
      scrolled: () => viewport.dispatchEvent(new Event("scroll")),
      short: () => box.content - box.height - box.top,
    }
  }

  it("is at its end again in the same frame, whatever size follows", async () => {
    const thread = await open()
    // A drag: a size a frame, each narrower. The scroll event of a correction arrives a frame
    // later, when the next size may already be laid out.
    for (const [width, content] of [[560, 2100], [520, 2250], [480, 2400]] as const) {
      thread.layOut(width, content)
      expect(thread.short()).toBe(0)
      thread.scrolled()
    }
    thread.layOut(440, 2600, { told: false })
    thread.scrolled()
    thread.layOut(440, 2600)
    expect(thread.short()).toBe(0)
  })

  it("leaves a person who scrolled up where they are", async () => {
    const thread = await open()
    thread.layOut(560, 2100)
    thread.viewport.scrollTop = 900
    thread.scrolled()
    thread.layOut(520, 2250)
    expect(thread.viewport.scrollTop).toBe(900)
  })
})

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
})

describe("the search for stuck heads", () => {
  it("starts when a head comes, opens or goes, and not when text grows", async () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb))
    const el = render(
      <MessageScrollerFrame>
        <div id="text">text</div>
        <div id="room" />
      </MessageScrollerFrame>
    )
    const viewport = el.querySelector<HTMLElement>('[data-slot="message-scroller-viewport"]')!
    Object.defineProperty(viewport, "scrollTop", { value: 200, configurable: true })
    viewport.getBoundingClientRect = () => ({ top: 0 }) as DOMRect
    const scroll = async () => {
      await Promise.resolve() // what has changed is told first
      viewport.dispatchEvent(new Event("scroll"))
      for (const cb of frames.splice(0)) cb(0)
    }
    await scroll()
    const search = vi.spyOn(viewport, "querySelectorAll")
    const line = document.createElement("p")
    line.textContent = "one more line"
    el.querySelector("#text")!.append(" and more", line)
    await scroll()
    expect(search).not.toHaveBeenCalled()

    const row = document.createElement("section")
    row.innerHTML = '<div data-sticky-head="" aria-expanded="false" style="position: sticky; top: 10px"></div>'
    const head = row.firstElementChild as HTMLElement
    head.getBoundingClientRect = () => ({ top: 10, bottom: 42 }) as DOMRect
    el.querySelector("#room")!.append(row)
    await scroll()
    expect(head.hasAttribute("data-stuck")).toBe(false)
    head.setAttribute("aria-expanded", "true")
    await scroll()
    expect(head.hasAttribute("data-stuck")).toBe(true)
    expect(viewport.hasAttribute("data-has-stuck")).toBe(true)
    head.setAttribute("aria-expanded", "false")
    await scroll()
    expect(head.hasAttribute("data-stuck")).toBe(false)
    head.setAttribute("aria-expanded", "true")
    await scroll()
    row.remove()
    await scroll()
    expect(viewport.hasAttribute("data-has-stuck")).toBe(false)
    vi.unstubAllGlobals()
  })
})

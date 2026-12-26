// @vitest-environment jsdom
/** A row closed from its pinned head: the line stays where it was pressed, and nothing else moves. */
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceLine, TraceTitle } from "../src/index"

const globals = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
globals.IS_REACT_ACT_ENVIRONMENT = true

/** Where the row lies in what the view scrolls, and the padding of a head that can be pinned. */
const ROW = 166
const PAD = 6

let root: Root
let host: HTMLElement
let style: HTMLStyleElement
/** Ends the motion that runs; replaces it by another, as a second press does. */
let end = () => {}
let replace = () => {}
const proto: { getAnimations?: unknown } = Element.prototype
const slot = (name: string) => host.querySelector<HTMLElement>(`[data-slot="${name}"]`)
const view = () => slot("message-scroller-viewport")!
const head = () => slot("trace-collapsible-trigger")!
const body = () => slot("trace-collapsible-content-inner")
const press = () => act(async () => head().click())
const frames = (n: number) => act(async () => {
  for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r))
})

function Row({ keep = false, mounted = false, open: given }: { keep?: boolean; mounted?: boolean; open?: boolean }) {
  const [own, setOpen] = React.useState(true)
  return (
    <div data-slot="message-scroller-viewport">
      <TraceCollapsible open={given ?? own} onOpenChange={(next) => keep || setOpen(next)}>
        <TraceCollapsibleTrigger><TraceLine><TraceTitle>Done</TraceTitle></TraceLine></TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted={mounted}>Steps</TraceCollapsibleContent>
      </TraceCollapsible>
    </div>
  )
}
async function render(element: React.ReactElement, scrolled: number) {
  await act(async () => root.render(element))
  view().scrollTop = scrolled
}

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  style = document.head.appendChild(document.createElement("style"))
  style.textContent = `[data-slot=trace-collapsible-content] { transition-duration: 0.2s }
    [data-slot=trace-collapsible-trigger][aria-expanded=true] { margin-top: -${PAD}px; padding-top: ${PAD}px }
    [data-slot=trace-collapsible-content-inner] { margin-top: 8px }`
  // What jsdom lacks: a body with a height, motion that ends when the test says so, and places.
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(400)
  let cancel = () => {}
  const start = () => {
    const motion = { pending: false, playState: "running", finished: new Promise<void>((resolve, reject) => {
      end = () => { motion.playState = "finished"; resolve() }
      cancel = () => { motion.playState = "idle"; reject(new DOMException("", "AbortError")) }
    }) }
    motion.finished.catch(() => {})
    running = [motion]
  }
  let running: object[] = []
  start()
  replace = () => { cancel(); start() }
  proto.getAnimations = () => running
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const own = ROW - view().scrollTop
    const open = this.getAttribute("aria-expanded") === "true"
    // The body stands under the line of 20px. The head has its padding while the row is open.
    if (this === body()) return { top: own + 20 + parseFloat(getComputedStyle(body()!).marginTop) } as DOMRect
    const top = this === head() && open ? Math.max(0, own - PAD) : own
    return { top, bottom: top + 20 + (open ? 2 * PAD : 0) } as DOMRect
  })
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  style.remove()
  delete proto.getAnimations
  vi.restoreAllMocks()
})

describe("the line of a row that closes", () => {
  it("stays where it was pinned: the view goes to the row, the body starts as far above", async () => {
    await render(<Row />, 700)
    await press()
    expect(head().getAttribute("aria-expanded")).toBe("false")
    // The line stood 6px under the edge, and stands there still.
    expect(view().scrollTop).toBe(ROW - PAD)
    expect(head().getBoundingClientRect().top).toBe(PAD)
    const above = 700 - (ROW - PAD)
    expect(body()!.style.marginTop).toBe(`${8 - above}px`)
    // The pinned head ended 32px under the edge; what it covered of the body stays covered.
    expect(body()!.getBoundingClientRect().top).toBe(ROW - 700 + 20 + 8)
    expect(body()!.style.clipPath).toBe(`inset(${32 - (ROW - 700 + 20 + 8)}px -100vw -100vh)`)
    await frames(3)
    end()
    await vi.waitFor(() => expect(body()).toBeNull())
    expect(view().scrollTop).toBe(ROW - PAD)
  })

  it("asks the row itself for its line, whatever the caller names the row, not the group around it", async () => {
    await act(async () => root.render(
      <div data-slot="message-scroller-viewport">
        <TraceCollapsible defaultOpen variant="group">
          <TraceCollapsibleTrigger><TraceLine><TraceTitle>Done</TraceTitle></TraceLine></TraceCollapsibleTrigger>
          <TraceCollapsibleContent>
            <TraceCollapsible defaultOpen data-slot="step">
              <TraceCollapsibleTrigger><TraceLine><TraceTitle>Read</TraceTitle></TraceLine></TraceCollapsibleTrigger>
              <TraceCollapsibleContent>Text</TraceCollapsibleContent>
            </TraceCollapsible>
          </TraceCollapsibleContent>
        </TraceCollapsible>
      </div>
    ))
    // The step's line stands 100px under its group's, both in their own places.
    const step = slot("step")!
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const pad = this.getAttribute("aria-expanded") === "true" ? PAD : 0
      return { top: (step.contains(this) ? 100 : 0) + ROW - view().scrollTop - pad } as DOMRect
    })
    view().scrollTop = 40
    await act(async () => step.querySelector("button")!.click())
    expect(step.querySelector("button")!.getAttribute("aria-expanded")).toBe("false")
    expect(view().scrollTop).toBe(40)
  })

  it("moves nothing when it stands in its own place", async () => {
    await render(<Row />, 100)
    await press()
    expect(view().scrollTop).toBe(100)
    expect(body()!.style.marginTop).toBe("")
    expect(body()!.style.clipPath).toBe("")
  })

  it("gives the body and the view back as the opening ends, not as the closing it replaced does", async () => {
    await render(<Row />, 700)
    await press()
    const folded = body()!.style.marginTop
    await frames(3)
    await press()
    // Two frames on, the motions of the closing still run. Then the opening takes their place.
    await frames(3)
    await act(async () => replace())
    await frames(3)
    expect(body()!.style.marginTop).toBe(folded)
    expect(view().scrollTop).toBe(ROW - PAD)
    // The frame that lets go of the height is the one that gives both back.
    const height = () => slot("trace-collapsible-content")!.style.getPropertyValue("--collapsible-panel-height")
    expect(height()).toBe("400px")
    end()
    await vi.waitFor(() => expect(height()).toBe("auto"))
    expect(view().scrollTop).toBe(700)
    expect(body()!.style.marginTop).toBe("")
    expect(body()!.style.clipPath).toBe("")
  })

  it("owes both ways back to a row that is closed twice before it was whole again", async () => {
    await render(<Row />, 700)
    await press()
    await frames(3)
    await press()
    await act(async () => replace())
    // The reader goes on by 200px while the row opens again, and closes it once more.
    view().scrollTop += 200
    const at = view().scrollTop
    await press()
    expect(view().scrollTop).toBe(ROW - PAD)
    await frames(3)
    await press()
    await act(async () => replace())
    await frames(3)
    end()
    await vi.waitFor(() => expect(body()!.style.marginTop).toBe(""))
    expect(view().scrollTop).toBe(at + 700 - (ROW - PAD))
  })

  it("leaves no mark on a closed body that stays mounted", async () => {
    await render(<Row mounted />, 700)
    await press()
    expect(body()!.style.marginTop).not.toBe("")
    end()
    await vi.waitFor(() => expect(body()!.style.marginTop).toBe(""))
    expect(slot("trace-collapsible-content")!.hidden).toBe(true)
    expect(body()!.style.clipPath).toBe("")
    expect(view().scrollTop).toBe(ROW - PAD)
    await press()
    await frames(5)
    expect(view().scrollTop).toBe(ROW - PAD)
  })

  it("leaves the view alone after a press that closed nothing, and when the row closes by itself", async () => {
    await render(<Row keep open />, 700)
    await press()
    expect(view().scrollTop).toBe(700)
    await frames(2)
    await act(async () => root.render(<Row keep open={false} />))
    expect(head().getAttribute("aria-expanded")).toBe("false")
    expect(view().scrollTop).toBe(700)
  })
})

// @vitest-environment jsdom
/**
 * The light that passes over a running line (`shimmer`, base.css): only transforms move.
 * - Given a running line, an uploading file's name or a marker with the class, its words stand in
 *   the band and the text layer the class moves, and are read as one text.
 * - Given a title under a name of its own (a tool's, a plan's), it still has the class by which a
 *   running line finds it.
 * - Given a line cut while it runs, the pointer over it finds the whole text as its title: the text
 *   layer is what is cut then, and the band around it runs past both ends of the line.
 * - Given a running group's head in a narrow row, its clock stays on the line beside a short title:
 *   the room is reckoned from the words, not from the band.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { Attachment, AttachmentTitle } from "../src/components/attachment"
import { MarkerContent } from "../src/components/marker"
import { PlanStepTitle, PlanTitle } from "../src/components/plan"
import { ToolTitle } from "../src/components/tool"
import { TraceCollapsible, TraceCollapsibleTrigger, TraceLine, TraceMeta, TraceTitle } from "../src/components/trace"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
const render = (node: React.ReactNode) => act(() => root.render(node))

it("puts the words of every line that can shimmer into the two layers that move", () => {
  render(
    <>
      <TraceLine status="running">
        <TraceTitle>Running the tests</TraceTitle>
      </TraceLine>
      <Attachment state="uploading">
        <AttachmentTitle>report.pdf</AttachmentTitle>
      </Attachment>
      <MarkerContent className="shimmer">Thinking</MarkerContent>
    </>
  )
  for (const [slot, words] of [
    ["trace-title", "Running the tests"],
    ["attachment-title", "report.pdf"],
    ["marker-content", "Thinking"],
  ]) {
    const line = host.querySelector(`[data-slot=${slot}]`)!
    expect(line.querySelector(":scope > [data-shimmer=band] > [data-shimmer=text]")?.textContent).toBe(words)
    expect(line.textContent).toBe(words)
  }
})

it("finds the title of a running line under every name it goes by", () => {
  render(
    <TraceLine status="running">
      <TraceTitle>Searched</TraceTitle>
      <ToolTitle>Running pnpm test</ToolTitle>
      <PlanTitle>Plan</PlanTitle>
      <PlanStepTitle>Read the tests</PlanStepTitle>
    </TraceLine>
  )
  const line = host.querySelector("[data-slot=trace-line]")!
  expect(line.className).toContain("data-[status=running]:*:[.pk-trace-title]:shimmer")
  expect(line.querySelectorAll(":scope > .pk-trace-title")).toHaveLength(4)
})

it("gives a line cut while it runs its whole text as the title, and no other", async () => {
  render(
    <TraceLine status="running">
      <TraceTitle>Running every test of the workspace</TraceTitle>
    </TraceLine>
  )
  const title = host.querySelector<HTMLElement>("[data-slot=trace-title]")!
  const text = title.querySelector<HTMLElement>("[data-shimmer=text]")!
  const size = (el: HTMLElement, box: number, content: number) => {
    Object.defineProperties(el, {
      offsetWidth: { configurable: true, value: box },
      clientWidth: { configurable: true, value: box },
      scrollWidth: { configurable: true, value: content },
    })
  }
  const pointAt = async () => {
    title.dispatchEvent(new Event("pointerover", { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  // The band reaches past the line's end whether or not the text fits.
  size(title, 100, 300)
  size(text, 100, 100)
  await pointAt()
  expect(title.hasAttribute("title")).toBe(false)
  size(text, 100, 240)
  await pointAt()
  expect(title.title).toBe("Running every test of the workspace")
})

it("keeps a running group's clock beside a short title in a narrow row", () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList)
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(60)
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300)
  // A range that holds the band is as wide as the band.
  Range.prototype.getBoundingClientRect = function () {
    const held = this.startContainer as Element
    return { width: held.querySelector("[data-shimmer]") ? 400 : 60 } as DOMRect
  }
  try {
    render(
      <TraceCollapsible variant="group">
        <TraceCollapsibleTrigger>
          <TraceLine status="running">
            <TraceTitle>Thinking</TraceTitle>
            <TraceMeta>6s</TraceMeta>
          </TraceLine>
        </TraceCollapsibleTrigger>
      </TraceCollapsible>
    )
    const line = host.querySelector("[data-slot=trace-line]")!
    expect(line.hasAttribute("data-has-meta")).toBe(true)
    expect(line.hasAttribute("data-meta-wrap")).toBe(false)
  } finally {
    delete (Range.prototype as Partial<Range>).getBoundingClientRect
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

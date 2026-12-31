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
import { afterEach, beforeEach, expect, it } from "vitest"
import { TraceLine, TraceTitle } from "../src/components/trace"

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

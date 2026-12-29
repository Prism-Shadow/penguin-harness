// @vitest-environment jsdom
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  Tooltip,
  TooltipContent,
  TooltipHints,
  TooltipProvider,
  TooltipTrigger,
  useTooltipArea,
} from "../src/components/tooltip"

// A hint opens for a person who points: the pointer moved, or the keyboard moved the focus. The
// sidebar's drawer slid its first row under the pointer that had pressed the button, and the row's
// hint opened over the ones below it.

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

function render(node: ReactNode) {
  if (!root) {
    host = document.body.appendChild(document.createElement("div"))
    root = createRoot(host)
  }
  act(() => root!.render(<TooltipProvider delay={0}>{node}</TooltipProvider>))
}

const shown = () => document.querySelector('[data-slot="tooltip-content"][data-open]')?.textContent ?? null
const rest = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))

// What the browser sends as the pointer comes to an element: an enter, and a move only if it moved.
let place = 0
async function send(id: string, types: string[]) {
  for (const type of types)
    act(
      () =>
        void document
          .getElementById(id)!
          .dispatchEvent(
            new PointerEvent(type, { bubbles: true, pointerType: "mouse", clientX: place, clientY: place })
          )
    )
  await rest()
}
const moveTo = (id: string) => ((place += 10), send(id, ["pointerover", "pointermove"]))
const press = (id: string) => send(id, ["pointerdown"])
const slidesUnder = (id: string) => send(id, ["pointerover"])

function Hinted({ id }: { id: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<button id={id} />}>{id}</TooltipTrigger>
      <TooltipContent>{`About ${id}`}</TooltipContent>
    </Tooltip>
  )
}

function Area() {
  const { area, tooltip } = useTooltipArea(
    (target) => target.closest<HTMLElement>("button"),
    (control) => `About ${control.id}`
  )
  return (
    <div {...area}>
      <button id="row">row</button>
      {tooltip}
    </div>
  )
}

const hints = (target: Element) => (target.id === "row" ? { anchor: target, label: "About row" } : null)

const KINDS: Array<[string, ReactNode]> = [
  ["a tooltip", <Hinted id="row" />],
  ["a list's tooltip", <Area />],
  ["the hint of a clipped line", [<p key="p" id="row" />, <TooltipHints key="h" resolve={hints} delay={0} />]],
]

// First in this file: no place of the pointer is noted yet, as in a page that has just loaded.
it("a page that loads under a pointer at rest opens no hint, and the first move does", async () => {
  render(<Hinted id="row" />)
  await slidesUnder("row")
  expect(shown()).toBeNull()
  await send("row", ["pointermove"])
  expect(shown()).toBe("About row")
})

describe.each(KINDS)("%s", (_, thing) => {
  it("stays shut over what comes under a pointer at rest, and opens with the next move", async () => {
    render([<button key="open" id="open" />, <div key="thing">{thing}</div>])
    await moveTo("open")
    await press("open")
    await slidesUnder("row")
    expect(shown()).toBeNull()
    await send("row", ["pointermove"])
    expect(shown()).toBeNull()
    place += 1
    await send("row", ["pointermove"])
    expect(shown()).toBe("About row")
  })

  it("opens as the pointer comes to it", async () => {
    render([<button key="open" id="open" />, <div key="thing">{thing}</div>])
    await moveTo("open")
    await moveTo("row")
    expect(shown()).toBe("About row")
  })
})

// @vitest-environment jsdom
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { Dock, DockResizeHandle } from "../src/components/dock"

// After the dock is reopened its box is still growing for a few frames, while its inner part is
// laid out at the open size from the first. The resize handle measured the box: it reported a
// sliver, and the first arrow key "grew" the dock from that sliver to the 120px minimum.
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

/** A box of `height` px for the element. */
const sized = (el: Element, height: number) =>
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => ({ x: 0, y: 0, top: 0, left: 0, right: 800, bottom: height, width: 800, height, toJSON() {} }),
  })

let setOpen: (open: boolean) => void = () => {}
function Harness() {
  const [open, set] = useState(true)
  setOpen = set
  return (
    <Dock open={open} onOpenChange={set}>
      <DockResizeHandle />
    </Dock>
  )
}

describe("DockResizeHandle after a reopen", () => {
  it("measures the open size, not the box still opening", () => {
    host = document.createElement("div")
    document.body.append(host)
    root = createRoot(host)
    act(() => root!.render(<Harness />))
    act(() => setOpen(false))
    const dock = host.querySelector('[data-slot="dock"]')!
    // Mid-open: the box is 1px tall, its inner part already 256px.
    sized(dock, 1)
    sized(host.querySelector('[data-slot="dock-inner"]')!, 256)
    act(() => setOpen(true))
    const handle = host.querySelector<HTMLElement>('[data-slot="dock-resize-handle"]')!
    expect(handle.getAttribute("aria-valuenow")).toBe("256")
    act(() => void handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })))
    expect((dock as HTMLElement).style.getPropertyValue("--dock-size")).toBe("272px")
  })
})

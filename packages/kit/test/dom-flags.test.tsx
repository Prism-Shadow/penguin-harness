// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "../src/components/input-group"
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
} from "../src/components/trace"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

let host: HTMLDivElement | null = null
let root: Root | null = null

function mount(node: React.ReactNode) {
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => {
    root!.render(node)
  })
  return host
}

afterEach(() => {
  act(() => {
    root?.unmount()
  })
  host?.remove()
  host = null
  root = null
})

describe("explicit DOM presence flags replacing broad :has() selectors", () => {
  it("a row with something to open renders once, and is one again after its page was put away", () => {
    let renders = 0
    const Row = ({ shown, body }: { shown: boolean; body: boolean }) => (
      <React.Profiler id="row" onRender={() => (renders += 1)}>
        <React.Activity mode={shown ? "visible" : "hidden"}>
          <TraceCollapsible>
            <TraceCollapsibleTrigger>Row</TraceCollapsibleTrigger>
            {body && <TraceCollapsibleContent>Body</TraceCollapsibleContent>}
          </TraceCollapsible>
        </React.Activity>
      </React.Profiler>
    )
    const el = mount(<Row shown body />)
    expect(renders).toBe(1)
    const line = (shown: boolean, body: boolean) => {
      act(() => root!.render(<Row shown={shown} body={body} />))
      return el.querySelector("[data-slot=trace-collapsible-trigger]")!.tagName
    }
    line(false, true)
    expect(line(true, true)).toBe("BUTTON")

    // What goes and comes while the page is away counts once it is back.
    line(false, false)
    expect(line(true, false)).toBe("DIV")
    line(false, true)
    expect(line(true, true)).toBe("BUTTON")
  })

  it("syncs InputGroup addon, textarea, disabled, and invalid flags onto its root", () => {
    const el = mount(
      <InputGroup>
        <InputGroupAddon align="block-end">Footer</InputGroupAddon>
        <InputGroupTextarea disabled aria-invalid="true" />
      </InputGroup>,
    )
    const group = el.querySelector("[data-slot=input-group]")!
    expect(group.hasAttribute("data-has-textarea")).toBe(true)
    expect(group.hasAttribute("data-has-block-end")).toBe(true)
    expect(group.hasAttribute("data-has-block")).toBe(true)
    expect(group.hasAttribute("data-control-disabled")).toBe(true)
    expect(group.hasAttribute("data-control-invalid")).toBe(true)
  })
})

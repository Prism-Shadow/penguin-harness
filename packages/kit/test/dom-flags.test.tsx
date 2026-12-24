// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { Dock } from "../src/components/dock"
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "../src/components/input-group"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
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
  it("marks the parent of a right Dock with data-dock-host and clears it on unmount", () => {
    const el = mount(
      <div data-testid="shell">
        <Dock side="right" defaultValue="a" />
      </div>,
    )
    const shell = el.querySelector("[data-testid=shell]")!
    expect(shell.hasAttribute("data-dock-host")).toBe(true)

    act(() => {
      root!.render(
        <div data-testid="shell">
          <Dock side="bottom" defaultValue="a" />
        </div>,
      )
    })
    expect(shell.hasAttribute("data-dock-host")).toBe(false)
  })

  it("marks Trace with data-has-disclosing-trace only when a collapsible row can disclose", () => {
    const el = mount(
      <Trace>
        <TraceCollapsible>
          <TraceCollapsibleTrigger>
            <TraceLine>
              <TraceTitle>Static row</TraceTitle>
            </TraceLine>
          </TraceCollapsibleTrigger>
        </TraceCollapsible>
      </Trace>,
    )
    const trace = el.querySelector("[data-slot=trace]")!
    expect(trace.hasAttribute("data-has-disclosing-trace")).toBe(false)

    act(() => {
      root!.render(
        <Trace>
          <TraceCollapsible>
            <TraceCollapsibleTrigger>
              <TraceLine>
                <TraceTitle>Disclosing row</TraceTitle>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>Body</TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>,
      )
    })
    expect(trace.hasAttribute("data-has-disclosing-trace")).toBe(true)
  })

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

  it("marks a non-trace wrapper holding TraceIcon with data-trace-icon-wrap", () => {
    const el = mount(
      <TraceLine>
        <span data-testid="wrap">
          <TraceIcon>
            <svg />
          </TraceIcon>
        </span>
        <TraceTitle>Item</TraceTitle>
      </TraceLine>,
    )
    const wrap = el.querySelector("[data-testid=wrap]")!
    expect(wrap.hasAttribute("data-trace-icon-wrap")).toBe(true)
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

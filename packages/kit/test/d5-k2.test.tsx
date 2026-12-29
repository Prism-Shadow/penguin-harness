// @vitest-environment jsdom
// Controls, overlays and dates fixes from review round d5 (package K2).
import * as React from "react"
import { act } from "react"
import { createPortal } from "react-dom"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"
import { fakeResize } from "./fake-resize"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "../src/components/alert"
import { InputGroup, InputGroupAddon, InputGroupInput } from "../src/components/input-group"
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let cleanup: (() => void)[] = []
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function mount(node: React.ReactNode) {
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  act(() => root.render(node))
  cleanup.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return host
}

describe("InputGroupAddon click (d5 K2-02)", () => {
  it("never focuses a select's hidden input, and ignores clicks bubbled from a portalled popup", () => {
    const popup = document.createElement("div")
    document.body.append(popup)
    cleanup.push(() => popup.remove())
    const host = mount(
      <InputGroup>
        <textarea data-testid="field" />
        <InputGroupAddon align="block-end">
          <span data-testid="blank">blank</span>
          {/* Base UI Select's hidden input: focusing it hands focus to the trigger with a ring. */}
          <input data-testid="hidden" aria-hidden="true" tabIndex={-1} readOnly />
          {createPortal(<span data-testid="segment" role="radio" aria-checked="false" />, popup)}
        </InputGroupAddon>
      </InputGroup>
    )
    const hidden = host.querySelector<HTMLInputElement>("[data-testid=hidden]")!
    const onFocus = vi.fn()
    hidden.addEventListener("focus", onFocus)
    act(() => popup.querySelector<HTMLElement>("[data-testid=segment]")!.click())
    act(() => host.querySelector<HTMLElement>("[data-testid=blank]")!.click())
    expect(onFocus).not.toHaveBeenCalled()
    expect(document.activeElement).not.toBe(hidden)
  })

  it("still focuses a real field when its addon is clicked", () => {
    const host = mount(
      <InputGroup>
        <InputGroupInput data-testid="field" />
        <InputGroupAddon>
          <span data-testid="icon">icon</span>
        </InputGroupAddon>
      </InputGroup>
    )
    act(() => host.querySelector<HTMLElement>("[data-testid=icon]")!.click())
    expect(document.activeElement).toBe(host.querySelector("[data-testid=field]"))
  })
})

describe("Alert actions stack when the title would wrap beside them (d5 K2-03)", () => {
  // jsdom lays nothing out: an element's one-row width is its data-w; 632 = the 677px alert less padding and icon column.
  function layout(alertWidth: number) {
    fakeResize()
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(
      () => [{}] as unknown as DOMRectList
    )
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.dataset.slot === "alert" ? alertWidth : 0
    })
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { width: Number(this.dataset.w ?? 0) } as DOMRect
    })
  }
  const render = (title: number, actions: number) =>
    mount(
      <Alert style={{ columnGap: "8px" }}>
        <AlertTitle data-w={title}>The conversation outgrew the model's context window</AlertTitle>
        <AlertDescription>Start a new chat or compact.</AlertDescription>
        <AlertAction data-w={actions}>actions</AlertAction>
      </Alert>
    ).querySelector<HTMLElement>("[data-slot=alert]")!

  it("stacks at 1024 without a dock: actions under half the alert, but the title would wrap (en)", () => {
    layout(632)
    expect("stacked" in render(330, 304.8).dataset).toBe(true)
  })

  it("stays inline when the title fits beside the actions (zh at the same width)", () => {
    layout(632)
    expect("stacked" in render(250, 304.8).dataset).toBe(false)
  })

  // The class is the kit Button's for an icon alone, on the button itself or on a tooltip's trigger.
})

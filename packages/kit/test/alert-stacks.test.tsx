// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"
import { fakeResize } from "./fake-resize"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "../src/components/alert"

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

describe("an alert's actions go below its title when the title would wrap beside them", () => {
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
})

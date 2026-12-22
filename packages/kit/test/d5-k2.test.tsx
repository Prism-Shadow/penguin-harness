// @vitest-environment jsdom
// Controls, overlays and dates fixes from review round d5 (package K2).
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import * as React from "react"
import { act } from "react"
import { createPortal } from "react-dom"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import { Alert, AlertAction, AlertDescription, AlertTitle } from "../src/components/alert"
import { InputGroup, InputGroupAddon, InputGroupInput } from "../src/components/input-group"
import { formatDate, formatDateRange } from "../src/lib/date-time"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const source = (file: string) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), "utf8")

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
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      }
    )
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

  it("keeps the d4 K2-03 rule: actions wider than half the alert stack whatever the title", () => {
    layout(533)
    expect("stacked" in render(100, 304.8).dataset).toBe(true)
  })

  // The class is the kit Button's for an icon alone, on the button itself or on a tooltip's trigger.
  const close = <button className="pk-button-size-icon-xs" aria-label="Close" />
  const withClose = (alertWidth: number, actionsWidth: number, before?: React.ReactNode) => {
    layout(alertWidth)
    return mount(
      <Alert style={{ columnGap: "8px" }}>
        <AlertTitle data-w={600}>A title longer than the alert is wide</AlertTitle>
        <AlertAction data-w={actionsWidth}>
          {before}
          {close}
        </AlertAction>
      </Alert>
    ).querySelector<HTMLElement>("[data-slot=alert]")!
  }

  it("leaves a close button by itself beside the text, however long the title", () => {
    const alert = withClose(300, 24)
    expect(alert.dataset.close).toBe("alone")
    expect("stacked" in alert.dataset).toBe(false)
  })

  it("tells a close button after other buttons apart, and measures it in their row", () => {
    const alert = withClose(300, 160, <button>Update now</button>)
    expect(alert.dataset.close).toBe("last")
    expect("stacked" in alert.dataset).toBe(true)
    expect(alert.querySelector("[data-one-row]")).toBeNull()
  })

  it("marks no alert whose last button has words", () => {
    expect("close" in render(100, 60).dataset).toBe(false)
  })
})

describe("Popup gutters (d5 K2-05)", () => {
  it("gives the context menu, hover card and navigation menu the 16px collision padding", () => {
    expect(source("../src/components/context-menu.tsx")).toMatch(
      /collisionPadding=\{collisionPadding \?\? POPUP_COLLISION_PADDING\}/
    )
    for (const file of ["../src/components/hover-card.tsx", "../src/components/navigation-menu.tsx"]) {
      expect(source(file)).toMatch(/collisionPadding = POPUP_COLLISION_PADDING/)
      expect(source(file)).toMatch(/collisionPadding=\{collisionPadding\}/)
    }
  })
})

describe("Chinese dates spaced as the calendar caption (d5 K2-06)", () => {
  const d = (y: number, m: number, day: number) => new Date(y, m - 1, day)
  it("puts a space between each digit run and its character", () => {
    expect(formatDate(d(2026, 6, 30), "zh-CN")).toBe("2026 年 6 月 30 日")
    expect(formatDateRange(d(2026, 6, 30), d(2026, 7, 7), "zh-CN")).toBe("2026 年 6 月 30 日至 7 月 7 日")
  })
  it("leaves English as it was", () => {
    expect(formatDate(d(2026, 6, 30), "en-US")).toBe("Jun 30, 2026")
  })
})

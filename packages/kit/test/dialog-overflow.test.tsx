// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"

import { DialogBody } from "../src/components/dialog"

// jsdom lays nothing out, so each test says what the browser would measure.
const descriptors = {
  scrollHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight"),
  clientHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight"),
}

afterEach(() => {
  for (const [key, d] of Object.entries(descriptors)) if (d) Object.defineProperty(HTMLElement.prototype, key, d)
  document.body.innerHTML = ""
})

function mountBody(scroll: number, client: number) {
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => scroll })
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => client })
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  act(() => root.render(<DialogBody style={{ paddingBottom: "4px" }}>rows</DialogBody>))
  const body = host.querySelector<HTMLElement>("[data-slot=dialog-body]")!
  return { body, unmount: () => act(() => root.unmount()) }
}

describe("what counts as an overflow of a dialog's body", () => {
  it("does not count an overflow within its end padding: no fade, no tab stop", () => {
    // Edit scheduled task: scrollHeight 700, clientHeight 697, py-1 (4.48px in the app).
    const { body, unmount } = mountBody(700, 697)
    expect(body.hasAttribute("data-overflowing")).toBe(false)
    expect(body.getAttribute("tabindex")).toBeNull()
    expect(body.getAttribute("role")).toBeNull()
    unmount()
  })

  it("keeps a real overflow scrolling: marked, a tab stop and a region", () => {
    const { body, unmount } = mountBody(531, 416)
    expect(body.hasAttribute("data-overflowing")).toBe(true)
    expect(body.getAttribute("tabindex")).toBe("0")
    expect(body.getAttribute("role")).toBe("region")
    unmount()
  })
})

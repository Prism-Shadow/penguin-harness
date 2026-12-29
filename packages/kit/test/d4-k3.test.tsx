// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"

import { DialogBody } from "../src/components/dialog"
import { PopupAnchorProvider, PopupAnchorReset, usePopupPlacement } from "../src/components/popover"

// jsdom lays nothing out: these pin the recipes and the measurements behind the d4 K3 fixes
// (measured with Playwright in .review/d4/fix/K3.md).

const descriptors = {
  scrollHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight"),
  clientHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight"),
}
const matchMedia = window.matchMedia

afterEach(() => {
  for (const [key, d] of Object.entries(descriptors)) if (d) Object.defineProperty(HTMLElement.prototype, key, d)
  window.matchMedia = matchMedia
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

describe("DialogBody overflow threshold (d4 K3-01, regression of d3 K3-04)", () => {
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

describe("Composer popups share the composer's footprint on a phone (d4 K3-04, DG)", () => {
  function Probe({ onPosition }: { onPosition: (p: ReturnType<typeof usePopupPlacement>) => void }) {
    onPosition(usePopupPlacement({ side: "bottom", align: "center" }))
    return null
  }

  function placeAt(narrow: boolean, provide: boolean, reset = false) {
    window.matchMedia = ((query: string) => ({
      matches: narrow,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
    let position!: ReturnType<typeof usePopupPlacement>
    const anchor = { current: document.createElement("div") }
    const probe = <Probe onPosition={(p) => (position = p)} />
    const inner = reset ? <PopupAnchorReset>{probe}</PopupAnchorReset> : probe
    const host = document.createElement("div")
    const root = createRoot(host)
    act(() => root.render(provide ? <PopupAnchorProvider anchor={anchor}>{inner}</PopupAnchorProvider> : inner))
    act(() => root.unmount())
    return { position, anchor }
  }

  it("below sm, inside the provider, anchors to its element on its inline edges", () => {
    const { position, anchor } = placeAt(true, true)
    expect(position.anchor).toBe(anchor)
    expect(position.footprint).toBe("")
    expect(position.placement).toEqual({ side: "top", align: "start", alignOffset: 0 })
    expect(position.collisionPadding).toEqual({ top: 16, bottom: 16, left: 0, right: 0 })
  })

  it("does not reach a popup opened from inside a popup (a submenu)", () => {
    expect(placeAt(true, true, true).position.anchor).toBeUndefined()
  })
})

void React

// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"

import { PopupAnchorProvider, PopupAnchorReset, usePopupPlacement } from "../src/components/popover"

const matchMedia = window.matchMedia

afterEach(() => {
  window.matchMedia = matchMedia
  document.body.innerHTML = ""
})

describe("a popup placed along the element that a provider names, on a phone", () => {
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

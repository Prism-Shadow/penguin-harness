// @vitest-environment jsdom
/**
 * The right-click that opens a menu, on a Mac, where the menu opens on the press.
 *
 * - Given a right-click whose release slips onto an entry within half a second, then the menu stays
 *   open and nothing runs.
 * - Given a press held for longer and released over an entry, then that entry runs (the press, drag
 *   and release of a native menu).
 * - Given a popup opened from inside the area, when it is right-clicked, then the area's menu stays
 *   shut: the event reaches the area through React, not on the page. An area whose popups hold its
 *   own things (`popups`, a folder of apps) opens it there too.
 * - Given the menu opened from the keyboard, then its first entry has the focus; a right-click
 *   chooses none.
 * - Given a finger that holds the area until its menu opens, when it lifts, then it does not tap what
 *   is under it; a short touch still does.
 */
import * as React from "react"
import { createPortal } from "react-dom"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.hoisted(() => {
  // Read once, as Base UI loads: only a Mac lets a release over an entry run it.
  Object.defineProperty(navigator, "platform", { value: "MacIntel", configurable: true })
})

import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "../src/components/context-menu"

let cleanup: () => Promise<void>
const ran = vi.fn()

const mount = async (popups?: boolean) => {
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  await React.act(async () =>
    root.render(
      <ContextMenu>
        <ContextMenuTrigger popups={popups}>
          <button>Row</button>
          {createPortal(<p>Popup</p>, document.body)}
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem onClick={ran}>Open</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    )
  )
  cleanup = async () => {
    await React.act(async () => root.unmount())
    host.remove()
  }
}
beforeEach(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  ran.mockClear()
  await mount()
})
afterEach(() => cleanup())

const fire = (target: Element, type: string, x: number, at: number) =>
  React.act(async () => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 2, clientX: x, clientY: 10 })
    Object.defineProperty(event, "timeStamp", { value: at })
    target.dispatchEvent(event)
  })
const row = () => document.querySelector("button")!
const entry = () => document.querySelector('[role="menuitem"]')

describe("a right-click on a Mac", () => {
  it("runs nothing when its release slips onto an entry", async () => {
    await fire(row(), "contextmenu", 10, 1000)
    await fire(entry()!, "mouseup", 16, 1120)
    expect(ran).not.toHaveBeenCalled()
    expect(entry()).not.toBeNull()
  })

  it("runs the entry a held press is released over", async () => {
    await fire(row(), "contextmenu", 10, 1000)
    await fire(entry()!, "mouseup", 16, 1700)
    expect(ran).toHaveBeenCalledTimes(1)
  })

  it("opens on the first entry from the keyboard alone", async () => {
    await fire(row(), "contextmenu", 10, 1000)
    const menu = () => document.querySelector<HTMLElement>('[role="menu"]')!
    await vi.waitFor(() => expect(document.activeElement).toBe(menu()))
    const press = (target: Element, key: string) =>
      React.act(async () => {
        target.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey: key === "F10", bubbles: true, cancelable: true }))
      })
    await press(menu(), "Escape")
    await press(row(), "F10")
    await vi.waitFor(() => expect(document.activeElement).toBe(entry()))
  })

  it("opens nothing from a right-click in a popup of the area", async () => {
    await fire(document.querySelector("p")!, "contextmenu", 10, 1000)
    expect(entry()).toBeNull()
  })

  it("opens there too where the area's popups hold its own things", async () => {
    await cleanup()
    await mount(true)
    await fire(document.querySelector("p")!, "contextmenu", 10, 1000)
    expect(entry()).not.toBeNull()
  })
})

describe("a finger", () => {
  const touch = (type: string) => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : [{ clientX: 10, clientY: 10 }] })
    row().dispatchEvent(event)
    return event
  }
  const lifts = async (after: number) => {
    await React.act(async () => {
      touch("touchstart")
      await new Promise((done) => setTimeout(done, after))
    })
    let tapped = true
    await React.act(async () => {
      tapped = !touch("touchend").defaultPrevented
    })
    return tapped
  }

  it("that held the row for its menu does not tap it as it lifts", async () => {
    expect(await lifts(700)).toBe(false)
    expect(entry()).not.toBeNull()
  })

  it("that only touched the row taps it", async () => {
    expect(await lifts(0)).toBe(true)
    expect(entry()).toBeNull()
  })
})

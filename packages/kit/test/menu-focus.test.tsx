// @vitest-environment jsdom
/**
 * Where the focus is around a menu, the right-click menu and the "…" menu alike.
 *
 * - Given a person writing in a field, when they right-click a thing, then its menu opens and the
 *   press took the focus from nobody; a press in a field of the thing itself is the field's.
 * - When the menu closes (an entry's key, Escape), then the field has the focus with that press,
 *   before the menu has faded out.
 * - An entry that puts the focus somewhere itself keeps it there.
 * - The rest of a held key is not typed into the field.
 * - A right-click on the open menu brings up no other.
 * - A menu opened through `open` stands on its first entry when a key opened it (`fromKey`), and
 *   only then.
 */
import * as React from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import * as context from "../src/components/context-menu"
import * as dropdown from "../src/components/dropdown-menu"

const KINDS = {
  "context menu": {
    Root: context.ContextMenu,
    Trigger: context.ContextMenuTrigger,
    Content: context.ContextMenuContent,
    Item: context.ContextMenuItem,
    open: { type: "contextmenu", button: 2 },
  },
  "dropdown menu": {
    Root: dropdown.DropdownMenu,
    Trigger: dropdown.DropdownMenuTrigger,
    Content: dropdown.DropdownMenuContent,
    Item: dropdown.DropdownMenuItem,
    open: { type: "click", button: 0 },
  },
}

let cleanup: () => Promise<void>
const by = (id: string) => document.getElementById(id)!
const menu = () => document.querySelector<HTMLElement>('[role="menu"]')
const fire = (target: Element, event: Event) =>
  React.act(async () => {
    target.dispatchEvent(event)
  })
const mouse = (type: string, button: number) =>
  new MouseEvent(type, { bubbles: true, cancelable: true, button })
const key = (init: KeyboardEventInit) =>
  new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
afterEach(() => cleanup())

describe.each(Object.entries(KINDS))("focus around a %s", (_name, kit) => {
  beforeEach(async () => {
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    await React.act(async () =>
      root.render(
        <>
          <textarea id="message" />
          <input id="other" />
          <kit.Root>
            <kit.Trigger render={<div id="thing" />}>
              <span id="words">Tides</span>
              <input id="inside" />
            </kit.Trigger>
            <kit.Content>
              <kit.Item hotkey="c">Copy</kit.Item>
              <kit.Item hotkey="r" onClick={() => by("other").focus()}>
                Rename
              </kit.Item>
            </kit.Content>
          </kit.Root>
        </>
      )
    )
    cleanup = async () => {
      await React.act(async () => root.unmount())
      host.remove()
    }
    by("message").focus()
    await fire(by("words"), mouse(kit.open.type, kit.open.button))
    await React.act(async () => menu()!.focus())
  })

  it("lets a right button's press take the focus from nobody, but leaves a field its own", async () => {
    const press = mouse("mousedown", 2)
    const inField = mouse("mousedown", 2)
    const left = mouse("mousedown", 0)
    await fire(by("words"), press)
    await fire(by("inside"), inField)
    await fire(by("words"), left)
    expect([press, inField, left].map((event) => event.defaultPrevented)).toEqual([true, false, false])
  })

  it.each([
    ["an entry's key", { key: "c", code: "KeyC" }],
    ["Escape", { key: "Escape", code: "Escape" }],
  ])("gives the focus back with the press of %s", async (_what, init) => {
    await fire(document.activeElement!, key(init))
    expect(document.activeElement).toBe(by("message"))
  })

  it("leaves the focus where an entry put it", async () => {
    await fire(menu()!, key({ key: "r", code: "KeyR" }))
    expect(document.activeElement).toBe(by("other"))
  })

  it("types nothing of a held key into the field", async () => {
    await fire(menu()!, key({ key: "c", code: "KeyC" }))
    const held = key({ key: "c", code: "KeyC", repeat: true })
    const next = key({ key: "c", code: "KeyC" })
    await fire(by("message"), held)
    await fire(by("message"), next)
    expect([held, next].map((event) => event.defaultPrevented)).toEqual([true, false])
  })

  it("holds a right-click on the open menu", async () => {
    const event = mouse("contextmenu", 2)
    await fire(menu()!, event)
    expect(event.defaultPrevented).toBe(true)
  })
})

describe("a menu opened through `open`", () => {
  it.each([true, false])("by a key: %s", async (fromKey) => {
    const root = createRoot(document.body.appendChild(document.createElement("div")))
    cleanup = () => React.act(async () => root.unmount())
    const anchor = { getBoundingClientRect: () => new DOMRect(10, 10, 0, 0) }
    await React.act(async () =>
      root.render(
        <dropdown.DropdownMenu open>
          <dropdown.DropdownMenuContent anchor={anchor} fromKey={fromKey}>
            <dropdown.DropdownMenuItem>Copy</dropdown.DropdownMenuItem>
            <dropdown.DropdownMenuItem>Quote</dropdown.DropdownMenuItem>
          </dropdown.DropdownMenuContent>
        </dropdown.DropdownMenu>
      )
    )
    const first = document.querySelector('[role="menuitem"]')
    await vi.waitFor(() => expect(document.activeElement).toBe(fromKey ? first : menu()))
  })
})

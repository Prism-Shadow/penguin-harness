// @vitest-environment jsdom
/**
 * An entry's key in a menu (`hotkey`), in the right-click menu and the "…" menu alike.
 *
 * - Given an open menu, when the key of an entry is pressed, then that entry runs once and the
 *   menu closes, even where type-ahead would have gone to another entry.
 * - The key is what the press types; with a Chinese input method on, or on a Cyrillic layout, it is
 *   the key's place on the board.
 * - Removing answers to ⌫ and to Delete.
 * - Nothing runs from an entry that is off, a held key, a chord with ⌘, Ctrl or ⌥, a menu that has
 *   closed, or a field inside the menu; a letter no entry has is still type-ahead.
 * - A submenu answers for its own entries, never for its parent's.
 */
import * as React from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import * as context from "../src/components/context-menu"
import * as dropdown from "../src/components/dropdown-menu"

const KINDS = {
  "context menu": {
    Root: context.ContextMenu,
    Content: context.ContextMenuContent,
    Item: context.ContextMenuItem,
    Sub: context.ContextMenuSub,
    SubTrigger: context.ContextMenuSubTrigger,
    SubContent: context.ContextMenuSubContent,
  },
  "dropdown menu": {
    Root: dropdown.DropdownMenu,
    Content: dropdown.DropdownMenuContent,
    Item: dropdown.DropdownMenuItem,
    Sub: dropdown.DropdownMenuSub,
    SubTrigger: dropdown.DropdownMenuSubTrigger,
    SubContent: dropdown.DropdownMenuSubContent,
  },
}

let cleanup: (() => Promise<void>) | undefined

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
afterEach(async () => {
  await cleanup?.()
  cleanup = undefined
})

async function mount(node: React.ReactNode) {
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  await React.act(async () => root.render(node))
  cleanup = async () => {
    await React.act(async () => root.unmount())
    host.remove()
  }
}

const menu = () => document.querySelector<HTMLElement>('[role="menu"]')
const item = (text: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => el.textContent?.startsWith(text))!

/** Presses a key where the focus is (or on `target`); true when the press was taken. */
async function press(init: KeyboardEventInit, target: Element = document.activeElement ?? menu()!) {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })
  await React.act(async () => {
    target.dispatchEvent(event)
  })
  return event.defaultPrevented
}

describe.each(Object.entries(KINDS))("hotkeys in a %s", (_name, M) => {
  const ran = vi.fn<(id: string) => void>()
  beforeEach(() => ran.mockClear())

  function Menu({ children }: { children?: React.ReactNode }) {
    return (
      <M.Root defaultOpen>
        <M.Content>
          <M.Item onClick={() => ran("paste")}>Paste</M.Item>
          <M.Item hotkey="p" onClick={() => ran("pin")}>
            Pin
          </M.Item>
          <M.Item hotkey="r" onClick={() => ran("rename")}>
            Rename
          </M.Item>
          <M.Item hotkey="u" disabled onClick={() => ran("unread")}>
            Mark as unread
          </M.Item>
          <M.Item hotkey="backspace" variant="destructive" onClick={() => ran("delete")}>
            Delete
          </M.Item>
          {children}
        </M.Content>
      </M.Root>
    )
  }
  const open = async (children?: React.ReactNode) => {
    await mount(<Menu>{children}</Menu>)
    // Removing takes no key from before the menu was drawn (menu-focus.test.tsx).
    await React.act(async () => void (await new Promise(requestAnimationFrame)))
    await React.act(async () => menu()!.focus())
  }

  it("shows the key at the entry's end and says it to a screen reader, not in the entry's name", async () => {
    await open()
    const key = item("Rename").querySelector('[data-slot="menu-hotkey"]')!
    expect(key.textContent).toBe("R")
    expect(key.getAttribute("aria-hidden")).toBe("true")
    expect(item("Rename").getAttribute("aria-keyshortcuts")).toBe("R")
    expect(item("Delete").getAttribute("aria-keyshortcuts")).toBe("Backspace Delete")
    expect(item("Paste").hasAttribute("aria-keyshortcuts")).toBe(false)
  })

  it("runs the entry once and closes, though type-ahead would go to an earlier entry", async () => {
    await open()
    expect(await press({ key: "p", code: "KeyP" })).toBe(true)
    expect(ran.mock.calls).toEqual([["pin"]])
    expect(menu()?.hasAttribute("data-open") ?? false).toBe(false)
  })

  it.each([
    ["with a Chinese input method on", { key: "Process", code: "KeyR" }],
    ["on a Cyrillic layout", { key: "к", code: "KeyR" }],
    ["on Dvorak, by the letter printed on the key", { key: "r", code: "KeyO" }],
    ["with Caps Lock on", { key: "R", code: "KeyR" }],
  ])("runs it %s", async (_when, init) => {
    await open()
    await press(init)
    expect(ran.mock.calls).toEqual([["rename"]])
  })

  it.each(["Backspace", "Delete"])("removes with %s", async (key) => {
    await open()
    await press({ key, code: key })
    expect(ran.mock.calls).toEqual([["delete"]])
  })

  it("runs nothing from an entry that is off, a held key or a chord", async () => {
    await open()
    await press({ key: "u", code: "KeyU" })
    await press({ key: "r", code: "KeyR", repeat: true })
    await press({ key: "r", code: "KeyR", metaKey: true })
    await press({ key: "r", code: "KeyR", ctrlKey: true })
    await press({ key: "®", code: "KeyR", altKey: true })
    expect(ran).not.toHaveBeenCalled()
    expect(menu()!.hasAttribute("data-open")).toBe(true)
  })

  it("runs nothing once the menu has closed", async () => {
    await open()
    const closing = menu()!
    await press({ key: "r", code: "KeyR" }, closing)
    await press({ key: "p", code: "KeyP" }, closing)
    expect(ran.mock.calls).toEqual([["rename"]])
  })

  it("leaves a field inside the menu its typing", async () => {
    await open(<input aria-label="Filter" />)
    const field = document.querySelector("input")!
    await press({ key: "r", code: "KeyR" }, field)
    expect(ran).not.toHaveBeenCalled()
  })

  it("leaves a letter no entry has to type-ahead", async () => {
    await open()
    await press({ key: "m", code: "KeyM" })
    await React.act(async () => {})
    expect(ran).not.toHaveBeenCalled()
    expect(menu()!.hasAttribute("data-open")).toBe(true)
  })

  it("answers a submenu's keys from the submenu alone", async () => {
    await open(
      <M.Sub defaultOpen>
        <M.SubTrigger>Move</M.SubTrigger>
        <M.SubContent>
          <M.Item hotkey="n" onClick={() => ran("new project")}>
            New project
          </M.Item>
        </M.SubContent>
      </M.Sub>
    )
    const inner = item("New project")
    await React.act(async () => inner.focus())
    await press({ key: "r", code: "KeyR" }, inner)
    expect(ran).not.toHaveBeenCalled()
    await press({ key: "n", code: "KeyN" }, inner)
    expect(ran.mock.calls).toEqual([["new project"]])
  })
})

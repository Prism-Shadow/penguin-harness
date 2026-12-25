// @vitest-environment jsdom
/**
 * Where the focus is around a menu, the right-click menu and the "…" menu alike.
 *
 * - Given a person writing in a field, when they right-click a thing, then its menu opens and the
 *   press took the focus from nobody; a press in a field of the thing itself is the field's.
 * - A key pressed before the open menu has the focus is the menu's, and no letter in the field; a
 *   shortcut and a word being composed are left alone.
 * - An entry that deletes runs by no key that was pressed before the menu was drawn, also when the
 *   menu has the focus by the time the key arrives; by the next press it runs.
 * - When the menu closes (an entry's key, Escape), then the field has the focus with that press,
 *   before the menu has faded out.
 * - An entry that puts the focus somewhere itself keeps it there.
 * - The rest of a held key is not typed into the field.
 * - A key that opened a menu, or a submenu, and is held (Enter, Space, an arrow) only opens it; the
 *   next press is the menu's again.
 * - A second menu that opens while the first still fades out keeps the focus, and its keys work.
 * - An entry of a submenu gives the focus back to the field too, and an open submenu leaves the
 *   keys to its menu while the focus is there.
 * - A right-click on the open menu brings up no other.
 * - An open menu that gets lower keeps the entry with the focus in sight.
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
    Sub: context.ContextMenuSub,
    SubTrigger: context.ContextMenuSubTrigger,
    SubContent: context.ContextMenuSubContent,
    open: { type: "contextmenu", button: 2 },
  },
  "dropdown menu": {
    Root: dropdown.DropdownMenu,
    Trigger: dropdown.DropdownMenuTrigger,
    Content: dropdown.DropdownMenuContent,
    Item: dropdown.DropdownMenuItem,
    Sub: dropdown.DropdownMenuSub,
    SubTrigger: dropdown.DropdownMenuSubTrigger,
    SubContent: dropdown.DropdownMenuSubContent,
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
afterEach(() => {
  vi.restoreAllMocks()
  return cleanup()
})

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
              <kit.Sub>
                <kit.SubTrigger>Move</kit.SubTrigger>
                <kit.SubContent>
                  <kit.Item hotkey="h">Harbour</kit.Item>
                </kit.SubContent>
              </kit.Sub>
            </kit.Content>
          </kit.Root>
          <kit.Root>
            <kit.Trigger render={<div id="second" />}>Letters</kit.Trigger>
            <kit.Content>
              <kit.Item hotkey="d" onClick={() => (by("second").dataset.done = "")}>
                Duplicate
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

  it("leaves the focus in a second menu that opened while the first faded out", async () => {
    let faded = () => {}
    const fade = { finished: new Promise<void>((resolve) => (faded = resolve)) } as unknown as Animation
    const first = menu()!
    first.getAnimations = () => [fade]
    await fire(first, key({ key: "Escape", code: "Escape" }))
    await fire(by("second"), mouse(kit.open.type, kit.open.button))
    const second = document.querySelector<HTMLElement>('[role="menu"][data-open]')!
    expect(first.isConnected).toBe(true)
    await React.act(async () => second.focus())
    await React.act(async () => faded())
    await vi.waitFor(() => expect(first.isConnected).toBe(false))
    expect(second.contains(document.activeElement)).toBe(true)
    await fire(document.activeElement!, key({ key: "d", code: "KeyD" }))
    expect(by("second").dataset.done).toBe("")
  })

  it.each(["message", "first"])("gives a second menu its first key, pressed in the %s", async (where) => {
    const first = menu()!
    first.getAnimations = () => [{ finished: new Promise(() => {}) } as unknown as Animation]
    await fire(first, key({ key: "c", code: "KeyC" }))
    // The menu takes the focus in the next frame, which does not come here.
    vi.spyOn(globalThis, "requestAnimationFrame").mockReturnValue(0)
    await fire(by("second"), mouse(kit.open.type, kit.open.button))
    expect(first.isConnected).toBe(true)
    // It has no focus yet: that is still in the message box, or in the menu that fades out.
    const at = where === "first" ? first : by("message")
    await React.act(async () => at.focus())
    expect(document.activeElement).toBe(at)
    const press = key({ key: "d", code: "KeyD" })
    await fire(at, press)
    expect(press.defaultPrevented).toBe(true)
    expect(by("second").dataset.done).toBe("")
  })

  it("leaves the keys to the menu while its submenu is open beside it", async () => {
    const trigger = document.querySelector<HTMLElement>('[role="menuitem"][aria-haspopup="menu"]')!
    await React.act(async () => trigger.focus())
    await fire(trigger, key({ key: "ArrowRight", code: "ArrowRight" }))
    expect(document.querySelectorAll('[role="menu"][data-open]')).toHaveLength(2)
    await React.act(async () => trigger.focus())
    await fire(trigger, key({ key: "r", code: "KeyR" }))
    expect(document.activeElement).toBe(by("other"))
  })

  it("gives the focus back from an entry of a submenu", async () => {
    const trigger = document.querySelector<HTMLElement>('[role="menuitem"][aria-haspopup="menu"]')!
    await React.act(async () => trigger.focus())
    await fire(trigger, key({ key: "ArrowRight", code: "ArrowRight" }))
    const entry = document.querySelector<HTMLElement>('[data-hotkey="h"]')!
    await React.act(async () => entry.focus())
    await fire(entry, key({ key: "h", code: "KeyH" }))
    await vi.waitFor(() => expect(menu()).toBeNull())
    expect(document.activeElement).toBe(by("message"))
  })

  it("types nothing of a held key into the field", async () => {
    await fire(menu()!, key({ key: "c", code: "KeyC" }))
    const held = key({ key: "c", code: "KeyC", repeat: true })
    const next = key({ key: "c", code: "KeyC" })
    await fire(by("message"), held)
    await fire(by("message"), next)
    expect([held, next].map((event) => event.defaultPrevented)).toEqual([true, false])
  })

  it.each([
    ["Enter", "Enter"],
    [" ", "Space"],
    ["ArrowDown", "ArrowDown"],
  ])("does nothing more for a held %j that opened it", async (name, code) => {
    const entry = document.querySelector<HTMLElement>('[data-hotkey="r"]')!
    await React.act(async () => entry.focus())
    for (let i = 0; i < 2; i++) await fire(entry, key({ key: name, code, repeat: true }))
    expect(document.activeElement).toBe(entry)
    await fire(entry, new KeyboardEvent("keyup", { key: name, code, bubbles: true }))
    await fire(entry, key({ key: name, code }))
    await fire(entry, new KeyboardEvent("keyup", { key: name, code, bubbles: true }))
    const next = document.querySelector('[role="menuitem"][aria-haspopup="menu"]')
    expect(document.activeElement).toBe(name === "ArrowDown" ? next : by("other"))
  })

  it.each([
    ["Enter", "Enter"],
    [" ", "Space"],
    ["ArrowRight", "ArrowRight"],
  ])("does nothing more for a held %j that opened its submenu", async (name, code) => {
    const trigger = document.querySelector<HTMLElement>('[role="menuitem"][aria-haspopup="menu"]')!
    await React.act(async () => trigger.focus())
    await fire(trigger, key({ key: name, code }))
    if (name === " ") await fire(trigger, new KeyboardEvent("keyup", { key: name, code, bubbles: true }))
    const entry = document.querySelector<HTMLElement>('[data-hotkey="h"]')!
    entry.addEventListener("click", () => (by("second").dataset.moved = ""))
    await React.act(async () => entry.focus())
    for (let i = 0; i < 2; i++) await fire(entry, key({ key: name, code, repeat: true }))
    expect(by("second").dataset.moved).toBeUndefined()
    expect(document.activeElement).toBe(entry)
    await fire(entry, key({ key: "Enter", code: "Enter" }))
    expect(by("second").dataset.moved).toBe("")
  })

  it("holds a right-click on the open menu", async () => {
    const event = mouse("contextmenu", 2)
    await fire(menu()!, event)
    expect(event.defaultPrevented).toBe(true)
  })
})

describe.each(Object.entries(KINDS))("a %s that has no focus yet", (_name, kit) => {
  const copy = vi.fn()
  const remove = vi.fn()
  let resized: () => void
  /** The frames that are late; the first of them draws the menu. */
  let frames: FrameRequestCallback[]
  const draw = (at: number) => React.act(async () => frames.splice(0).forEach((run) => run(at)))
  beforeEach(async () => {
    copy.mockClear()
    remove.mockClear()
    // The focus comes with a frame, and that frame is late.
    frames = []
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run))
    const watched = new Map<Element, () => void>()
    resized = () => watched.get(menu()!)!()
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private run: () => void) {}
        observe(el: Element) {
          if (el.getAttribute("role") === "menu") watched.set(el, this.run)
        }
        unobserve() {}
        disconnect() {}
      }
    )
    const root = createRoot(document.body.appendChild(document.createElement("div")))
    cleanup = async () => {
      vi.unstubAllGlobals()
      await React.act(async () => root.unmount())
    }
    await React.act(async () =>
      root.render(
        <>
          <textarea id="message" />
          <kit.Root>
            <kit.Trigger render={<div id="thing" />}>Tides</kit.Trigger>
            <kit.Content>
              <kit.Item hotkey="c" onClick={copy}>
                Copy
              </kit.Item>
              <kit.Item hotkey="backspace" variant="destructive" onClick={remove}>
                Delete
              </kit.Item>
            </kit.Content>
          </kit.Root>
        </>
      )
    )
    by("message").focus()
    await fire(by("thing"), mouse(kit.open.type, kit.open.button))
    expect(menu()).not.toBeNull()
    expect(document.activeElement).toBe(by("message"))
  })

  it("takes the key of its entry", async () => {
    const press = key({ key: "c", code: "KeyC" })
    await fire(by("message"), press)
    expect(press.defaultPrevented).toBe(true)
    expect(copy).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(by("message"))
  })

  it("deletes nothing by a key from before it was drawn", async () => {
    /** Pressed at `at`, on the clock of the frames. */
    const backspace = (at: number) =>
      Object.defineProperty(key({ key: "Backspace", code: "Backspace" }), "timeStamp", { value: at })
    const early = backspace(10)
    await fire(by("message"), early)
    expect(early.defaultPrevented).toBe(true)
    // On a busy machine the key arrives after the frame, and was pressed before it all the same.
    await draw(30)
    await React.act(async () => menu()!.focus())
    await fire(menu()!, backspace(20))
    expect(remove).not.toHaveBeenCalled()
    expect(menu()!.hasAttribute("data-open")).toBe(true)
    await fire(menu()!, backspace(40))
    expect(remove).toHaveBeenCalledOnce()
  })

  it("runs nothing for the rest of a held key", async () => {
    const press = key({ key: "c", code: "KeyC", repeat: true })
    await fire(by("message"), press)
    expect(press.defaultPrevented).toBe(true)
    expect(copy).not.toHaveBeenCalled()
  })

  it("keeps the entry with the focus in sight when it gets lower", async () => {
    const entry = document.querySelector<HTMLElement>('[data-hotkey="c"]')!
    entry.scrollIntoView = vi.fn()
    resized()
    expect(entry.scrollIntoView).not.toHaveBeenCalled()
    await React.act(async () => entry.focus())
    vi.mocked(entry.scrollIntoView).mockClear()
    resized()
    expect(entry.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest" })
  })

  it.each([
    ["a shortcut", { key: "c", code: "KeyC", metaKey: true }],
    ["a word being composed", { key: "c", code: "KeyC", isComposing: true }],
    ["the first letter of one", { key: "c", code: "KeyC", keyCode: 229 }],
  ])("leaves %s to the field", async (_what, init) => {
    const press = key(init)
    await fire(by("message"), press)
    expect(press.defaultPrevented).toBe(false)
    expect(copy).not.toHaveBeenCalled()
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

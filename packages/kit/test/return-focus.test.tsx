// @vitest-environment jsdom
import * as React from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogTrigger } from "../src/components/alert-dialog"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "../src/components/dialog"
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "../src/components/drawer"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../src/components/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "../src/components/popover"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "../src/components/sheet"
import { mouseInHand, useFieldReturnFocus } from "../src/lib/return-focus"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const KINDS = {
  dialog: [Dialog, DialogContent, DialogTitle],
  sheet: [Sheet, SheetContent, SheetTitle],
  drawer: [Drawer, DrawerContent, DrawerTitle],
  "alert dialog": [AlertDialog, AlertDialogContent, AlertDialogTitle],
} as unknown as Record<string, [React.ElementType, React.ElementType, React.ElementType]>

const TRIGGERS: Record<string, React.ElementType> = {
  dialog: DialogTrigger,
  sheet: SheetTrigger,
  drawer: DrawerTrigger,
  "alert dialog": AlertDialogTrigger,
}

let root: Root
let setOpen: (open: boolean) => void
beforeEach(() => {
  // jsdom has none, and Base UI then takes a window off the page in the commit that closes it; a
  // browser leaves it there for a frame at least.
  Element.prototype.getAnimations = () => []
  document.body.innerHTML = `<div id="app"></div>`
  root = createRoot(document.getElementById("app")!)
})
afterEach(async () => {
  await React.act(async () => root.unmount())
})
const by = (id: string) => document.getElementById(id)!
const focus = (id: string) => React.act(async () => by(id).focus())
/** Menus and windows that take a moment to leave, as they do in a browser. */
const fade = (ms: number) => {
  const finished = () => new Promise((done) => setTimeout(done, ms))
  Element.prototype.getAnimations = () => [{ finished: finished() } as unknown as Animation]
}
const settle = () => React.act(async () => void (await new Promise((done) => setTimeout(done, 30))))

describe("a window whose first field shows a moment late, as a slider does until it has measured itself", () => {
  let shows = true
  function Page() {
    const [open, set] = React.useState(false)
    setOpen = set
    return (
      <>
        <button id="card">Card</button>
        <Dialog open={open} onOpenChange={set}>
          <DialogContent>
            <DialogTitle>Crop</DialogTitle>
            <input
              id="late"
              ref={(el) => {
                // A browser gives a hidden field no focus; jsdom does.
                if (el) el.focus = (options) => void (shows && HTMLElement.prototype.focus.call(el, options))
              }}
            />
            <button id="other">Other</button>
          </DialogContent>
        </Dialog>
      </>
    )
  }
  const popup = () => document.querySelector<HTMLElement>('[role="dialog"]')!
  const rects = Element.prototype.getClientRects
  beforeEach(async () => {
    Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList
    shows = false
    await React.act(async () => root.render(<Page />))
    await focus("card")
    await React.act(async () => setOpen(true))
  })
  afterEach(() => void (Element.prototype.getClientRects = rects))

  it("has the focus itself at once, and gives it to the field when that shows", async () => {
    expect(document.activeElement).toBe(popup())
    // Longer than the one frame that Base UI waits before it asks again.
    await settle()
    expect(document.activeElement).toBe(popup())
    shows = true
    await settle()
    expect(document.activeElement).toBe(by("late"))
    await React.act(async () => setOpen(false))
    await settle()
    expect(document.activeElement).toBe(by("card"))
  })

  it("takes the focus from nothing that has it by then", async () => {
    await focus("other")
    shows = true
    await settle()
    expect(document.activeElement).toBe(by("other"))
  })
})

describe.each(Object.entries(KINDS))("the focus after a %s", (name, [Root, Content, Title]) => {
  // Opened by the page itself, without a trigger: a card, a menu's entry, a key.
  function Page({ field }: { field: boolean }) {
    const [open, set] = React.useState(false)
    setOpen = set
    return (
      <>
        <button id="card">Card</button>
        <input id="message" />
        <Root open={open} onOpenChange={set}>
          <Content>
            <Title>Edit</Title>
            <button id="other">Other</button>
            {field && <input id="field" autoFocus />}
          </Content>
        </Root>
      </>
    )
  }
  const open = async (field: boolean, card = true) => {
    await React.act(async () => root.render(<Page field={field} />))
    if (card) await focus("card")
    await React.act(async () => setOpen(true))
    await settle()
  }
  const close = async () => {
    await React.act(async () => setOpen(false))
    await settle()
  }

  it.each([true, false])("goes back to what had it (a field that takes it: %s)", async (field) => {
    await open(field)
    expect(document.activeElement).not.toBe(by("card"))
    if (field) expect(document.activeElement).toBe(by("field"))
    await close()
    expect(by("other")).toBeNull()
    expect(document.activeElement).toBe(by("card"))
  })

  it.each([
    ["", 0],
    [", also while the menu still fades", 1000],
  ])("goes back to a menu's button when the menu's entry opened it%s", async (_when, ms) => {
    function Page() {
      const [open, set] = React.useState(false)
      setOpen = set
      return (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger id="more">More</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem id="rename" onClick={() => set(true)}>
                Rename
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Root open={open} onOpenChange={set}>
            <Content>
              <Title>Rename</Title>
              <input id="field" autoFocus />
            </Content>
          </Root>
        </>
      )
    }
    if (ms > 0) fade(ms)
    await React.act(async () => root.render(<Page />))
    await focus("more")
    await React.act(async () => by("more").click())
    await settle()
    await focus("rename")
    await React.act(async () => by("rename").click())
    await settle()
    expect(document.activeElement).toBe(by("field"))
    await close()
    expect(by("rename") === null).toBe(ms === 0)
    expect(document.activeElement).toBe(by("more"))
  })

  it("goes back past another window that opened it and has closed", async () => {
    let next!: () => void
    function Page() {
      const [at, set] = React.useState<"first" | "second" | null>(null)
      setOpen = (open) => set(open ? "first" : null)
      next = () => set("second")
      return (
        <>
          <button id="card">Card</button>
          <Root open={at === "first"} onOpenChange={() => set(null)}>
            <Content>
              <Title>First</Title>
              <input id="first" autoFocus />
            </Content>
          </Root>
          <Root open={at === "second"} onOpenChange={() => set(null)}>
            <Content>
              <Title>Second</Title>
              <input id="second" autoFocus />
            </Content>
          </Root>
        </>
      )
    }
    await React.act(async () => root.render(<Page />))
    await focus("card")
    await React.act(async () => setOpen(true))
    await settle()
    expect(document.activeElement).toBe(by("first"))
    await React.act(async () => next())
    await settle()
    expect(document.activeElement).toBe(by("second"))
    await close()
    expect(document.activeElement).toBe(by("card"))
  })

  it("goes back to a menu's button when the menu empties as its entry opens the window", async () => {
    function Page() {
      const [menu, setMenu] = React.useState(false)
      const [open, set] = React.useState(false)
      setOpen = set
      return (
        <>
          <button id="older">Older</button>
          <DropdownMenu open={menu} onOpenChange={setMenu}>
            <DropdownMenuTrigger id="more">More</DropdownMenuTrigger>
            <DropdownMenuContent>
              {menu && (
                <DropdownMenuItem id="rename" onClick={() => set(true)}>
                  Rename
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <Root open={open} onOpenChange={set}>
            <Content>
              <Title>Rename</Title>
              <input id="field" autoFocus />
              <button id="save" onClick={() => set(false)}>
                Save
              </button>
            </Content>
          </Root>
        </>
      )
    }
    // The menu is still there as the window opens, without the entry.
    fade(15)
    await React.act(async () => root.render(<Page />))
    await focus("older")
    await focus("more")
    await React.act(async () => by("more").click())
    await settle()
    await focus("rename")
    await React.act(async () => by("rename").click())
    await settle()
    expect(document.activeElement).toBe(by("field"))
    // By the mouse: the button takes the focus on the press.
    await focus("save")
    await React.act(async () => by("save").click())
    for (let i = 0; by("save") && i < 40; i++) await settle()
    expect(by("save")).toBeNull()
    expect(document.activeElement).toBe(by("more"))
  })

  it("goes back to a menu's button when an entry of its second menu opened the window", async () => {
    function Page() {
      const [open, set] = React.useState(false)
      setOpen = set
      return (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger id="more">More</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger id="move">Move to</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuItem id="new" onClick={() => set(true)}>
                    New group
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>
          <Root open={open} onOpenChange={set}>
            <Content>
              <Title>New group</Title>
              <input id="field" autoFocus />
            </Content>
          </Root>
        </>
      )
    }
    await React.act(async () => root.render(<Page />))
    await focus("more")
    await React.act(async () => by("more").click())
    await settle()
    await focus("move")
    await React.act(async () => by("move").click())
    await settle()
    await focus("new")
    await React.act(async () => by("new").click())
    await settle()
    expect(document.activeElement).toBe(by("field"))
    await close()
    expect(document.activeElement).toBe(by("more"))
  })

  it.each([true, false])("goes back to a popover's button when its entry opened the window (fades: %s)", async (fades) => {
    function Calendar() {
      const [more, setMore] = React.useState(false)
      const [open, set] = React.useState(false)
      setOpen = set
      return (
        <>
          <button id="older">Older</button>
          <Popover open={more} onOpenChange={setMore}>
            <PopoverTrigger id="more">2 more</PopoverTrigger>
            <PopoverContent>
              <button
                id="event"
                onClick={() => {
                  setMore(false)
                  set(true)
                }}
              >
                Review
              </button>
            </PopoverContent>
          </Popover>
          <Root open={open} onOpenChange={set}>
            <Content>
              <Title>Edit</Title>
              <input id="field" autoFocus />
            </Content>
          </Root>
        </>
      )
    }
    await React.act(async () => root.render(<Calendar />))
    if (fades) fade(20)
    await focus("older")
    await focus("more")
    await React.act(async () => by("more").click())
    await settle()
    await focus("event")
    await React.act(async () => by("event").click())
    await settle()
    expect(document.activeElement).toBe(by("field"))
    await close()
    await settle()
    expect(document.activeElement).toBe(by("more"))
  })

  it("rests on the list when the row that opened it is gone, not on an older button", async () => {
    let remove!: () => void
    function Page() {
      const [open, set] = React.useState(false)
      const [row, setRow] = React.useState(true)
      setOpen = set
      remove = () => setRow(false)
      return (
        <>
          <button id="older">Older</button>
          <ul id="list">
            {row && (
              <li>
                <button id="card">Delete</button>
              </li>
            )}
            <li>
              <button id="next">Next</button>
            </li>
          </ul>
          <Root open={open} onOpenChange={set}>
            <Content>
              <Title>Delete?</Title>
              <button>Delete</button>
            </Content>
          </Root>
        </>
      )
    }
    await React.act(async () => root.render(<Page />))
    await focus("older")
    await focus("card")
    await React.act(async () => setOpen(true))
    await settle()
    await React.act(async () => {
      remove()
      setOpen(false)
    })
    await settle()
    expect(document.activeElement).toBe(by("list"))
    // Only as long as it has the focus.
    await focus("next")
    expect(by("list").hasAttribute("tabindex")).toBe(false)
    expect(by("list").getAttribute("style") ?? "").toBe("")
  })

  it("keeps the focus in an open window whose trigger is drawn anew", async () => {
    const Trigger = TRIGGERS[name]!
    let redraw: () => void
    function Page() {
      const [key, setKey] = React.useState(0)
      redraw = () => setKey(1)
      return (
        <Root>
          <Trigger key={key} id="card">
            Edit
          </Trigger>
          <Content>
            <Title>Edit</Title>
            <input id="field" autoFocus />
          </Content>
        </Root>
      )
    }
    await React.act(async () => root.render(<Page />))
    await focus("card")
    await React.act(async () => by("card").click())
    await settle()
    await React.act(async () => redraw())
    await settle()
    expect(document.activeElement).toBe(by("field"))
  })

  it("has the focus back while the window still fades, and a held key runs nothing there", async () => {
    await open(true)
    fade(1000)
    await close()
    expect(by("field")).not.toBeNull()
    expect(document.activeElement).toBe(by("card"))
    const press = (repeat: boolean) => {
      const key = new KeyboardEvent("keydown", { key: "Enter", repeat, bubbles: true, cancelable: true })
      by("card").dispatchEvent(key)
      return key.defaultPrevented
    }
    expect([press(true), press(true)]).toEqual([true, true])
    expect(press(false), "pressed again").toBe(false)
    expect(press(true), "and held").toBe(false)
  })

  it.each([true, false])("stays with what has taken it since (a card had it: %s)", async (card) => {
    await open(true, card)
    await React.act(async () => {
      setOpen(false)
      by("message").focus()
    })
    await settle()
    expect(document.activeElement).toBe(by("message"))
  })
})

describe("the focus after a field in the page", () => {
  function Field({ onClose }: { onClose: () => void }) {
    useFieldReturnFocus()
    return (
      <input id="field" autoFocus onKeyDown={(event) => event.key === "Enter" && onClose()} />
    )
  }
  let name = "Edit Tides"
  let leave: () => void
  function Page({ beside }: { beside: boolean }) {
    const [editing, setEditing] = React.useState(false)
    const [here, setHere] = React.useState(true)
    setOpen = setEditing
    leave = () => setHere(false)
    const button = (
      <button id="edit" disabled={editing} onClick={() => setEditing(true)}>
        {name}
      </button>
    )
    return (
      <main>
        <button id="older">Older</button>
        <input id="message" />
        {here && (
          <ul id="list">
            <li key="other">
              <button>Edit Boats</button>
            </li>
            <li key={editing ? "field" : "row"}>
              {(beside || !editing) && button}
              {editing && <Field onClose={() => setEditing(false)} />}
            </li>
          </ul>
        )}
      </main>
    )
  }
  const open = async (beside: boolean) => {
    name = "Edit Tides"
    await React.act(async () => root.render(<Page beside={beside} />))
    await focus("older")
    await focus("edit")
    await React.act(async () => by("edit").click())
    expect(document.activeElement).toBe(by("field"))
  }
  const close = () => React.act(async () => setOpen(false))

  it.each([true, false])("is on the button that opened it (beside the field: %s)", async (beside) => {
    await open(beside)
    await close()
    expect(document.activeElement).toBe(by("edit"))
  })

  it("is on nothing once the mouse has closed what a key opened", async () => {
    await open(false)
    await React.act(async () => void by("older").dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })))
    await close()
    expect(document.activeElement).toBe(document.body)
  })

  it("is on the button that a key pressed, though the mouse was used before", async () => {
    name = "Edit Tides"
    await React.act(async () => root.render(<Page beside={false} />))
    const press = new MouseEvent("pointerdown", { bubbles: true })
    await React.act(async () => void by("older").dispatchEvent(press))
    await focus("edit")
    await React.act(async () => {
      by("edit").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
      by("edit").click()
    })
    await close()
    expect(document.activeElement).toBe(by("edit"))
  })

  // Base UI does this to what has the focus in an open window and leaves the page.
  it.each([
    ["key", false],
    ["key", true],
    ["mouse", false],
  ])("in a window that takes the focus itself, twice (%s, button stays: %s)", async (how, stays) => {
    const take = () => by("window").focus()
    function InWindow() {
      React.useLayoutEffect(
        () => () =>
          queueMicrotask(() => {
            take()
            requestAnimationFrame(take)
          }),
        []
      )
      useFieldReturnFocus()
      return <input id="field" autoFocus />
    }
    // A browser takes the focus from a button that is disabled; jsdom does not.
    function Disabled() {
      React.useInsertionEffect(() => by("find").blur(), [])
      return null
    }
    function Page() {
      const [editing, setEditing] = React.useState(false)
      setOpen = setEditing
      if (stays)
        return (
          <div role="dialog" id="window" tabIndex={-1}>
            <button id="find" disabled={editing} onClick={() => setEditing(true)} />
            {editing && <Disabled />}
            {editing && <InWindow />}
          </div>
        )
      return (
        <div role="dialog" id="window" tabIndex={-1}>
          <button>Close</button>
          {editing ? (
            <InWindow />
          ) : (
            <button id="find" aria-label="Find" onClick={() => setEditing(true)} />
          )}
        </div>
      )
    }
    await React.act(async () => root.render(<Page />))
    if (how === "mouse")
      await React.act(async () => {
        by("find").dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }))
      })
    await focus("find")
    await React.act(async () => {
      by("find").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: how === "mouse" ? 1 : 0 }))
    })
    expect(document.activeElement).toBe(by("field"))
    await close()
    await settle()
    // Space would press it again after the mouse.
    if (how === "mouse") expect(document.activeElement).not.toBe(by("find"))
    else expect(document.activeElement).toBe(by("find"))
  })

  it("rests on the list when the button has another name now", async () => {
    await open(false)
    name = "Edit Harbours"
    await close()
    expect(document.activeElement).toBe(by("list"))
  })

  it("stays with what has taken it since", async () => {
    await open(false)
    await React.act(async () => {
      setOpen(false)
      by("message").focus()
    })
    expect(document.activeElement).toBe(by("message"))
  })

  it("is on the page when the page around the field has changed", async () => {
    await open(false)
    await React.act(async () => leave())
    expect(document.activeElement).toBe(document.body)
  })

  it("does not press the button with the key that closed the field", async () => {
    await open(false)
    const send = (type: string, repeat = false) => {
      const key = new KeyboardEvent(type, { key: "Enter", repeat, bubbles: true, cancelable: true })
      document.activeElement!.dispatchEvent(key)
      return key.defaultPrevented
    }
    await React.act(async () => void send("keydown"))
    expect(document.activeElement).toBe(by("edit"))
    expect([send("keypress"), send("keydown", true), send("keypress", true)]).toEqual([true, true, true])
    send("keyup")
    expect([send("keydown"), send("keypress")], "pressed again").toEqual([false, false])
  })
})

describe("the focus after a popover", () => {
  it.each([true, false])("is on its button only when a key opened it (key: %s)", async (byKey) => {
    await React.act(async () =>
      root.render(
        <Popover>
          <PopoverTrigger id="more">More</PopoverTrigger>
          <PopoverContent>
            <button id="inside">Inside</button>
          </PopoverContent>
        </Popover>
      )
    )
    const event = byKey
      ? new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      : new MouseEvent("pointerdown", { bubbles: true })
    await focus("more")
    await React.act(async () => {
      by("more").dispatchEvent(event)
      by("more").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail: byKey ? 0 : 1 }))
      by("more").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: byKey ? 0 : 1 }))
    })
    await focus("inside")
    await React.act(async () => {
      by("inside").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    await vi.waitFor(() => expect(document.getElementById("inside")).toBeNull(), 4000)
    await settle()
    expect(document.activeElement).toBe(byKey ? by("more") : document.body)
  })
})

describe("the focus after a menu's button was pressed", () => {
  const press = (type: string, Kind: typeof MouseEvent = MouseEvent, init: object = {}) =>
    new Kind(type, { bubbles: true, cancelable: true, button: 0, detail: 1, ...init })
  /** As a browser does it: the press moves the focus unless something prevents that. */
  const mouse = (el: HTMLElement) =>
    React.act(async () => {
      el.dispatchEvent(press("pointerdown", PointerEvent as never, { pointerType: "mouse" }))
      if (el.dispatchEvent(press("mousedown"))) el.focus()
      el.dispatchEvent(press("mouseup"))
      el.dispatchEvent(press("click"))
    })
  const type = (key: string) =>
    React.act(async () => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
      document.activeElement!.dispatchEvent(event)
    })
  const keyboard = async (el: HTMLElement) => {
    await React.act(async () => el.focus())
    await type("Enter")
    await React.act(async () => el.click())
  }
  const entry = () => document.querySelector<HTMLElement>('[role="menuitem"]')!
  /** The menu is open and has the keyboard. */
  const inMenu = async () => {
    await vi.waitFor(async () => {
      await settle()
      expect(document.activeElement!.closest('[role="menu"]')).not.toBeNull()
    }, 4000)
  }
  const noMenu = async () => {
    await vi.waitFor(async () => {
      await settle()
      expect(document.querySelector('[role="menu"]')).toBeNull()
    }, 4000)
  }
  /** The menu's own word on where the focus goes. */
  let own: React.ComponentProps<typeof DropdownMenuContent>["finalFocus"]
  /** The window is on the page only while it is open, and leaves without a motion. */
  let brief = false
  /** Whether the window's field asks for the focus itself. */
  let byItself = true
  function Page() {
    const [open, set] = React.useState(false)
    setOpen = set
    return (
      <>
        <textarea id="message" />
        <button id="older">Older</button>
        <button id="window" aria-haspopup="dialog" onClick={() => set(true)}>
          Rename
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger id="more">More</DropdownMenuTrigger>
          <DropdownMenuContent finalFocus={own}>
            <DropdownMenuItem onClick={() => set(true)}>Rename</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {(open || !brief) && (
          <Dialog open={open} onOpenChange={set}>
            <DialogContent>
              <DialogTitle>Rename</DialogTitle>
              <input id="field" autoFocus={byItself} />
            </DialogContent>
          </Dialog>
        )}
      </>
    )
  }
  beforeEach(async () => {
    own = undefined
    brief = false
    byItself = true
    await React.act(async () => root.render(<Page />))
    // Whoever used the keyboard before.
    await focus("older")
    await type("Tab")
  })
  const place = { message: () => by("message"), page: () => document.body, button: () => by("more") }

  describe.each([
    ["the mouse, out of a field", "message", mouse, place.message],
    ["the mouse", "older", mouse, place.page],
    ["a key", "older", keyboard, place.button],
  ] as const)("by %s", (_how, from, open, expected) => {
    beforeEach(async () => {
      await focus(from)
      await open(by("more"))
      await inMenu()
    })

    it("once its menu has closed", async () => {
      await type("Escape")
      await settle()
      expect(document.activeElement).toBe(expected())
    })

    it("once a second press of the mouse on its button has closed the menu", async () => {
      await mouse(by("more"))
      await noMenu()
      expect(document.activeElement).toBe(expected())
    })

    it.each([false, true])("once a window from its menu has closed, at once: %s", async (gone) => {
      brief = gone
      await React.act(async () => entry().click())
      await settle()
      expect(document.activeElement).toBe(by("field"))
      await React.act(async () => setOpen(false))
      expect(document.activeElement, "at once").toBe(expected())
      await settle()
      expect(document.activeElement).toBe(expected())
    })
  })

  it.each([
    ["the mouse, out of a field", "message", mouse, "message"],
    ["the mouse", "older", mouse, null],
    ["a key", "older", keyboard, "window"],
  ] as const)("holds for a button that opens a window itself, by %s", async (_how, from, open, expected) => {
    await focus(from)
    await open(by("window"))
    await settle()
    expect(document.activeElement).toBe(by("field"))
    await type("Escape")
    await settle()
    expect(document.activeElement).toBe(expected ? by(expected) : document.body)
  })

  it.each(["Escape", "a second press"])("goes back to the field after a popover closed by %s", async (how) => {
    await React.act(async () =>
      root.render(
        <>
          <textarea id="message" />
          <button id="older">Older</button>
          <Popover>
            <PopoverTrigger id="pick">Model</PopoverTrigger>
            <PopoverContent>
              <button id="inside">Inside</button>
            </PopoverContent>
          </Popover>
        </>
      )
    )
    for (const [from, expected] of [
      ["message", by("message")],
      ["older", document.body],
    ] as const) {
      await focus(from)
      await mouse(by("pick"))
      await vi.waitFor(async () => {
        await settle()
        expect(document.activeElement!.closest('[role="dialog"]')).not.toBeNull()
      }, 4000)
      if (how === "Escape") await type("Escape")
      else await mouse(by("pick"))
      await vi.waitFor(() => expect(document.getElementById("inside")).toBeNull(), 4000)
      await settle()
      expect(document.activeElement, from).toBe(expected)
    }
  })

  // As the list's options have it: a place for one of its entries, none for the others.
  it.each([
    ["message", place.message],
    ["older", place.page],
  ] as const)("holds for a menu that names no place of its own, from %s", async (from, expected) => {
    own = () => true
    await React.act(async () => root.render(<Page />))
    await focus(from)
    await mouse(by("more"))
    await settle()
    await type("Escape")
    await settle()
    expect(document.activeElement).toBe(expected())
  })

  it("leaves the focus where a menu's own word puts it", async () => {
    own = () => by("older")
    await React.act(async () => root.render(<Page />))
    await focus("message")
    await mouse(by("more"))
    await settle()
    await type("Escape")
    await settle()
    expect(document.activeElement).toBe(by("older"))
  })

  it("does not take a letter on what only holds the focus for the use of the keyboard", async () => {
    const list = document.createElement("ul")
    list.tabIndex = -1
    document.body.append(list)
    await mouse(by("older"))
    await React.act(async () => list.focus())
    await type("g")
    expect(mouseInHand()).toBe(true)
    list.remove()
    await focus("older")
    await type("Tab")
    expect(mouseInHand()).toBe(false)
  })

  it("starts in the window's field in the step that opens it from a menu", async () => {
    // jsdom measures nothing, and a window starts on what can be seen.
    const rects = Element.prototype.getClientRects
    Element.prototype.getClientRects = () => [{}] as never
    byItself = false
    await React.act(async () => root.render(<Page />))
    await focus("message")
    await mouse(by("more"))
    await inMenu()
    const told: string[] = []
    const note = (event: FocusEvent) => void told.push((event.target as Element).id)
    document.addEventListener("focusin", note)
    await React.act(async () => entry().click())
    document.removeEventListener("focusin", note)
    Element.prototype.getClientRects = rects
    // In the menu, which lights the entry, and then in the field: not in the message box between.
    expect(told.at(-1)).toBe("field")
    expect(told).not.toContain("message")
  })

  it("counts a press that no pointer began, a screen reader's, as one by the keyboard", async () => {
    await mouse(by("older"))
    await focus("more")
    await React.act(async () => by("more").click())
    await inMenu()
    await type("Escape")
    await settle()
    expect(document.activeElement).toBe(by("more"))
  })

  it("counts the key that opens the menu, not the mouse before it", async () => {
    await mouse(by("more"))
    await inMenu()
    await type("Escape")
    await noMenu()
    await keyboard(by("more"))
    await inMenu()
    await type("Escape")
    await noMenu()
    expect(document.activeElement).toBe(by("more"))
  })

  it("takes a press in a window for one of the mouse, and a letter for no use of the keyboard", async () => {
    await React.act(async () => setOpen(true))
    await settle()
    expect(mouseInHand()).toBe(false)
    await mouse(by("field"))
    expect(mouseInHand(), "in a window").toBe(true)
    await React.act(async () => setOpen(false))
    await settle()
    await focus("older")
    await type("g")
    expect(mouseInHand(), "a letter on a button").toBe(true)
    await type("Tab")
    expect(mouseInHand(), "Tab").toBe(false)
  })
})

// @vitest-environment jsdom
// Every popup that holds the focus gives it back as it starts to close, not once it has faded out: what a
// person types right after Escape is in the field they were writing in, or on the control they came from.
import * as React from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger, ComboboxValue } from "../src/components/combobox"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "../src/components/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../src/components/dropdown-menu"
import { ImageLightbox, ImageLightboxContent, ImageLightboxTrigger } from "../src/components/image"
import { InfoPopover } from "../src/components/info-popover"
import { Popover, PopoverContent, PopoverTrigger } from "../src/components/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../src/components/select"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "../src/components/sheet"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const cities = ["Bergen", "Oslo"]
const KINDS: Record<string, React.ReactNode> = {
  popover: (
    <Popover>
      <PopoverTrigger id="opens">Model</PopoverTrigger>
      <PopoverContent>
        <input id="inside" />
      </PopoverContent>
    </Popover>
  ),
  select: (
    <Select items={cities.map((value) => ({ value, label: value }))}>
      <SelectTrigger id="opens">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {cities.map((city) => (
          <SelectItem key={city} value={city}>
            {city}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  ),
  combobox: (
    <Combobox items={cities} defaultValue={null}>
      <ComboboxTrigger id="opens">
        <ComboboxValue placeholder="City" />
      </ComboboxTrigger>
      <ComboboxContent>
        <ComboboxInput showTrigger={false} />
        <ComboboxList>
          {(city: string) => (
            <ComboboxItem key={city} value={city}>
              {city}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  ),
  menu: (
    <DropdownMenu>
      <DropdownMenuTrigger id="opens">More</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Rename</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
  dialog: (
    <Dialog>
      <DialogTrigger id="opens">Rename</DialogTrigger>
      <DialogContent>
        <DialogTitle>Rename</DialogTitle>
        <input />
      </DialogContent>
    </Dialog>
  ),
  sheet: (
    <Sheet>
      <SheetTrigger id="opens">Filters</SheetTrigger>
      <SheetContent>
        <SheetTitle>Filters</SheetTitle>
        <input />
      </SheetContent>
    </Sheet>
  ),
  "info popover": (
    <InfoPopover id="opens" subject="Vault">
      Keys. <a id="link" href="#more">More</a>
    </InfoPopover>
  ),
  "picture's window": (
    <ImageLightbox>
      <ImageLightboxTrigger id="opens">Picture</ImageLightboxTrigger>
      <ImageLightboxContent src="a.png" alt="A" />
    </ImageLightbox>
  ),
}

let root: Root
/** Escapes that reached the page. */
let escapes = 0
const hear = (event: KeyboardEvent) => void (event.key === "Escape" && !event.defaultPrevented && escapes++)
const by = (id: string) => document.getElementById(id)!
const settle = () => React.act(async () => void (await new Promise((done) => setTimeout(done, 40))))
// A select's list stays on the page once it has been open, hidden.
const POPUP = "[data-base-ui-portal] :is([data-open], [data-closed]):not([hidden], [hidden] *)"
const popup = () => document.querySelector(POPUP)
const isInside = () => !!document.activeElement?.closest("[data-base-ui-portal]")

const press = (type: string, Kind: typeof MouseEvent = MouseEvent, init: object = {}) =>
  new Kind(type, { bubbles: true, cancelable: true, button: 0, detail: 1, ...init })
/** As a browser does it: the press moves the focus unless something prevents that. */
const mouse = (el: HTMLElement) =>
  React.act(async () => {
    el.dispatchEvent(press("pointerdown", PointerEvent as never, { pointerType: "mouse" }))
    if (el.dispatchEvent(press("mousedown")) && el.tabIndex >= 0) el.focus()
    el.dispatchEvent(press("pointerup", PointerEvent as never, { pointerType: "mouse" }))
    el.dispatchEvent(press("mouseup"))
    el.dispatchEvent(press("click"))
  })
const key = (name: string) =>
  React.act(async () => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }))
    document.activeElement!.dispatchEvent(new KeyboardEvent("keyup", { key: name, bubbles: true, cancelable: true }))
  })
const keyboard = async (el: HTMLElement) => {
  await React.act(async () => el.focus())
  await key("Enter")
  await React.act(async () => el.dispatchEvent(press("click", MouseEvent, { detail: 0 })))
}

beforeEach(() => {
  // A popup takes a moment to leave, as in a browser.
  Element.prototype.getAnimations = () =>
    [{ finished: new Promise((done) => setTimeout(done, 200)) } as unknown as Animation]
  Element.prototype.scrollIntoView ??= () => {}
  document.body.innerHTML = `<div id="app"></div>`
  root = createRoot(by("app"))
  escapes = 0
  document.addEventListener("keydown", hear)
})
afterEach(async () => {
  document.removeEventListener("keydown", hear)
  await React.act(async () => root.unmount())
})

async function open(kind: string, how: (el: HTMLElement) => Promise<void>, from: string) {
  await React.act(async () =>
    root.render(
      <>
        <textarea id="message" />
        <button id="older">Older</button>
        <p id="beside">Words</p>
        {KINDS[kind]}
      </>
    )
  )
  await React.act(async () => by(from).focus())
  await how(by("opens"))
  await vi.waitFor(async () => {
    await settle()
    // The panel of a "?" takes no focus by itself; Tab goes into it.
    if (document.getElementById("link")) await React.act(async () => by("link").focus())
    expect(isInside()).toBe(true)
  }, 4000)
}

describe.each(Object.keys(KINDS))("as a %s closes", (kind) => {
  const isControl = ["select", "combobox", "info popover"].includes(kind)

  it("its control has the focus back at once, when a key opened it", async () => {
    await open(kind, keyboard, "older")
    await key("Escape")
    expect(popup(), "it still fades").not.toBeNull()
    expect(document.activeElement).toBe(by("opens"))
    await vi.waitFor(async () => {
      await settle()
      expect(popup()).toBeNull()
    }, 4000)
    expect(document.activeElement).toBe(by("opens"))
  })

  it("the field that was written in has it back at once, when the mouse opened it", async () => {
    await open(kind, mouse, "message")
    await key("Escape")
    expect(popup(), "it still fades").not.toBeNull()
    expect(document.activeElement).toBe(isControl ? by("opens") : by("message"))
  })

  it("a second Escape reaches nothing behind it until it has gone", async () => {
    await open(kind, keyboard, "older")
    await key("Escape")
    const before = escapes
    await key("Escape")
    expect(escapes).toBe(before)
    await vi.waitFor(async () => {
      await settle()
      expect(popup()).toBeNull()
    }, 4000)
    await key("Escape")
    expect(escapes).toBe(before + 1)
  })

  it("what a press beside it gave the focus to keeps it", async () => {
    await open(kind, keyboard, "older")
    await React.act(async () => {
      const at = by("message")
      at.dispatchEvent(press("pointerdown", PointerEvent as never, { pointerType: "mouse" }))
      at.dispatchEvent(press("mousedown"))
      at.focus()
      at.dispatchEvent(press("mouseup"))
      at.dispatchEvent(press("click"))
    })
    await settle()
    // A window that keeps the page from being pressed has the focus itself, or gives it back.
    if (["menu", "dialog", "sheet", "picture's window"].includes(kind)) return
    expect(document.activeElement).toBe(by("message"))
    await vi.waitFor(async () => {
      await settle()
      expect(popup()).toBeNull()
    }, 4000)
    expect(document.activeElement).toBe(by("message"))
  })
})

describe("a popover", () => {
  it("whose entry opens a window hands the focus on, not back", async () => {
    function Page() {
      const [more, setMore] = React.useState(false)
      const [asks, setAsks] = React.useState(false)
      return (
        <>
          <button id="older">Older</button>
          <Popover open={more} onOpenChange={setMore}>
            <PopoverTrigger id="opens">2 more</PopoverTrigger>
            <PopoverContent>
              <button
                id="entry"
                onClick={() => {
                  setMore(false)
                  setAsks(true)
                }}
              >
                Review
              </button>
            </PopoverContent>
          </Popover>
          <Dialog open={asks} onOpenChange={setAsks}>
            <DialogContent>
              <DialogTitle>Edit</DialogTitle>
              <input id="field" />
            </DialogContent>
          </Dialog>
        </>
      )
    }
    await React.act(async () => root.render(<Page />))
    await React.act(async () => by("older").focus())
    await keyboard(by("opens"))
    await vi.waitFor(async () => {
      await settle()
      expect(isInside()).toBe(true)
    }, 4000)
    await keyboard(by("entry"))
    // The window takes it a frame after it has opened, and keeps it past the end of the popover's fade.
    await vi.waitFor(() => expect(document.activeElement).toBe(by("field")), 4000)
    await new Promise((done) => setTimeout(done, 300))
    await settle()
    expect(document.activeElement).toBe(by("field"))
    await key("Escape")
    expect(document.activeElement).toBe(by("opens"))
  })

  it("goes back to its button also when that was drawn anew while it was open", async () => {
    let redraw = () => {}
    function Page() {
      const [round, next] = React.useReducer((n: number) => n + 1, 0)
      redraw = next
      return (
        <>
          <button id="older">Older</button>
          <Popover>
            <PopoverTrigger key={round} id="opens">
              Period
            </PopoverTrigger>
            <PopoverContent>
              <button id="inside">Previous</button>
            </PopoverContent>
          </Popover>
        </>
      )
    }
    await React.act(async () => root.render(<Page />))
    await React.act(async () => by("older").focus())
    await keyboard(by("opens"))
    await vi.waitFor(async () => {
      await settle()
      expect(isInside()).toBe(true)
    }, 4000)
    const was = by("opens")
    await React.act(async () => redraw())
    await settle()
    expect(by("opens")).not.toBe(was)
    expect(isInside(), "it is still open").toBe(true)
    await key("Escape")
    expect(document.activeElement).toBe(by("opens"))
  })

  it.each([
    ["each row has its own", true],
    ["the page has one for all rows", false],
  ])("that deletes the row of its button leaves the focus on the list (%s)", async (_, isInRow) => {
    function Page() {
      const [rows, setRows] = React.useState(["Bergen", "Oslo"])
      const [isOpen, setOpen] = React.useState(false)
      const content = (
        <PopoverContent>
          <button
            id="delete"
            onClick={() => {
              setOpen(false)
              setRows(["Bergen"])
            }}
          >
            Delete
          </button>
        </PopoverContent>
      )
      const button = <PopoverTrigger id="opens">More</PopoverTrigger>
      const list = (
        <ul id="list">
          {rows.map((row) => (
            <li key={row}>
              {row !== "Oslo" ? (
                <button>More</button>
              ) : isInRow ? (
                <Popover open={isOpen} onOpenChange={setOpen}>
                  {button}
                  {content}
                </Popover>
              ) : (
                button
              )}
            </li>
          ))}
        </ul>
      )
      return (
        <>
          <button id="older">Older</button>
          {isInRow ? (
            list
          ) : (
            <Popover open={isOpen} onOpenChange={setOpen}>
              {list}
              {content}
            </Popover>
          )}
        </>
      )
    }
    await React.act(async () => root.render(<Page />))
    await React.act(async () => by("older").focus())
    await keyboard(by("opens"))
    await vi.waitFor(async () => {
      await settle()
      expect(isInside()).toBe(true)
    }, 4000)
    await keyboard(by("delete"))
    await vi.waitFor(async () => {
      await settle()
      expect(popup()).toBeNull()
    }, 4000)
    await settle()
    expect(document.activeElement).toBe(by("list"))
  })

  it("leaves the focus where the page itself has put it, on its own button too", async () => {
    function Page() {
      const [isOpen, setOpen] = React.useState(false)
      const was = React.useRef(false)
      // As a group in App Center does it.
      React.useEffect(() => {
        if (was.current && !isOpen) by("opens").focus()
        was.current = isOpen
      }, [isOpen])
      return (
        <>
          <button id="older">Older</button>
          <Popover open={isOpen} onOpenChange={setOpen}>
            <PopoverTrigger id="opens">Group</PopoverTrigger>
            <PopoverContent>
              <button id="inside">Alpha</button>
            </PopoverContent>
          </Popover>
        </>
      )
    }
    await React.act(async () => root.render(<Page />))
    await mouse(by("opens"))
    await vi.waitFor(async () => {
      await settle()
      expect(isInside()).toBe(true)
    }, 4000)
    await key("Escape")
    expect(document.activeElement).toBe(by("opens"))
    await vi.waitFor(async () => {
      await settle()
      expect(popup()).toBeNull()
    }, 4000)
    expect(document.activeElement).toBe(by("opens"))
  })

  it("hands the focus on again when it comes back into the closing popover", async () => {
    await open("popover", keyboard, "older")
    const content = document.querySelector<HTMLElement>('[data-slot="popover-content"]')!
    await key("Escape")
    // Base UI does that a frame after a control inside has lost the focus by being drawn anew.
    await React.act(async () => content.focus())
    expect(popup(), "it still fades").not.toBeNull()
    expect(document.activeElement).toBe(by("opens"))
    await vi.waitFor(async () => {
      await settle()
      expect(popup()).toBeNull()
    }, 4000)
    expect(document.activeElement).toBe(by("opens"))
  })

  it("closed by a press lets the next Escape through", async () => {
    await open("popover", mouse, "message")
    await mouse(by("opens"))
    expect(popup(), "it still fades").not.toBeNull()
    await key("Escape")
    expect(escapes).toBe(1)
  })

  it("keeps no key when the mouse opened it out of no field", async () => {
    await open("popover", mouse, "older")
    await key("Escape")
    expect(document.activeElement).toBe(document.body)
  })
})

it("a select with a place of its own gives the focus there at once", async () => {
  const box = React.createRef<HTMLTextAreaElement>()
  await React.act(async () =>
    root.render(
      <>
        <textarea id="message" ref={box} />
        <Select items={[{ value: "Oslo", label: "Oslo" }]}>
          <SelectTrigger id="opens">
            <SelectValue />
          </SelectTrigger>
          <SelectContent finalFocus={box}>
            <SelectItem value="Oslo">Oslo</SelectItem>
          </SelectContent>
        </Select>
      </>
    )
  )
  await React.act(async () => by("message").focus())
  await mouse(by("opens"))
  await vi.waitFor(async () => {
    await settle()
    expect(isInside()).toBe(true)
  }, 4000)
  await key("Escape")
  expect(popup(), "it still fades").not.toBeNull()
  expect(document.activeElement).toBe(by("message"))
})

it("a list under its field takes nothing from the field, nor the key that is held in it", async () => {
  await React.act(async () =>
    root.render(
      <Combobox items={cities} defaultValue={null}>
        <ComboboxInput id="field" />
        <ComboboxContent>
          <ComboboxList>
            {(city: string) => (
              <ComboboxItem key={city} value={city}>
                {city}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    )
  )
  const field = by("field")
  await React.act(async () => field.focus())
  await key("ArrowDown")
  await vi.waitFor(() => expect(document.querySelector('[role="listbox"]')).not.toBeNull(), 4000)
  await key("Escape")
  expect(document.activeElement).toBe(field)
  const held = new KeyboardEvent("keydown", { key: "Backspace", repeat: true, bubbles: true, cancelable: true })
  field.dispatchEvent(held)
  expect(held.defaultPrevented).toBe(false)
})

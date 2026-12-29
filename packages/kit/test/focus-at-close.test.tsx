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
  document.body.className = "style-penguin"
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
})

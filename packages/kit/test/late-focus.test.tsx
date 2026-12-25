// @vitest-environment jsdom
// A dialog or sheet whose content arrives after it has opened.
//
// Given a window that opened with the focus on itself, as nothing in it could take it,
// When its content comes, or a control in it is enabled,
// Then the first field or choice has the focus, once;
// also when it came while the window's page was away;
// but it stays where it is once the person has pressed a key or the mouse, for a "?", a ×, a button that
//   acts at once, the footer, and as the window closes; and a caller's own `initialFocus` stands.
import * as React from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { Button } from "../src/components/button"
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogTitle } from "../src/components/dialog"
import { InfoPopover } from "../src/components/info-popover"
import { Popover, PopoverContent, PopoverTrigger } from "../src/components/popover"
import { PageOverlays, PageOverlaysProvider } from "../src/lib/page-overlays"
import { Sheet, SheetBody, SheetContent, SheetTitle } from "../src/components/sheet"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
const rects = HTMLElement.prototype.getClientRects

beforeEach(() => {
  HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
})
afterEach(async () => {
  await React.act(async () => root.unmount())
  host.remove()
  HTMLElement.prototype.getClientRects = rects
})

type Focus = React.ComponentProps<typeof DialogContent>["initialFocus"]
const KINDS = {
  dialog: (open: boolean, content: React.ReactNode, initialFocus?: Focus) => (
    <Dialog open={open}>
      <DialogContent id="window" {...(initialFocus !== undefined && { initialFocus })}>
        <DialogTitle>
          Defaults <InfoPopover subject="Defaults">What they are for</InfoPopover>
        </DialogTitle>
        <DialogBody>{content}</DialogBody>
        <DialogFooter>
          <input id="footer" />
          <Button>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
  sheet: (open: boolean, content: React.ReactNode) => (
    <Sheet open={open}>
      <SheetContent id="window">
        <SheetTitle>Machine</SheetTitle>
        <SheetBody>{content}</SheetBody>
      </SheetContent>
    </Sheet>
  ),
}

const show = (ui: React.ReactNode) =>
  React.act(async () => {
    root.render(ui)
    await new Promise((done) => setTimeout(done, 30))
  })
const at = () => document.activeElement?.id

describe("content that arrives after the window has opened", () => {
  for (const [name, kind] of Object.entries(KINDS)) {
    it(`gives the focus to its first field in a ${name}, once`, async () => {
      await show(kind(true, null))
      expect(at()).toBe("window")
      await show(kind(true, <input key="a" id="a" />))
      expect(at()).toBe("a")
      await show(kind(true, [<input key="b" id="b" />, <input key="a" id="a" />]))
      expect(at()).toBe("a")
    })
  }

  it("counts a control that is enabled", async () => {
    await show(KINDS.dialog(true, <input id="a" disabled />))
    expect(at()).toBe("window")
    await show(KINDS.dialog(true, <input id="a" />))
    expect(at()).toBe("a")
  })

  it("passes over a “?”, a × and a button that acts at once for the next choice, or for nothing", async () => {
    const buttons = [
      <InfoPopover key="info" subject="Key">Why</InfoPopover>,
      <Button key="x" size="icon-sm" variant="ghost" aria-label="Remove" />,
      <Button key="menu" size="icon-sm" variant="ghost" aria-haspopup="menu" aria-label="More" />,
      <Button key="remove" variant="ghost">
        Remove member
      </Button>,
      <Button key="delete" variant="destructive">
        Delete
      </Button>,
    ]
    await show(KINDS.dialog(true, null))
    await show(KINDS.dialog(true, buttons))
    expect(at()).toBe("window")
    const picker = (
      <Popover key="picker">
        <PopoverTrigger id="picker" render={<Button variant="outline" />}>
          Choose a model
        </PopoverTrigger>
        <PopoverContent>Models</PopoverContent>
      </Popover>
    )
    await show(KINDS.dialog(true, [...buttons, picker, <input key="a" id="a" />]))
    expect(at()).toBe("picker")
  })

  for (const type of ["keydown", "pointerdown"]) {
    it(`leaves the focus alone after a ${type}`, async () => {
      await show(KINDS.dialog(true, null))
      document.activeElement!.dispatchEvent(new Event(type, { bubbles: true }))
      await show(KINDS.dialog(true, <input id="a" />))
      expect(at()).toBe("window")
    })
  }

  it("goes on waiting while the key that opened the window is still held", async () => {
    await show(KINDS.dialog(true, null))
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true }))
    await show(KINDS.dialog(true, <input id="a" />))
    expect(at()).toBe("a")
  })

  it("takes nothing from another page, and has the focus as its own page comes back", async () => {
    const page = new PageOverlays()
    const inPage = (content: React.ReactNode) => (
      <PageOverlaysProvider value={page}>{KINDS.dialog(true, content)}</PageOverlaysProvider>
    )
    const move = (place: "here" | "away") =>
      React.act(async () => {
        page.move(place)
        await new Promise((done) => setTimeout(done, 60))
      })
    await show(inPage(null))
    expect(at()).toBe("window")
    await move("away")
    await show(inPage(<input id="a" />))
    expect(at()).not.toBe("a")
    await move("here")
    expect(at()).toBe("a")
    page.end()
  })

  it("leaves it alone where the caller says where it starts", async () => {
    await show(KINDS.dialog(true, null, () => document.getElementById("window")!))
    await show(KINDS.dialog(true, <input id="a" />, () => document.getElementById("window")!))
    expect(at()).toBe("window")
  })

  it("takes nothing once the window closes, and starts anew as it opens again", async () => {
    await show(KINDS.dialog(true, null))
    await show(KINDS.dialog(false, <input id="a" />))
    expect(at()).not.toBe("a")
    await show(KINDS.dialog(true, null))
    await show(KINDS.dialog(true, <input id="a" />))
    expect(at()).toBe("a")
  })
})

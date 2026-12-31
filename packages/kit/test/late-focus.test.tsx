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
      <DialogContent id="window" initialFocus={initialFocus} finalFocus={undefined}>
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
      <SheetContent id="window" initialFocus={undefined} finalFocus={undefined}>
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
})

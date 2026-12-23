// @vitest-environment jsdom
import * as React from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { AlertDialog, AlertDialogContent, AlertDialogTitle } from "../src/components/alert-dialog"
import { Dialog, DialogContent, DialogTitle } from "../src/components/dialog"
import { Drawer, DrawerContent, DrawerTitle } from "../src/components/drawer"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../src/components/dropdown-menu"
import { Sheet, SheetContent, SheetTitle } from "../src/components/sheet"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const KINDS = {
  dialog: [Dialog, DialogContent, DialogTitle],
  sheet: [Sheet, SheetContent, SheetTitle],
  drawer: [Drawer, DrawerContent, DrawerTitle],
  "alert dialog": [AlertDialog, AlertDialogContent, AlertDialogTitle],
} as unknown as Record<string, [React.ElementType, React.ElementType, React.ElementType]>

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
const settle = () => React.act(async () => void (await new Promise((done) => setTimeout(done, 30))))

describe.each(Object.entries(KINDS))("the focus after a %s", (_name, [Root, Content, Title]) => {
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

  it("goes back to a menu's button when the menu's entry opened it", async () => {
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
    await React.act(async () => root.render(<Page />))
    await focus("more")
    await React.act(async () => by("more").click())
    await settle()
    await focus("rename")
    await React.act(async () => by("rename").click())
    await settle()
    expect(document.activeElement).toBe(by("field"))
    await close()
    expect(by("rename")).toBeNull()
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

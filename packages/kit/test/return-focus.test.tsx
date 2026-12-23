// @vitest-environment jsdom
import * as React from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { AlertDialog, AlertDialogContent, AlertDialogTitle } from "../src/components/alert-dialog"
import { Dialog, DialogContent, DialogTitle } from "../src/components/dialog"
import { Sheet, SheetContent, SheetTitle } from "../src/components/sheet"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const KINDS = {
  dialog: [Dialog, DialogContent, DialogTitle],
  sheet: [Sheet, SheetContent, SheetTitle],
  "alert dialog": [AlertDialog, AlertDialogContent, AlertDialogTitle],
} as unknown as Record<string, [React.ElementType, React.ElementType, React.ElementType]>

let root: Root
let setOpen: (open: boolean) => void
beforeEach(() => {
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
  const open = async (field: boolean) => {
    await React.act(async () => root.render(<Page field={field} />))
    await focus("card")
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

  it("stays with what has taken it since", async () => {
    await open(true)
    await React.act(async () => {
      setOpen(false)
      by("message").focus()
    })
    await settle()
    expect(document.activeElement).toBe(by("message"))
  })
})

// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  DialogTitle,
  Drawer,
  DrawerContent,
  DrawerTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EscapeStep,
  FloatingPanel,
  FloatingPanelContent,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  ImageLightbox,
  ImageLightboxContent,
  InfoPopover,
  PageOverlays,
  PageOverlaysProvider,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetTitle,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  useCloseWithPage,
} from "../src"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let page: PageOverlays

beforeEach(() => {
  // jsdom lays nothing out: every element reports a box, as a drawn one would.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList)
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  page = new PageOverlays()
})
afterEach(async () => {
  await act(async () => root.unmount())
  page.end()
  document.body.innerHTML = ""
  vi.restoreAllMocks()
})

const settle = () => act(async () => new Promise((done) => setTimeout(done, 60)))
async function draw(children: React.ReactNode, inPage = true) {
  const all = <TooltipProvider>{children}</TooltipProvider>
  await act(async () =>
    root.render(inPage ? <PageOverlaysProvider value={page}>{all}</PageOverlaysProvider> : all)
  )
  await settle()
}
async function move(place: "here" | "left" | "away") {
  await act(async () => page.move(place))
  await settle()
}
const layer = () => document.querySelector<HTMLElement>("body > [data-overlays]")
const popup = (slot: string) => document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)
const press = (key: string) =>
  act(async () => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })

/** The field chooses all of its text when it gets the focus, as the rename dialogs have it. */
const Name = () => <input id="name" defaultValue="Blue harbour" onFocus={(e) => e.currentTarget.select()} />

/** Every kind that asks for work in itself, open. */
const STAYS: Record<string, [slot: string, make: (onOpenChange: () => void) => React.ReactNode]> = {
  dialog: ["dialog-content", (onOpenChange) => (
    <Dialog open onOpenChange={onOpenChange}><DialogContent><DialogTitle>Rename</DialogTitle><Name /></DialogContent></Dialog>
  )],
  "alert dialog": ["alert-dialog-content", (onOpenChange) => (
    <AlertDialog open onOpenChange={onOpenChange}><AlertDialogContent><AlertDialogTitle>Delete?</AlertDialogTitle><Name /></AlertDialogContent></AlertDialog>
  )],
  sheet: ["sheet-content", (onOpenChange) => (
    <Sheet open onOpenChange={onOpenChange}><SheetContent><SheetTitle>Details</SheetTitle><Name /></SheetContent></Sheet>
  )],
  drawer: ["drawer-popup", (onOpenChange) => (
    <Drawer open onOpenChange={onOpenChange}><DrawerContent><DrawerTitle>Details</DrawerTitle><Name /></DrawerContent></Drawer>
  )],
  "floating panel": ["floating-panel-content", (onOpenChange) => (
    <FloatingPanel open onOpenChange={onOpenChange}><FloatingPanelContent aria-label="Side chat"><Name /></FloatingPanelContent></FloatingPanel>
  )],
  lightbox: ["image-lightbox-content", (onOpenChange) => (
    <ImageLightbox open onOpenChange={onOpenChange}><ImageLightboxContent src="x.png" alt="Harbour"><Name /></ImageLightboxContent></ImageLightbox>
  )],
}

// Where the pointer is: over what is under one at rest no hint opens.
let moves = 0

/** Every kind that hangs on a control, opened by `open`. */
const CLOSES: Record<string, [slot: string, node: React.ReactNode, open: () => void]> = {
  menu: ["dropdown-menu-content", (
    <DropdownMenu><DropdownMenuTrigger id="t">More</DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem>Rename</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
  ), () => press1("mousedown")],
  "context menu": ["context-menu-content", (
    <ContextMenu><ContextMenuTrigger id="t">Row</ContextMenuTrigger><ContextMenuContent><ContextMenuItem>Rename</ContextMenuItem></ContextMenuContent></ContextMenu>
  ), () => press1("contextmenu")],
  popover: ["popover-content", (
    <Popover><PopoverTrigger id="t">Filter</PopoverTrigger><PopoverContent>Filters</PopoverContent></Popover>
  ), () => press1("click")],
  "info popover": ["info-popover-content", <InfoPopover id="t" subject="Vault">Keeps secrets.</InfoPopover>, () => press1("click")],
  "hover card": ["hover-card-content", (
    <HoverCard defaultOpen><HoverCardTrigger id="t" href="#">Link</HoverCardTrigger><HoverCardContent>Preview</HoverCardContent></HoverCard>
  ), () => {}],
  tooltip: ["tooltip-content", (
    <Tooltip defaultOpen><TooltipTrigger id="t">Copy</TooltipTrigger><TooltipContent>Copy the text</TooltipContent></Tooltip>
  ), () => {}],
  "tooltip on hover": ["tooltip-content", (
    <TooltipProvider delay={0}><Tooltip><TooltipTrigger id="t">Copy</TooltipTrigger><TooltipContent>Copy the text</TooltipContent></Tooltip></TooltipProvider>
  ), () => {
    const at = document.getElementById("t")!
    const place = { pointerType: "mouse", clientX: ++moves }
    at.dispatchEvent(new PointerEvent("pointerover", { ...place, bubbles: true }))
    at.dispatchEvent(new PointerEvent("pointerenter", place))
    at.dispatchEvent(new PointerEvent("pointermove", { ...place, bubbles: true }))
    at.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }))
    at.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }))
  }],
  select: ["select-content", (
    <Select items={[{ label: "Opus", value: "opus" }]} defaultOpen><SelectTrigger id="t"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="opus">Opus</SelectItem></SelectContent></Select>
  ), () => {}],
  combobox: ["combobox-content", (
    <Combobox items={["Opus"]} defaultOpen><ComboboxInput id="t" /><ComboboxContent><ComboboxList>{(item: string) => <ComboboxItem key={item} value={item}>{item}</ComboboxItem>}</ComboboxList></ComboboxContent></Combobox>
  ), () => {}],
}
function press1(type: string) {
  document.getElementById("t")!.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: type === "contextmenu" ? 2 : 0 }))
}

describe("a page's overlays", () => {
  describe.each(Object.entries(STAYS))("a %s", (_name, [slot, make]) => {
    it("goes with its page and is there again with its words and its caret", async () => {
      const asked = vi.fn()
      const opener = <button id="opener">Rename</button>
      await draw(<>{opener}{null}</>)
      act(() => document.getElementById("opener")!.focus())
      await draw(<>{opener}{make(asked)}</>)
      const field = document.getElementById("name") as HTMLInputElement
      expect(layer()!.contains(popup(slot))).toBe(true)
      const before = host.getAttribute("aria-hidden")
      expect(before).toBe(slot === "floating-panel-content" ? null : "true")
      act(() => {
        field.focus()
        field.value = "Blue harbour, east"
        field.setSelectionRange(5, 7)
      })

      await move("left")
      // Still drawn, as the page is; the keyboard and every press are the next page's.
      expect(layer()!.style.display).toBe("")
      expect(layer()!.hasAttribute("inert")).toBe(true)
      expect(document.activeElement).toBe(document.body)

      const next = document.body.appendChild(document.createElement("input"))
      act(() => next.focus())
      await move("away")
      expect(layer()!.style.display).toBe("none")
      expect(document.activeElement).toBe(next)
      // Nothing of it holds the rest of the window.
      expect(host.getAttribute("aria-hidden")).toBeNull()
      expect(next.getAttribute("aria-hidden")).toBeNull()
      expect(document.documentElement.style.overflow + document.body.style.overflow).not.toContain("hidden")
      await press("Escape")
      expect(asked).not.toHaveBeenCalled()

      act(() => next.blur())
      await move("here")
      expect(layer()!.style.display).toBe("")
      expect(layer()!.hasAttribute("inert")).toBe(false)
      expect(popup(slot)!.hasAttribute("data-open")).toBe(true)
      expect(document.activeElement).toBe(field)
      expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["Blue harbour, east", 5, 7])
      // A modal one holds the rest of the window again.
      await vi.waitFor(() => expect(host.getAttribute("aria-hidden")).toBe(before))
      await press("Escape")
      expect(asked).toHaveBeenCalledOnce()
      // Closed, it gives the keyboard back to what opened it, as if the page had never been left.
      await draw(<>{opener}{null}</>)
      await vi.waitFor(() => expect(document.activeElement?.id).toBe("opener"))
    })
  })

  it("let Escape through to the next page", async () => {
    await draw(STAYS.dialog![1](() => {}))
    const heard = vi.fn((event: Event) => event.defaultPrevented)
    window.addEventListener("keydown", heard)
    await move("left")
    await press("Escape")
    await move("away")
    await press("Escape")
    window.removeEventListener("keydown", heard)
    expect(heard.mock.results.map(({ value }) => value)).toEqual([false, false])
  })

  // The app keeps a page in an `<Activity>` of its own, which hides a moment after the layer does.
  describe.each([false, true])("in a page that is away (its own tree hidden: %s)", (hidden) => {
    const Page = ({ open, away, done }: { open: boolean; away: boolean; done?: () => void }) => {
      const dialog = (
        <Dialog open={open} onOpenChangeComplete={(now) => !now && done?.()}>
          <DialogContent><DialogTitle>Saving</DialogTitle><Name /></DialogContent>
        </Dialog>
      )
      return hidden ? <React.Activity mode={away ? "hidden" : "visible"}>{dialog}</React.Activity> : dialog
    }
    async function leave(open: boolean) {
      await draw(<Page open={open} away={false} />)
      await move("away")
      await draw(<Page open={open} away />)
      const next = document.body.appendChild(document.createElement("input"))
      act(() => next.focus())
      return next
    }

    it("open unseen and hold nothing until it is back", async () => {
      const next = await leave(false)
      await draw(<Page open away />)
      expect(layer()?.style.display ?? "none").toBe("none")
      expect(document.activeElement).toBe(next)
      expect(next.getAttribute("aria-hidden")).toBeNull()
      act(() => next.blur())
      await draw(<Page open away={false} />)
      await move("here")
      expect(popup("dialog-content")!.hasAttribute("data-open")).toBe(true)
      await vi.waitFor(() => expect(document.activeElement?.id).toBe("name"))
    })
  })

  it("a page closed with its dialog open leaves nothing behind", async () => {
    function Page() {
      const [open, setOpen] = React.useState(false)
      React.useLayoutEffect(() => () => page.end(), [])
      return (
        <div>
          <button id="opener" onClick={() => setOpen(true)}>Rename</button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent><DialogTitle>Rename</DialogTitle><Name /></DialogContent>
          </Dialog>
        </div>
      )
    }
    for (const place of ["here", "away"] as const) {
      page = new PageOverlays()
      await draw(<Page />)
      const opener = document.getElementById("opener")!
      act(() => opener.focus())
      await act(async () => opener.click())
      await settle()
      expect(layer()!.contains(document.activeElement)).toBe(true)
      await move(place)
      await draw(null, false)
      expect(document.activeElement).toBe(document.body)
      expect([...document.body.children]).toEqual([host])
      expect(host.getAttributeNames()).toEqual([])
      expect(document.documentElement.style.overflow + document.body.style.overflow).not.toContain("hidden")
    }
  })

  it("a dialog that hangs on a control closes with its page, and is gone on return", async () => {
    // A popup whose exit takes a while: it is not over when the page is out of sight.
    const running = { finished: new Promise(() => {}), effect: null, cancel() {}, finish() {} }
    Element.prototype.getAnimations = () => [running as unknown as Animation]
    const closed = vi.fn()
    function Picker() {
      const [open, setOpen] = React.useState(true)
      useCloseWithPage(() => open, () => setOpen(false))
      return (
        <Dialog open={open} onOpenChange={setOpen} onOpenChangeComplete={(now) => now || closed()}>
          <DialogContent><DialogTitle>Model</DialogTitle><Name /></DialogContent>
        </Dialog>
      )
    }
    await draw(<Picker />)
    expect(popup("dialog-content")).not.toBeNull()
    await move("left")
    await move("away")
    expect(popup("dialog-content")?.hasAttribute("data-open") ?? false).toBe(false)
    await move("here")
    expect(popup("dialog-content")).toBeNull()
    expect(closed).toHaveBeenCalledOnce()
    delete (Element.prototype as Partial<Element>).getAnimations
  })

  describe.each(Object.entries(CLOSES))("a %s", (_name, [slot, node, open]) => {
    it.each(["left", "away"] as const)("closes when its page is %s, and stays closed", async (place) => {
      await draw(<>{node}<button id="other">Other</button></>)
      await act(async () => open())
      await settle()
      expect(popup(slot)?.closest("[data-overlays]")).not.toBeNull()
      expect(popup(slot)!.hasAttribute("data-open")).toBe(true)
      await move(place)
      expect(popup(slot)?.hasAttribute("data-open") ?? false).toBe(false)
      // The focus is the next page's.
      expect(document.activeElement).toBe(document.body)
      await move("away")
      await move("here")
      expect(popup(slot)?.hasAttribute("data-open") ?? false).toBe(false)
    })
  })

  // What was open in it takes the focus along as it closes: the dialog is left with where it was before.

  it.each([
    ["dialog", true],
    ["sheet", true],
    ["drawer", true],
    ["dialog", false],
  ] as const)("Escape takes back the editor open in a %s first (in a page: %s)", async (kind, inPage) => {
    const closed = vi.fn()
    function Rule() {
      const [editing, setEditing] = React.useState(0)
      return (
        <>
          <button id="edit" disabled={editing > 0} onClick={() => setEditing(2)}>Edit</button>
          {editing > 0 && <EscapeStep onEscape={() => setEditing(0)} />}
          {editing > 0 && <input id="rule" autoFocus />}
          {editing > 1 && <EscapeStep onEscape={() => setEditing(1)} />}
          {editing > 1 && <i id="inner" />}
        </>
      )
    }
    const all = {
      dialog: <Dialog defaultOpen onOpenChange={closed}><DialogContent><DialogTitle>Rules</DialogTitle><Rule /></DialogContent></Dialog>,
      sheet: <Sheet defaultOpen onOpenChange={closed}><SheetContent><SheetTitle>Rules</SheetTitle><Rule /></SheetContent></Sheet>,
      drawer: <Drawer defaultOpen onOpenChange={closed}><DrawerContent><DrawerTitle>Rules</DrawerTitle><Rule /></DrawerContent></Drawer>,
    }
    await draw(all[kind], inPage)
    const edit = document.getElementById("edit")!
    await act(async () => {
      edit.focus()
      edit.click()
    })
    await press("Escape")
    expect([!!document.getElementById("inner"), !!document.getElementById("rule")]).toEqual([false, true])
    await press("Escape")
    await settle()
    expect(document.getElementById("rule")).toBeNull()
    expect(document.activeElement).toBe(edit)
    // Held down, the key does nothing more.
    await act(async () => {
      edit.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", repeat: true, bubbles: true, cancelable: true }))
    })
    expect(closed).not.toHaveBeenCalled()
    await act(async () => edit.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true })))
    await press("Escape")
    await settle()
    expect(closed).toHaveBeenCalledTimes(1)
    expect(closed.mock.calls[0]![0]).toBe(false)
  })
})

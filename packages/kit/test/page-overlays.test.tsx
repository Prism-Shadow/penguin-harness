// @vitest-environment jsdom
import * as fs from "node:fs"
import * as path from "node:path"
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
  DialogTrigger,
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
  it("hang in the body where no page is around them", async () => {
    await draw(STAYS.dialog![1](() => {}), false)
    expect(layer()).toBeNull()
    expect(popup("dialog-content")!.closest("body > [data-base-ui-portal]")).not.toBeNull()
  })

  it("make no layer for a page that opens none", async () => {
    await draw(<Dialog><DialogTrigger>Open</DialogTrigger><DialogContent><DialogTitle>Rename</DialogTitle></DialogContent></Dialog>)
    await move("away")
    expect(layer()).toBeNull()
  })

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

  it("a dialog that comes back goes to its caret, not to its first field on the way", async () => {
    const first = vi.fn()
    await draw(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Rename</DialogTitle>
          <input id="first" onFocus={first} />
          <Name />
        </DialogContent>
      </Dialog>
    )
    expect(first).toHaveBeenCalledTimes(1)
    const name = document.querySelector<HTMLInputElement>("#name")!
    await act(async () => name.focus())
    await move("left")
    await move("away")
    await move("here")
    expect(document.activeElement).toBe(name)
    expect(first).toHaveBeenCalledTimes(1)
  })

  it("a panel that came back takes the focus from nothing as it closes", async () => {
    const [, make] = STAYS["floating panel"]!
    const box = <input id="message" />
    await draw(<>{box}{make(() => {})}</>)
    await move("away")
    await move("here")
    act(() => document.getElementById("message")!.focus())
    await draw(<>{box}{null}</>)
    expect(document.activeElement?.id).toBe("message")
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

    it("are gone on return when they were closed meanwhile", async () => {
      const done = vi.fn()
      const next = await leave(true)
      await draw(<Page open={false} away done={done} />)
      expect(document.activeElement).toBe(next)
      await draw(<Page open={false} away={false} done={done} />)
      await move("here")
      expect(popup("dialog-content")).toBeNull()
      expect(document.activeElement).toBe(next)
      expect(done).toHaveBeenCalledOnce()
    })
  })

  describe.each(["left", "away"] as const)("closing on a page that is %s, a window", (place) => {
    it("gives the focus to nothing", async () => {
      function Picker() {
        const [open, setOpen] = React.useState(false)
        useCloseWithPage(() => open, () => setOpen(false))
        return (
          <>
            <button id="opener" onClick={() => setOpen(true)}>Model</button>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogContent><DialogTitle>Model</DialogTitle><Name /></DialogContent>
            </Dialog>
          </>
        )
      }
      await draw(<Picker />)
      const opener = document.getElementById("opener")!
      act(() => opener.focus())
      await act(async () => opener.click())
      await settle()
      expect(popup("dialog-content")!.contains(document.activeElement)).toBe(true)
      await move(place)
      expect(popup("dialog-content")?.hasAttribute("data-open") ?? false).toBe(false)
      expect(document.activeElement).toBe(document.body)
    })
  })

  it("a window of no page gives the focus to nothing on a page that was left", async () => {
    const Ask = ({ open }: { open: boolean }) => (
      <PageOverlaysProvider value={null}>
        <AlertDialog open={open}><AlertDialogContent><AlertDialogTitle>Discard?</AlertDialogTitle></AlertDialogContent></AlertDialog>
      </PageOverlaysProvider>
    )
    const all = (asks: boolean, open = true) => (
      <><button id="opener">Rename</button>{open ? STAYS.dialog![1](() => {}) : null}<Ask open={asks} /></>
    )
    await draw(all(false, false))
    act(() => document.getElementById("opener")!.focus())
    await draw(all(false))
    expect(popup("dialog-content")!.contains(document.activeElement)).toBe(true)
    await draw(all(true))
    expect(popup("alert-dialog-content")!.contains(document.activeElement)).toBe(true)
    await move("away")
    await draw(all(false))
    expect(document.activeElement).toBe(document.body)
    expect(host.getAttributeNames()).toEqual([])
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

  describe.each(Object.entries(CLOSES))("a %s of the window itself", (_name, [slot, node, open]) => {
    it("closes as a page is left, gives the focus to nothing, and opens again", async () => {
      await draw(<>{node}<button id="other">Other</button></>, false)
      await act(async () => open())
      await settle()
      expect(popup(slot)!.closest("[data-overlays]")).toBeNull()
      expect(popup(slot)!.hasAttribute("data-open")).toBe(true)
      await move("left")
      expect(popup(slot)?.hasAttribute("data-open") ?? false).toBe(false)
      expect(document.activeElement).toBe(document.body)
      await move("away")
      await move("here")
      expect(popup(slot)?.hasAttribute("data-open") ?? false).toBe(false)
      // Those that a press opens.
      if (/^\(\) => \{\s*\}$/.test(open.toString())) return
      await act(async () => open())
      await settle()
      expect(popup(slot)!.hasAttribute("data-open")).toBe(true)
    })
  })

  it("close a menu that is open in a dialog, and keep the dialog", async () => {
    await draw(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Model</DialogTitle>
          <Select items={[{ label: "Opus", value: "opus" }]} defaultOpen>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="opus">Opus</SelectItem></SelectContent>
          </Select>
        </DialogContent>
      </Dialog>
    )
    expect(popup("select-content")!.closest('[data-slot="dialog-portal"]')).not.toBeNull()
    await move("away")
    await move("here")
    expect(popup("select-content")?.hasAttribute("data-open") ?? false).toBe(false)
    expect(popup("dialog-content")!.hasAttribute("data-open")).toBe(true)
  })

  // What was open in it takes the focus along as it closes: the dialog is left with where it was before.
  const INSIDE: Record<string, [open: () => void, make: () => React.ReactNode]> = {
    "a menu": [() => tap("more"), () => (
      <DropdownMenu><DropdownMenuTrigger id="more">More</DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem>Copy</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
    )],
    "a context menu": [
      () => document.getElementById("area")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })),
      () => <ContextMenu><ContextMenuTrigger id="area">Files</ContextMenuTrigger><ContextMenuContent><ContextMenuItem>Copy</ContextMenuItem></ContextMenuContent></ContextMenu>,
    ],
    "a popover with a field": [() => tap("more"), () => (
      <Popover><PopoverTrigger id="more">Filter</PopoverTrigger><PopoverContent><input id="inside" /></PopoverContent></Popover>
    )],
    "a list": [() => tap("more"), () => (
      <Select><SelectTrigger id="more"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="a">A</SelectItem></SelectContent></Select>
    )],
    "a list with a field": [() => {}, () => (
      <Combobox items={["Oslo"]} open><ComboboxInput /><ComboboxContent><ComboboxList><ComboboxItem value="Oslo">Oslo</ComboboxItem></ComboboxList></ComboboxContent></Combobox>
    )],
    "a hint": [() => {}, () => <Tooltip open><TooltipTrigger>Save</TooltipTrigger><TooltipContent>Saves it</TooltipContent></Tooltip>],
    "a hover card": [() => {}, () => <HoverCard open><HoverCardTrigger>Ada</HoverCardTrigger><HoverCardContent><button>Follow</button></HoverCardContent></HoverCard>],
    "an explanation": [() => (document.querySelector('[data-slot="dialog-content"] [data-slot^="info-popover"]') as HTMLElement).click(), () => <InfoPopover subject="Budget">Per month.</InfoPopover>],
    "nothing": [() => {}, () => null],
  }
  const tap = (id: string) => document.getElementById(id)!.click()
  describe.each(Object.entries(INSIDE))("a dialog left with %s open in it", (_, [open, make]) => {
    it.each(["still there", "gone", "all gone"] as const)("holds the keyboard on return, its field %s", async (fate) => {
      let drop = () => {}
      function Body() {
        const [gone, setGone] = React.useState(false)
        drop = () => setGone(true)
        return (
          <>
            {!(gone && fate === "all gone") && <input id="first" />}
            {!gone && <Name />}
            {make()}
          </>
        )
      }
      await draw(
        <>
          <textarea id="message" />
          <Dialog open><DialogContent showCloseButton={fate !== "all gone"}><DialogTitle>Folder</DialogTitle><Body /></DialogContent></Dialog>
        </>
      )
      const name = document.getElementById("name") as HTMLInputElement
      await act(async () => {
        name.focus()
        name.setSelectionRange(2, 4)
      })
      await act(async () => open())
      await settle()
      await move("left")
      await move("away")
      if (fate !== "still there") await act(async () => drop())
      act(() => document.getElementById("message")!.focus())
      await move("here")
      await settle()
      const at = document.activeElement as HTMLInputElement
      expect(popup("dialog-content")!.contains(at)).toBe(true)
      if (fate === "still there") expect([at, at.selectionStart, at.selectionEnd]).toEqual([name, 2, 4])
      if (fate === "gone") expect(at.id).toBe("first")
    })
  })

  it("a closed dialog asks for no render of its own, so its page's late effects wait for the next frame", async () => {
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    const early: boolean[] = []
    function Probe({ n }: { n: number }) {
      const late = React.useRef(0)
      React.useLayoutEffect(() => {
        // React answers a render that is asked for in a commit in a microtask, the late effects first.
        void (async () => {
          for (let i = 0; i < 20; i++) await null
          early.push(late.current === n)
        })()
      }, [n])
      React.useEffect(() => void (late.current = n), [n])
      return null
    }
    env.IS_REACT_ACT_ENVIRONMENT = false
    try {
      for (let n = 1; n <= 4; n++) {
        root.render(
          <PageOverlaysProvider value={page}>
            <Dialog>
              <DialogTrigger>Rename</DialogTrigger>
              <DialogContent><DialogTitle>Rename</DialogTitle></DialogContent>
            </Dialog>
            <Probe n={n} />
          </PageOverlaysProvider>
        )
        await vi.waitFor(() => expect(early).toHaveLength(n))
        await new Promise((done) => setTimeout(done, 30))
      }
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = true
    }
    expect(early).toEqual([false, false, false, false])
  })

  it.each(["a page", "the window"])("a menu of %s that its owner opens gives the focus back, also after it closed with a page", async (of) => {
    let open!: (open: boolean) => void
    function Menu() {
      const [isOpen, setOpen] = React.useState(false)
      open = setOpen
      return (
        <DropdownMenu open={isOpen} onOpenChange={setOpen}>
          <DropdownMenuTrigger>More</DropdownMenuTrigger>
          <DropdownMenuContent><DropdownMenuItem>One</DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>
      )
    }
    await draw(of === "a page" ? <Menu /> : <PageOverlaysProvider value={null}><Menu /></PageOverlaysProvider>)
    const more = host.querySelector("button")!
    const menu = () => document.querySelector('[role="menu"][data-open]')
    const show = async () => {
      more.focus()
      await act(async () => open(true))
      await act(async () => void (await new Promise((done) => setTimeout(done, 60))))
      expect(menu()).not.toBeNull()
    }
    await show()
    await move("left")
    await move("away")
    await move("here")
    expect(menu()).toBeNull()
    await show()
    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
      await new Promise((done) => setTimeout(done, 120))
    })
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(more)
  })

  it("Escape gives a button that the mouse pressed no focus, also when the editor was kept first", async () => {
    const mouse = (el: HTMLElement) =>
      act(async () => {
        const down = new MouseEvent("pointerdown", { bubbles: true, cancelable: true })
        Object.defineProperty(down, "pointerType", { value: "mouse" })
        el.dispatchEvent(down)
        if (el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, detail: 1 }))) el.focus()
        el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }))
      })
    let kept = false
    function Rule() {
      const [editing, setEditing] = React.useState(false)
      return (
        <>
          <button id="edit" disabled={editing} onClick={() => setEditing(true)}>Edit</button>
          {editing && <EscapeStep onEscape={() => kept || setEditing(false)} />}
          {editing && <input autoFocus />}
          {editing && <button id="save" onClick={() => setEditing(false)}>Save</button>}
        </>
      )
    }
    await draw(<Dialog open><DialogContent><DialogTitle>Rules</DialogTitle><Rule /></DialogContent></Dialog>)
    const byId = (id: string) => document.getElementById(id)
    for (const close of [() => press("Escape"), async () => {
      kept = true
      await press("Escape")
      expect(byId("save")).not.toBeNull()
      await mouse(byId("save")!)
    }]) {
      await mouse(byId("edit")!)
      await close()
      await settle()
      expect(byId("save")).toBeNull()
      expect(document.activeElement).not.toBe(byId("edit"))
    }
  })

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

  it("every portal of the kit's overlays goes through the page's layer", () => {
    const dir = path.join(import.meta.dirname, "../src/components")
    const bare = fs
      .readdirSync(dir)
      .filter((file) => /(?<!portalOfPage\()\b\w+Primitive\.Portal\b(?!\.Props)/.test(fs.readFileSync(path.join(dir, file), "utf8")))
    // A toast belongs to the window, whichever page is in it.
    expect(bare).toEqual(["toast.tsx"])
  })
})

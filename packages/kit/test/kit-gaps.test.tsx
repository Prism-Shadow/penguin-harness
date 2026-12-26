// @vitest-environment jsdom
// P4 kit gaps: InfoPopover, FieldLabel `info` and `optional`, TitleBar `reserveControls`, TitleBarControls
// `platform`, SidebarResizeHandle reset, Fold.
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AppShellSkipLink } from "../src/components/app-shell"
import { Field, FieldLabel } from "../src/components/field"
import { Fold, FoldContent, FoldTrigger } from "../src/components/fold"
import { InfoPopover } from "../src/components/info-popover"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "../src/components/popover"
import { KitProvider } from "../src/components/kit-provider"
import { MotionItem, MotionList } from "../src/components/motion-list"
import {
  Sidebar,
  SidebarMenuAction,
  SidebarMenuItem,
  SidebarProvider,
  SidebarResizeHandle,
  SidebarTrigger,
} from "../src/components/sidebar"
import { TitleBar, TitleBarControl, TitleBarControls } from "../src/components/title-bar"
import {
  INFO_POPOVER_CLOSED,
  reduceInfoPopover,
  type InfoPopoverEvent,
  type InfoPopoverState,
} from "../src/lib/info-popover-state"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const run = (...events: InfoPopoverEvent[]): InfoPopoverState =>
  events.reduce(reduceInfoPopover, INFO_POPOVER_CLOSED)
const mouseIn = { kind: "enter", part: "trigger", pointerType: "mouse" } as const
const mouseOut = { kind: "leave", pointerType: "mouse" } as const

describe("reduceInfoPopover", () => {
  it("opens a resting mouse only once the delay runs out", () => {
    expect(run(mouseIn)).toEqual({ open: false, pinned: false, pending: "open" })
    expect(run(mouseIn, { kind: "elapsed" })).toEqual({ open: true, pinned: false, pending: null })
    expect(run(mouseIn, mouseOut)).toEqual(INFO_POPOVER_CLOSED)
  })

  it("keeps a hover-opened panel while the pointer crosses into it, and closes it after the grace", () => {
    const open = run(mouseIn, { kind: "elapsed" }, mouseOut)
    expect(open.pending).toBe("close")
    const kept = reduceInfoPopover(open, { kind: "enter", part: "panel", pointerType: "mouse" })
    expect(kept).toEqual({ open: true, pinned: false, pending: null })
    expect(reduceInfoPopover(open, { kind: "elapsed" })).toEqual(INFO_POPOVER_CLOSED)
  })

  it("pins on a click, also over a hover-opened panel, and a second click closes", () => {
    const hovered = run(mouseIn, { kind: "elapsed" })
    const pinned = reduceInfoPopover(hovered, { kind: "toggle" })
    expect(pinned).toEqual({ open: true, pinned: true, pending: null })
    expect(reduceInfoPopover(pinned, mouseOut)).toBe(pinned)
    expect(reduceInfoPopover(pinned, { kind: "toggle" })).toEqual(INFO_POPOVER_CLOSED)
  })

  it("ignores touch and pen for hover, so a tap is the click", () => {
    expect(run({ kind: "enter", part: "trigger", pointerType: "touch" })).toEqual(INFO_POPOVER_CLOSED)
    expect(run({ kind: "enter", part: "trigger", pointerType: "pen" })).toEqual(INFO_POPOVER_CLOSED)
    expect(run({ kind: "toggle" }, { kind: "leave", pointerType: "touch" }).open).toBe(true)
  })

  it("pins on a press inside the panel, and a dismissal clears the pin", () => {
    const pressed = run(mouseIn, { kind: "elapsed" }, { kind: "press" })
    expect(pressed.pinned).toBe(true)
    expect(reduceInfoPopover(pressed, { kind: "dismiss" })).toEqual(INFO_POPOVER_CLOSED)
  })
})

describe("InfoPopover markup", () => {
  it("folds the subject into its name, in either locale", () => {
    expect(renderToStaticMarkup(<InfoPopover subject="Vault">Where secrets live.</InfoPopover>)).toContain(
      'aria-label="More info: Vault"'
    )
    expect(renderToStaticMarkup(<InfoPopover>Text</InfoPopover>)).toContain('aria-label="More info"')
    expect(
      renderToStaticMarkup(
        <KitProvider locale="zh">
          <InfoPopover subject="密钥库">说明文字</InfoPopover>
        </KitProvider>
      )
    ).toContain('aria-label="说明：密钥库"')
  })

  it("is a button with data-slot and no panel while closed", () => {
    const html = renderToStaticMarkup(<InfoPopover subject="Cost">Hidden until asked.</InfoPopover>)
    expect(html).toMatch(/<button[^>]*data-slot="info-popover-trigger"/)
    expect(html).not.toContain("Hidden until asked.")
  })
})

describe("FieldLabel info", () => {
  it("puts the ? beside the <label>, never inside it, named after the label", () => {
    const html = renderToStaticMarkup(
      <Field>
        <FieldLabel htmlFor="vault" info="Where secrets live.">
          Vault
        </FieldLabel>
        <input id="vault" />
      </Field>
    )
    expect(html).toContain('data-slot="field-label-row"')
    const label = html.match(/<label[^>]*>.*?<\/label>/)?.[0] ?? ""
    expect(label).toContain('for="vault"')
    expect(label).not.toContain("<button")
    expect(html).toContain('aria-label="More info: Vault"')
  })

  it("renders a plain label without info, and takes infoSubject for a non-text label", () => {
    expect(renderToStaticMarkup(<FieldLabel>Name</FieldLabel>)).not.toContain("field-label-row")
    expect(
      renderToStaticMarkup(
        <FieldLabel info="x" infoSubject="Budget">
          <span>Budget</span>
        </FieldLabel>
      )
    ).toContain('aria-label="More info: Budget"')
  })
})

describe("FieldLabel optional", () => {
  it("says (optional) inside the label, so it is part of the field's name", () => {
    const html = renderToStaticMarkup(
      <FieldLabel htmlFor="url" optional>
        Base URL
      </FieldLabel>
    )
    const label = html.match(/<label[^>]*>.*?<\/label>/)?.[0] ?? ""
    expect(label).toContain('data-slot="field-optional"')
    expect(label).toContain("(optional)")
  })

  it("speaks the provider's locale, and marks nothing without the prop", () => {
    expect(
      renderToStaticMarkup(
        <KitProvider locale="zh">
          <FieldLabel optional>名称</FieldLabel>
        </KitProvider>
      )
    ).toContain("（可选）")
    const plain = renderToStaticMarkup(<FieldLabel>Name</FieldLabel>)
    expect(plain).not.toContain("field-optional")
    expect(plain).not.toContain("*")
  })

  it("keeps the marker inside the label when a ? follows", () => {
    const html = renderToStaticMarkup(
      <FieldLabel htmlFor="p" optional info="What it does.">
        Purpose
      </FieldLabel>
    )
    const label = html.match(/<label[^>]*>.*?<\/label>/)?.[0] ?? ""
    expect(label).toContain("(optional)")
    expect(html).toContain('aria-label="More info: Purpose"')
  })
})

describe("TitleBar controls outside the bar", () => {
  it("reserves the end for page-drawn controls, and the controls take a platform of their own", () => {
    const bar = renderToStaticMarkup(<TitleBar platform="linux" reserveControls />)
    expect(bar).toContain("data-reserve-controls")
    expect(renderToStaticMarkup(<TitleBar platform="linux" />)).not.toContain("data-reserve-controls")
    const controls = renderToStaticMarkup(
      <TitleBarControls platform="linux">
        <TitleBarControl action="close" />
      </TitleBarControls>
    )
    expect(controls).toContain('data-platform="linux"')
    // Inside a bar, the bar's platform still wins over the Windows default.
    const inside = renderToStaticMarkup(
      <TitleBar platform="mac">
        <TitleBarControls />
      </TitleBar>
    )
    expect(inside).toMatch(/data-slot="title-bar-controls" data-platform="mac"/)
  })
})

describe("Fold", () => {
  it("is a disclosure: a button with aria-expanded and a chevron, its content unmounted while folded", () => {
    const html = renderToStaticMarkup(
      <Fold>
        <FoldTrigger>Licenses</FoldTrigger>
        <FoldContent>MIT</FoldContent>
      </Fold>
    )
    expect(html).toMatch(/<button[^>]*data-slot="fold-trigger"[^>]*aria-expanded="false"|<button[^>]*aria-expanded="false"[^>]*data-slot="fold-trigger"/)
    expect(html).toContain("pk-fold-chevron")
    expect(html).not.toContain("MIT")
    expect(
      renderToStaticMarkup(
        <Fold defaultOpen>
          <FoldTrigger>Licenses</FoldTrigger>
          <FoldContent>MIT</FoldContent>
        </Fold>
      )
    ).toContain("MIT")
  })
})

describe("in the DOM", () => {
  let host: HTMLDivElement
  let root: Root
  beforeEach(() => {
    host = document.createElement("div")
    document.body.append(host)
    root = createRoot(host)
    window.matchMedia ??= ((query: string) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.useRealTimers()
  })

  const panel = () => document.querySelector('[data-slot="info-popover-content"]')
  const trigger = () => document.querySelector<HTMLButtonElement>('[data-slot="info-popover-trigger"]')!
  const pointer = (type: string, el: Element, pointerType = "mouse") => {
    const event = new MouseEvent(type, { bubbles: type !== "pointerenter" && type !== "pointerleave" })
    Object.defineProperty(event, "pointerType", { value: pointerType })
    el.dispatchEvent(event)
  }

  it("opens on a resting mouse after the delay, not on focus, and a click pins it until Esc", async () => {
    vi.useFakeTimers()
    act(() => root.render(<InfoPopover subject="Vault">Where secrets live.</InfoPopover>))
    act(() => trigger().focus())
    expect(panel()).toBeNull()

    act(() => pointer("pointerover", trigger()))
    act(() => vi.advanceTimersByTime(499))
    expect(panel()).toBeNull()
    act(() => vi.advanceTimersByTime(1))
    expect(panel()?.textContent).toBe("Where secrets live.")
    expect(trigger().getAttribute("aria-describedby")).toBe(panel()?.id)

    act(() => pointer("pointerout", trigger()))
    act(() => vi.advanceTimersByTime(250))
    expect(panel()).toBeNull()

    act(() => trigger().click())
    expect(panel()).not.toBeNull()
    act(() => pointer("pointerout", trigger()))
    act(() => vi.advanceTimersByTime(1000))
    expect(panel()).not.toBeNull()
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    act(() => vi.advanceTimersByTime(1000))
    expect(panel()).toBeNull()
  })

  it("closes a pinned panel on a scroll outside it, and on a second click", () => {
    act(() => root.render(<InfoPopover>Explained.</InfoPopover>))
    act(() => trigger().click())
    expect(panel()).not.toBeNull()
    act(() => {
      window.dispatchEvent(new Event("scroll"))
    })
    expect(trigger().getAttribute("aria-expanded")).toBe("false")
    act(() => trigger().click())
    expect(trigger().getAttribute("aria-expanded")).toBe("true")
    act(() => trigger().click())
    expect(trigger().getAttribute("aria-expanded")).toBe("false")
  })

  it("names its panel, a dialog, after the \"?\" (p4-r1-a11y-012)", () => {
    act(() => root.render(<InfoPopover subject="Vault">Where secrets live.</InfoPopover>))
    act(() => trigger().click())
    expect(panel()?.getAttribute("aria-label")).toBe(trigger().getAttribute("aria-label"))
  })

  it("a PopoverContent with no title and no label takes its trigger's name (p4-r1-a11y-012)", () => {
    act(() =>
      root.render(
        <Popover>
          <PopoverTrigger aria-label="Session info">i</PopoverTrigger>
          <PopoverContent>Details</PopoverContent>
        </Popover>
      )
    )
    const button = document.querySelector<HTMLButtonElement>('[data-slot="popover-trigger"]')!
    act(() => button.click())
    const popup = document.querySelector('[data-slot="popover-content"]')!
    const by = popup.getAttribute("aria-labelledby")
    expect(by).toBeTruthy()
    expect(document.getElementById(by!)?.getAttribute("aria-label")).toBe("Session info")
  })

  it("a PopoverTitle still names its popup", () => {
    act(() =>
      root.render(
        <Popover>
          <PopoverTrigger aria-label="Open">i</PopoverTrigger>
          <PopoverContent>
            <PopoverTitle>Skills</PopoverTitle>
          </PopoverContent>
        </Popover>
      )
    )
    act(() => document.querySelector<HTMLButtonElement>('[data-slot="popover-trigger"]')!.click())
    const popup = document.querySelector('[data-slot="popover-content"]')!
    const title = document.querySelector('[data-slot="popover-title"]')!
    expect(popup.getAttribute("aria-labelledby")).toBe(title.id)
  })

  it("a touch does not hover it open", () => {
    vi.useFakeTimers()
    act(() => root.render(<InfoPopover>Explained.</InfoPopover>))
    act(() => pointer("pointerover", trigger(), "touch"))
    act(() => vi.advanceTimersByTime(1000))
    expect(panel()).toBeNull()
  })

  it("keeps the same trigger button mounted across open and close, renders trigger focus guards while open, and closes on Esc from the panel", async () => {
    act(() =>
      root.render(
        <div>
          <InfoPopover subject="Vault">
            <a href="#details">More</a>
          </InfoPopover>
          <button type="button" id="after">
            After
          </button>
        </div>
      )
    )
    const before = trigger()
    expect(before.getAttribute("aria-haspopup")).toBe("dialog")
    expect(before.getAttribute("aria-expanded")).toBe("false")
    expect(before.parentElement?.querySelectorAll("[data-base-ui-focus-guard]").length).toBe(0)
    act(() => before.click())
    expect(trigger()).toBe(before)
    expect(before.getAttribute("aria-expanded")).toBe("true")
    // Base UI PopoverTrigger must render trigger focus guards immediately before and after the
    // trigger (NOT only portal outside guards) so Tab from the "?" moves into the portaled panel
    // and Tab out of the panel resumes after the "?".
    const preTriggerGuard = before.previousElementSibling as HTMLElement | null
    const postTriggerGuard = before.nextElementSibling as HTMLElement | null
    expect(preTriggerGuard?.hasAttribute("data-base-ui-focus-guard")).toBe(true)
    expect(preTriggerGuard?.getAttribute("data-type")).toBeNull()
    expect(postTriggerGuard?.hasAttribute("data-base-ui-focus-guard")).toBe(true)
    expect(postTriggerGuard?.getAttribute("data-type")).toBeNull()
    // Focusing the post-trigger guard (what Tab from the "?" hits) moves focus into the panel.
    act(() => postTriggerGuard!.focus())
    expect(panel()?.contains(document.activeElement)).toBe(true)
    const link = panel()?.querySelector<HTMLAnchorElement>("a")!
    expect(link).not.toBeNull()
    act(() => link.focus())
    expect(document.activeElement).toBe(link)
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(trigger()).toBe(before)
    expect(panel()).toBeNull()
    // Where focus lands after Esc is Base UI's finalFocus (unchanged from the base component): it
    // is evaluated after the exit animation, which jsdom does not run, so it is not asserted here.
  })

  function renderHandle(props: React.ComponentProps<typeof SidebarResizeHandle>) {
    act(() =>
      root.render(
        <SidebarProvider>
          <Sidebar collapsible="offcanvas">
            <SidebarResizeHandle {...props} />
          </Sidebar>
        </SidebarProvider>
      )
    )
    return document.querySelector<HTMLElement>('[data-slot="sidebar-resize-handle"]')!
  }
  const dblclick = (el: Element) => act(() => el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })))
  const wrapperWidth = () =>
    document.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!.style.getPropertyValue("--sidebar-width")

  it("a double click on the resize handle returns to defaultWidth and commits it", () => {
    const committed = vi.fn()
    const handle = renderHandle({ defaultWidth: 256, onValueCommitted: committed })
    dblclick(handle)
    expect(committed).toHaveBeenCalledWith(256)
    expect(wrapperWidth()).toBe("256px")
    expect(handle.getAttribute("aria-valuenow")).toBe("256")
  })

  it("an action shown on hover follows the keyboard's focus, never a focus the mouse left behind", () => {
    act(() =>
      root.render(
        <SidebarProvider>
          <SidebarMenuItem>
            <SidebarMenuAction showOnHover aria-label="More" />
          </SidebarMenuItem>
        </SidebarProvider>
      )
    )
    const action = document.querySelector<HTMLElement>('[data-slot="sidebar-menu-action"]')!
    // A menu closed by a click elsewhere hands the focus back to the action that opened it: with
    // `:focus-within` the action would stay on the row after the pointer had left it.
    expect(action.className).not.toContain("focus-within")
    expect(action.classList).toContain("md:opacity-[var(--menu-item-focused,0)]")
    expect(action.closest("li")!.classList).toContain("has-[:focus-visible]:[--menu-item-focused:1]")
  })

  it("the phone's sheet takes the focus itself, so no row in it shows a tooltip as it opens", async () => {
    const width = window.innerWidth
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 })
    const mm = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
    try {
      act(() =>
        root.render(
          <SidebarProvider>
            <Sidebar>
              <button>New chat</button>
            </Sidebar>
            <SidebarTrigger />
          </SidebarProvider>
        )
      )
      await act(async () => {
        document.querySelector<HTMLButtonElement>('[data-slot="sidebar-trigger"]')!.click()
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      const sheet = document.querySelector('[data-mobile="true"]')
      expect(sheet).not.toBeNull()
      expect(document.activeElement).toBe(sheet)
    } finally {
      window.matchMedia = mm
      Object.defineProperty(window, "innerWidth", { configurable: true, value: width })
    }
  })

  it("SidebarTrigger says what it opens: a dialog sheet on a phone, expanded or not (p4-r1-a11y-018)", () => {
    const width = window.innerWidth
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 })
    const mm = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
    try {
      act(() =>
        root.render(
          <SidebarProvider>
            <Sidebar>nav</Sidebar>
            <SidebarTrigger />
          </SidebarProvider>
        )
      )
      const button = () => document.querySelector<HTMLButtonElement>('[data-slot="sidebar-trigger"]')!
      expect(button().getAttribute("aria-haspopup")).toBe("dialog")
      expect(button().getAttribute("aria-expanded")).toBe("false")
      act(() => button().click())
      expect(button().getAttribute("aria-expanded")).toBe("true")
    } finally {
      window.matchMedia = mm
      Object.defineProperty(window, "innerWidth", { configurable: true, value: width })
    }
  })

  it("with onReset, a double click calls it instead of committing a width", () => {
    const committed = vi.fn()
    const reset = vi.fn()
    const handle = renderHandle({ onReset: reset, onValueCommitted: committed })
    dblclick(handle)
    expect(reset).toHaveBeenCalledOnce()
    expect(committed).not.toHaveBeenCalled()
  })
})

describe("AppShellSkipLink", () => {
  it("moves focus to the main column without touching the address", async () => {
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    await act(async () =>
      root.render(
        <>
          <AppShellSkipLink target="page-main" />
          <button>sidebar</button>
          <main id="page-main" tabIndex={-1}>
            page
          </main>
        </>
      )
    )
    const before = location.hash
    act(() => host.querySelector<HTMLAnchorElement>("a")!.click())
    expect(document.activeElement?.id).toBe("page-main")
    expect(location.hash).toBe(before)
    act(() => root.unmount())
    host.remove()
  })
})

describe("MotionItem fadeIn", () => {
  const row = (fadeIn?: boolean) =>
    renderToStaticMarkup(
      <MotionList initial>
        <MotionItem fadeIn={fadeIn}>Row</MotionItem>
      </MotionList>,
    )

  it("starts a new row invisible, and one that takes a place already shown visible", () => {
    expect(row()).toContain("opacity:0")
    expect(row(false)).not.toContain("opacity:0")
  })
})

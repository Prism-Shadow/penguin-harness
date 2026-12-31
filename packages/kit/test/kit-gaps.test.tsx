// @vitest-environment jsdom
// What the help beside a label, the title bar and the sidebar's edge say and take: InfoPopover,
// FieldLabel `info` and `optional`, TitleBar `reserveControls`, TitleBarControls `platform`,
// SidebarResizeHandle reset, Fold.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AppShellSkipLink } from "../src/components/app-shell"
import { Field, FieldLabel } from "../src/components/field"
import { InfoPopover } from "../src/components/info-popover"
import {
  Sidebar,
  SidebarProvider,
  SidebarTrigger,
} from "../src/components/sidebar"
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

  it("names its panel, a dialog, after the \"?\"", () => {
    act(() => root.render(<InfoPopover subject="Vault">Where secrets live.</InfoPopover>))
    act(() => trigger().click())
    expect(panel()?.getAttribute("aria-label")).toBe(trigger().getAttribute("aria-label"))
  })

  it("SidebarTrigger says what it opens: a dialog sheet on a phone, expanded or not", () => {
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

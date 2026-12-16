// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import * as React from "react"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it } from "vitest"

import { buttonVariants } from "../src/components/button"
import { DialogBody } from "../src/components/dialog"
import {
  ModelSelectorBadges,
  ModelSelectorItemId,
  ModelSelectorName,
} from "../src/components/model-selector"
import { POPUP_COLLISION_PADDING, PopupAnchorProvider, PopupAnchorReset, usePopupPlacement } from "../src/components/popover"

// jsdom lays nothing out: these pin the recipes and the measurements behind the d4 K3 fixes
// (measured with Playwright in .review/d4/fix/K3.md).
const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8")
const css = read("../src/styles/style-penguin.css")
const base = read("../src/styles/base.css")

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const descriptors = {
  scrollHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight"),
  clientHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight"),
}
const matchMedia = window.matchMedia

afterEach(() => {
  for (const [key, d] of Object.entries(descriptors)) if (d) Object.defineProperty(HTMLElement.prototype, key, d)
  window.matchMedia = matchMedia
  document.body.innerHTML = ""
})

function mountBody(scroll: number, client: number) {
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => scroll })
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => client })
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  act(() => root.render(<DialogBody style={{ paddingBottom: "4px" }}>rows</DialogBody>))
  const body = host.querySelector<HTMLElement>("[data-slot=dialog-body]")!
  return { body, unmount: () => act(() => root.unmount()) }
}

describe("DialogBody overflow threshold (d4 K3-01, regression of d3 K3-04)", () => {
  it("does not count an overflow within its end padding: no fade, no tab stop", () => {
    // Edit scheduled task: scrollHeight 700, clientHeight 697, py-1 (4.48px in the app).
    const { body, unmount } = mountBody(700, 697)
    expect(body.hasAttribute("data-overflowing")).toBe(false)
    expect(body.getAttribute("tabindex")).toBeNull()
    expect(body.getAttribute("role")).toBeNull()
    unmount()
  })

  it("keeps a real overflow scrolling: marked, a tab stop and a region", () => {
    const { body, unmount } = mountBody(531, 416)
    expect(body.hasAttribute("data-overflowing")).toBe(true)
    expect(body.getAttribute("tabindex")).toBe("0")
    expect(body.getAttribute("role")).toBe("region")
    unmount()
  })

  it("draws no mask while not overflowing, and keeps base.css's clamped reveal (d3 K3-04)", () => {
    expect(css).toMatch(/\.pk-dialog-body:not\(\[data-overflowing\]\) \{\s*-webkit-mask-image: none;\s*mask-image: none;/)
    // A 34px overflow (FloatingPanel) still shows the full end fade at rest.
    expect(base).toContain("min(var(--scroll-fade-reveal, calc(var(--spacing) * 24)), 100%)")
  })
})

describe("Dialog title leading (d4 K3-02)", () => {
  it("sets the title on 24px lines, as AlertDialog and Sheet, with the close X on its first line", () => {
    expect(css).toMatch(/\.pk-dialog-title \{\s*@apply [^;]*\bleading-normal\b/)
    expect(css).not.toMatch(/\.pk-dialog-title \{\s*@apply [^;]*\bleading-none\b/)
    expect(css).toContain("--pk-dialog-close-y: calc(var(--text-base) * var(--leading-normal) / 2 - var(--spacing) * 3.5)")
  })
})

describe("Field dims with its own disabled control (d4 K3-03)", () => {
  it("dims the label and content of a field whose direct control is disabled, once", () => {
    const rule = css.slice(css.indexOf('.pk-field:not([data-disabled="true"]):has('))
    expect(rule.slice(0, 400)).toContain('> :is([data-slot="checkbox"], [data-slot="switch"], [data-slot="radio-group-item"])[data-disabled]')
    expect(rule.slice(0, 600)).toMatch(/> :is\(\[data-slot="field-label"\], \[data-slot="field-label-row"\], \[data-slot="field-content"\]\) \{\s*opacity: 0\.5;/)
  })
})

describe("Composer popups share the composer's footprint on a phone (d4 K3-04, DG)", () => {
  function Probe({ onPosition }: { onPosition: (p: ReturnType<typeof usePopupPlacement>) => void }) {
    onPosition(usePopupPlacement({ side: "bottom", align: "center" }))
    return null
  }

  function placeAt(narrow: boolean, provide: boolean, reset = false) {
    window.matchMedia = ((query: string) => ({
      matches: narrow,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
    let position!: ReturnType<typeof usePopupPlacement>
    const anchor = { current: document.createElement("div") }
    const probe = <Probe onPosition={(p) => (position = p)} />
    const inner = reset ? <PopupAnchorReset>{probe}</PopupAnchorReset> : probe
    const host = document.createElement("div")
    const root = createRoot(host)
    act(() => root.render(provide ? <PopupAnchorProvider anchor={anchor}>{inner}</PopupAnchorProvider> : inner))
    act(() => root.unmount())
    return { position, anchor }
  }

  it("keeps a 16px collision padding and the trigger anchor everywhere else", () => {
    expect(POPUP_COLLISION_PADDING).toBe(16)
    const { position } = placeAt(true, false)
    expect(position.anchor).toBeUndefined()
    expect(position.collisionPadding).toBe(16)
    expect(position.placement).toEqual({ side: "bottom", align: "center" })
    expect(placeAt(false, true).position.footprint).toBeUndefined()
  })

  it("below sm, inside the provider, anchors to its element on its inline edges", () => {
    const { position, anchor } = placeAt(true, true)
    expect(position.anchor).toBe(anchor)
    expect(position.footprint).toBe("")
    expect(position.placement).toEqual({ side: "top", align: "start", alignOffset: 0 })
    expect(position.collisionPadding).toEqual({ top: 16, bottom: 16, left: 0, right: 0 })
  })

  it("does not reach a popup opened from inside a popup (a submenu)", () => {
    expect(placeAt(true, true, true).position.anchor).toBeUndefined()
  })

  it("sizes a footprint popup to the anchor whatever width its call site gives", () => {
    expect(css).toMatch(/\)\[data-anchor-footprint\] \{\s*width: var\(--anchor-width\) !important;/)
  })
})

describe("Composer toolbar order of giving way (d4 K3-05)", () => {
  it("keeps the model name down to 30.5rem (d5 K2-01, moved from 30rem by d7 K2) while the selects and context collapse at 45rem", () => {
    expect(css).toMatch(/\.pk-model-selector-trigger:has\(\.pk-model-selector-logo\) :is\(\.pk-model-selector-name, \.pk-model-selector-caret\) \{\s*@apply motion-fit @max-\[30\.5rem\]\/prompt-input:hidden @max-\[30\.5rem\]\/prompt-input:absolute @max-\[30\.5rem\]\/prompt-input:start-\[calc\(50%\+--spacing\(3\)\)\] @max-\[30\.5rem\]\/prompt-input:opacity-0;/)
    expect(css).toMatch(/\.pk-model-selector-trigger:has\(\.pk-model-selector-logo\) \{\s*@apply @max-\[30\.5rem\]\/prompt-input:w-8 @max-\[30\.5rem\]\/prompt-input:px-0 @max-\[30\.5rem\]\/prompt-input:relative @max-\[30\.5rem\]\/prompt-input:overflow-clip;/)
    expect(css).toMatch(/> \.pk-select-trigger-icon \{\s*@apply motion-fit @max-\[45rem\]\/prompt-input:hidden @max-\[45rem\]\/prompt-input:absolute @max-\[45rem\]\/prompt-input:start-\[calc\(50%\+--spacing\(3\)\)\] @max-\[45rem\]\/prompt-input:opacity-0;/)
    // d3 W1-05: the pill may still shrink (its name truncates) before it becomes a square.
    expect(css).toMatch(/\.pk-prompt-input-footer \.pk-model-selector-trigger \{\s*@apply shrink!;/)
  })
})

describe("Model option row on one line (d4 K3-06)", () => {
  // d7 K1-02: the name never wraps; it keeps its width (it yields only after the badges) and
  // ends with an ellipsis as a last resort; the badges collapse from the end.
  it("keeps a wrap name whole and lets the id give way first, then the badges", () => {
    const html = renderToStaticMarkup(
      <>
        <ModelSelectorName wrap>DeepSeek V4.1 Flash</ModelSelectorName>
        <ModelSelectorItemId>deepseek-flash</ModelSelectorItemId>
        <ModelSelectorBadges>x</ModelSelectorBadges>
        <ModelSelectorName>Truncated</ModelSelectorName>
      </>
    )
    const [wrapName, idBox, badges, plain] = [...html.matchAll(/class="([^"]+)"/g)].map((m) => m[1]!.split(" "))
    expect(wrapName).toContain("shrink-[0.01]")
    expect(wrapName).not.toContain("wrap-break-word")
    // d5 K2-04: the box flexes; its text truncates inside and hides below about 3 characters.
    expect(idBox).toEqual(expect.arrayContaining(["pk-model-selector-item-id", "min-w-0", "flex-[1_1_0]"]))
    expect(css).toMatch(/\.pk-model-selector-item-id \{\s*@apply @container\/model-id /)
    expect(css).toMatch(/\.pk-model-selector-item-id > span \{\s*@apply block truncate @max-\[1\.75rem\]\/model-id:hidden;/)
    expect(badges).not.toContain("shrink-0")
    expect(plain).toContain("truncate")
    expect(css).toMatch(/\.pk-model-selector-badges \{\s*@apply gap-1 flex-wrap h-5 overflow-hidden shrink-\[100\];/)
    // d3 K2-07: every option keeps the control pitch.
    expect(css).toMatch(/\.pk-model-selector-item \{\s*@apply min-h-8;/)
  })
})

describe("One trigger surface for pickers in a form (d4 K3-07)", () => {
  it("gives the outline model trigger and the field button the SelectTrigger's fill", () => {
    expect(css).toMatch(/\.pk-model-selector-trigger:is\(\[data-variant="outline"\], \[data-variant="field"\]\) \{\s*@apply [^;]*\bbg-transparent\b[^;]*\bdark:bg-input-fill\/30\b/)
    expect(css).toMatch(/\.pk-button-variant-field \{\s*@apply border-input bg-transparent [^;]*dark:bg-input-fill\/30 dark:hover:bg-input-fill\/50/)
    expect(buttonVariants({ variant: "field" })).toContain("pk-button-variant-field")
  })
})

void React

// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import { DialogFooter } from "../src/components/dialog"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const css = readFileSync(join(import.meta.dirname, "../src/styles/style-penguin.css"), "utf8")

/** What a recipe applies, without its comments. */
const recipe = (selector: string) => {
  const at = css.indexOf(`  ${selector} {`)
  expect(at, selector).toBeGreaterThan(-1)
  return css.slice(at, css.indexOf("}", at))
}

describe("a dialog is one surface (owner 2026-12-24)", () => {
  it("has no band and no rule at a footer", () => {
    for (const footer of [
      ".pk-dialog-footer,\n  .pk-alert-dialog-footer",
      ".pk-sheet-footer",
      ".pk-drawer-footer-base",
      ".pk-floating-panel-footer",
    ])
      expect(recipe(footer)).not.toMatch(/border-t|bg-muted/)
  })

  it("gives every stacked button the height of a finger on a phone", () => {
    expect(css).toMatch(
      /:is\(\.pk-dialog-footer, \.pk-alert-dialog-footer\) > \.pk-button \{\s*@apply max-sm:min-h-10;/
    )
  })

  it("cuts a scrolling body at a line that is there only while something is hidden, and fades no words", () => {
    const body = recipe(":is(.pk-dialog-body, .pk-drawer-body, .pk-sheet-body, .pk-floating-panel-body)")
    expect(body).toContain("var(--_sf-t, 0)")
    expect(body).toContain("var(--_sf-b, 0)")
    expect(body).not.toContain("scroll-fade")
  })
})

describe("a footer's buttons stand on one line or are all stacked", () => {
  let look: () => void = () => undefined
  afterEach(() => vi.unstubAllGlobals())

  it("stacks when the last one wraps, and goes back when it fits", () => {
    class Observer {
      static toString = () => "function ResizeObserver() { [native code] }"
      constructor(callback: () => void) {
        look = callback
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", Observer)
    const host = document.body.appendChild(document.createElement("div"))
    const root = createRoot(host)
    act(() => root.render(<DialogFooter><button>Cancel</button><button>Save</button></DialogFooter>))
    const footer = host.querySelector<HTMLElement>("[data-slot=dialog-footer]")!
    const [first, last] = Array.from(footer.children) as HTMLElement[]
    const box = (el: HTMLElement, top: number) => {
      Object.defineProperty(el, "offsetTop", { value: top, configurable: true })
      Object.defineProperty(el, "offsetHeight", { value: 32, configurable: true })
    }
    box(first!, 0)
    box(last!, 40)
    look()
    expect(footer.hasAttribute("data-stacked")).toBe(true)
    box(last!, 0)
    look()
    expect(footer.hasAttribute("data-stacked")).toBe(false)
    act(() => root.unmount())
  })

  it("asks again when a label changes, which moves no size in a stack", async () => {
    vi.stubGlobal("ResizeObserver", class {
      static toString = () => "function ResizeObserver() { [native code] }"
      observe() {}
      disconnect() {}
    })
    const host = document.body.appendChild(document.createElement("div"))
    const root = createRoot(host)
    const draw = (label: string) =>
      act(async () => root.render(<DialogFooter><button>Cancel</button><button>{label}</button></DialogFooter>))
    await draw("Compact the whole conversation, then switch")
    const footer = host.querySelector<HTMLElement>("[data-slot=dialog-footer]")!
    const last = footer.lastElementChild as HTMLElement
    Object.defineProperty(footer.firstElementChild!, "offsetHeight", { value: 32, configurable: true })
    Object.defineProperty(last, "offsetTop", { value: 40, configurable: true })
    await draw("Compact everything, then switch")
    expect(footer.hasAttribute("data-stacked")).toBe(true)
    Object.defineProperty(last, "offsetTop", { value: 0, configurable: true })
    await draw("Save")
    expect(footer.hasAttribute("data-stacked")).toBe(false)
    act(() => root.unmount())
  })
})

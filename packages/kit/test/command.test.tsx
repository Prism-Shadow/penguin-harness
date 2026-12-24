// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "../src/components/command"

// R5-api-001: CommandEmpty's children used to be copied, as React nodes, into the root's sr-only
// status region. A button in the empty state ("Create …") then existed twice: a second, invisible
// tab stop with the same id. The region must hold the empty state's text only.

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView ??= () => {}
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function render(node: React.ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

function status(el: HTMLElement) {
  return el.querySelector<HTMLElement>('[data-slot="command-status"]')!
}

describe("CommandEmpty", () => {
  it("announces its text, not a copy of its nodes", () => {
    const el = render(
      <Command>
        <CommandInput placeholder="Search" />
        <CommandList>
          <CommandEmpty>
            No results. <button id="create-btn">Create</button>
          </CommandEmpty>
        </CommandList>
      </Command>
    )
    expect(el.querySelectorAll("#create-btn")).toHaveLength(1)
    expect(status(el).querySelector("button, a, input, [tabindex]")).toBeNull()
    expect(status(el).childElementCount).toBe(0)
    expect(status(el).textContent).toBe("No results. Create")
  })

  it("clears the region while items match and fills it when none do", () => {
    const el = render(
      <Command>
        <CommandInput placeholder="Search" />
        <CommandList>
          <CommandEmpty>No results found.</CommandEmpty>
          <CommandItem>Calendar</CommandItem>
        </CommandList>
      </Command>
    )
    expect(status(el).textContent).toBe("")
    const input = el.querySelector("input")!
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
      set.call(input, "zzz")
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(el.querySelector('[data-slot="command-empty"]')).not.toBeNull()
    expect(status(el).textContent).toBe("No results found.")
  })
})

// V3R1-ca: cmdk scrolls the first item into view when it selects it on mount. With
// `block: "nearest"` that scrolled the page down to any command menu below the fold.
describe("Command scrolling", () => {
  it("does not scroll on mount, and scrolls once focus is inside", () => {
    const calls: Element[] = []
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      calls.push(this)
    }
    try {
      render(
        <Command>
          <CommandInput />
          <CommandList>
            <CommandItem>First</CommandItem>
            <CommandItem>Second</CommandItem>
          </CommandList>
        </Command>
      )
      act(() => {})
      expect(calls).toEqual([])
      const input = host!.querySelector("input")!
      act(() => input.focus())
      act(() => {
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
      })
      expect(calls.length).toBeGreaterThan(0)
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })
})

// P4-parity-a-003: the sr-only title used to sit outside DialogContent, so every closed
// CommandDialog left a phantom heading and description in the page for screen readers.
describe("CommandDialog", () => {
  function palette(open: boolean) {
    return (
      <CommandDialog open={open} title="Choose agent" description="Type to search">
        <CommandInput />
        <CommandList>
          <CommandItem>First</CommandItem>
        </CommandList>
      </CommandDialog>
    )
  }

  it("renders no heading while closed", () => {
    render(palette(false))
    expect(document.body.querySelector("h2")).toBeNull()
    expect(document.body.textContent).not.toContain("Choose agent")
  })

  it("names the dialog by its title while open", () => {
    render(palette(true))
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    const title = document.getElementById(dialog.getAttribute("aria-labelledby")!)
    expect(title?.textContent).toBe("Choose agent")
    expect(dialog.contains(title)).toBe(true)
  })

  // A utility that places the plain dialog would win over the sheet that places the search one.
  it("pins a search overlay near the top, and leaves room at its sides", () => {
    render(
      <CommandDialog open variant="search">
        <CommandInput />
      </CommandDialog>
    )
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.dataset.placement).toBe("top")
    expect(dialog.classList).not.toContain("top-1/3")
    expect(dialog.classList).toContain("w-[calc(100%-2rem)]")
  })
})

describe("scrolling to the lit item", () => {
  it("follows keys pressed in the menu or in its message box, and nothing else", () => {
    const seen = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {})
    const list = (
      <Command>
        <CommandInput placeholder="Search" />
        <CommandList>
          <CommandItem>One</CommandItem>
        </CommandList>
      </Command>
    )
    const el = render(
      <>
        <button type="button">Elsewhere</button>
        {list}
        <form data-slot="prompt-input">
          {list}
          <textarea />
        </form>
      </>
    )
    const [alone, inBox] = el.querySelectorAll<HTMLElement>('[data-slot="command-item"]')
    const scrolls = (item: HTMLElement, focus: string) => {
      el.querySelector<HTMLElement>(focus)!.focus()
      seen.mockClear()
      item.scrollIntoView({ block: "nearest" })
      return seen.mock.calls.length > 0
    }
    expect(scrolls(alone, "button")).toBe(false)
    expect(scrolls(alone, "input")).toBe(true)
    expect(scrolls(alone, "textarea")).toBe(false)
    expect(scrolls(inBox, "button")).toBe(false)
    expect(scrolls(inBox, "textarea")).toBe(true)
    seen.mockRestore()
  })
})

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

  it("names the dialog by its title while open", () => {
    render(palette(true))
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    const title = document.getElementById(dialog.getAttribute("aria-labelledby")!)
    expect(title?.textContent).toBe("Choose agent")
    expect(dialog.contains(title)).toBe(true)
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

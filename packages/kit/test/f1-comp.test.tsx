// @vitest-environment jsdom
// Behaviour fixes from review round f1 (keyboard, focus, ARIA, controlled state).
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { Dock, DockTab, DockTabList } from "../src/components/dock"
import { FindBar, FindBarCount, FindBarInput } from "../src/components/find-bar"
import { Markdown } from "../src/components/markdown"
import { TagInput } from "../src/components/tag-input"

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

const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }))
  })
const frame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))

describe("TagInput keyboard (F1-a11y-003)", () => {
  it("reaches any tag with ArrowLeft, removes it with Delete and announces it", () => {
    const el = render(<TagInput defaultValue={["frontend", "kit"]} />)
    const input = el.querySelector<HTMLInputElement>("[data-slot=tag-input-input]")!
    act(() => input.focus())
    key(input, "ArrowLeft")
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove kit")
    key(document.activeElement!, "ArrowLeft")
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove frontend")
    key(document.activeElement!, "Delete")
    const tags = [...el.querySelectorAll("[data-slot=tag-input-item]")].map((t) => t.textContent)
    expect(tags).toEqual(["kit"])
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove kit")
    expect(el.querySelector("[role=status]")?.textContent).toBe("Removed frontend")
    key(document.activeElement!, "ArrowRight")
    expect(document.activeElement).toBe(input)
  })
})

describe("Dock (F1-a11y-009, F1-edge-002)", () => {
  it("moves focus to the next tab after Delete closes the focused one", async () => {
    function Demo() {
      const [tabs, setTabs] = React.useState(["Terminal", "README.md", "Preview"])
      return (
        <Dock defaultValue="Terminal">
          <DockTabList>
            {tabs.map((t) => (
              <DockTab key={t} value={t} onClose={() => setTabs((all) => all.filter((x) => x !== t))}>
                <svg />
                {t}
              </DockTab>
            ))}
          </DockTabList>
        </Dock>
      )
    }
    const el = render(<Demo />)
    const tab = [...el.querySelectorAll<HTMLElement>("[role=tab]")][1]!
    expect(tab.title).toBe("README.md")
    const close = el.querySelectorAll("[data-slot=dock-tab-close]")[1]!
    expect(close.getAttribute("aria-label")).toBe("Close README.md")
    expect(close.getAttribute("aria-hidden")).toBe("true")
    act(() => tab.focus())
    key(tab, "Delete")
    await frame()
    expect(document.activeElement?.textContent).toBe("Preview")
  })
})

describe("FindBar (F1-a11y-015, F1-a11y-024)", () => {
  it("says that nothing was found only once the search is over", async () => {
    const said = async (count: number, searching: boolean) => {
      const el = await render(
        <FindBar query="word" index={count - 1} count={count} searching={searching}>
          <FindBarCount />
        </FindBar>
      )
      const box = el.querySelector("[data-slot=find-bar-count]")!
      return [box.textContent, box.hasAttribute("data-empty"), box.hasAttribute("data-idle")]
    }
    expect(await said(0, true)).toEqual(["", false, false])
    expect(await said(1, true)).toEqual(["1/11 of 1", false, false])
    expect(await said(0, false)).toEqual(["No resultsNo results", true, false])
  })

  it("is a named search region and returns focus to finalFocus on Escape", async () => {
    function Demo() {
      const [open, setOpen] = React.useState(true)
      const opener = React.useRef<HTMLButtonElement>(null)
      return (
        <>
          <button ref={opener}>Find</button>
          {open && (
            <FindBar query="" index={-1} count={0} onClose={() => setOpen(false)} finalFocus={opener}>
              <FindBarInput />
            </FindBar>
          )}
        </>
      )
    }
    const el = render(<Demo />)
    expect(el.querySelector("[role=search]")?.getAttribute("aria-label")).toBe("Find")
    const input = el.querySelector<HTMLInputElement>("input")!
    act(() => input.focus())
    key(input, "Escape")
    await frame()
    expect(el.querySelector("[role=search]")).toBeNull()
    expect(document.activeElement?.textContent).toBe("Find")
  })
})

describe("Markdown task lists (F1-a11y-020)", () => {
  it("hides the checkbox and says the state in words", () => {
    const el = render(<Markdown>{"- [x] Ship it\n- [ ] Write the notes"}</Markdown>)
    // A drawn box in the Checkbox look, not the browser's disabled control (d2 K3-02).
    expect(el.querySelectorAll("input[type=checkbox]").length).toBe(0)
    const boxes = el.querySelectorAll("[data-slot=markdown-task-box]")
    expect(boxes.length).toBe(2)
    for (const box of boxes) expect(box.getAttribute("aria-hidden")).toBe("true")
    expect([...boxes].map((box) => box.hasAttribute("data-checked"))).toEqual([true, false])
    const items = [...el.querySelectorAll("li")].map((li) => li.textContent?.trim())
    expect(items[0]).toMatch(/^Done: Ship it/)
    expect(items[1]).toMatch(/^To do: Write the notes/)
  })
})

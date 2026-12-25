// @vitest-environment jsdom
// Behaviour fixes from review round f1 (keyboard, focus, ARIA, controlled state).
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { Changes, ChangesItem, ChangesList, ChangesPath } from "../src/components/changes"
import { ClampedText, ClampedTextContent } from "../src/components/clamped-text"
import { ColorPicker, ColorPickerTrigger } from "../src/components/color-picker"
import { Dock, DockTab, DockTabList } from "../src/components/dock"
import { FindBar, FindBarCount, FindBarInput } from "../src/components/find-bar"
import { HotkeyInput } from "../src/components/hotkey-input"
import { Diff, DiffContent } from "../src/components/diff"
import { HtmlPreview, HtmlPreviewContent } from "../src/components/html-preview"
import { KitProvider } from "../src/components/kit-provider"
import { Markdown } from "../src/components/markdown"
import { NumberInput, NumberInputDecrement, NumberInputGroup, NumberInputIncrement, NumberInputInput } from "../src/components/number-input"
import { Rating } from "../src/components/rating"
import { TagInput } from "../src/components/tag-input"
import { TitleBar } from "../src/components/title-bar"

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

describe("HotkeyInput (F1-a11y-015)", () => {
  it("stops recording on Escape and keeps focus", () => {
    const el = render(<HotkeyInput aria-label="Shortcut" />)
    const box = el.querySelector<HTMLButtonElement>("[data-slot=hotkey-input-control]")!
    act(() => box.focus())
    expect(el.querySelector("[data-recording]")).not.toBeNull()
    key(box, "Escape")
    expect(document.activeElement).toBe(box)
    expect(el.querySelector("[data-recording]")).toBeNull()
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

describe("NumberInput (F1-a11y-013, F1-a11y-027)", () => {
  it("points the buttons at the consumer's input id", () => {
    const el = render(
      <NumberInput defaultValue={5}>
        <NumberInputGroup>
          <NumberInputDecrement />
          <NumberInputInput id="max-turns" />
          <NumberInputIncrement />
        </NumberInputGroup>
      </NumberInput>
    )
    for (const b of el.querySelectorAll("button")) expect(b.getAttribute("aria-controls")).toBe("max-turns")
  })
  it("steps by largeStep on PageUp and PageDown", () => {
    const el = render(<NumberInput aria-label="Turns" defaultValue={5} largeStep={10} />)
    const input = el.querySelector<HTMLInputElement>("input")!
    act(() => input.focus())
    key(input, "PageUp")
    expect(input.value).toBe("15")
    key(input, "PageDown")
    key(input, "PageDown")
    expect(input.value).toBe("-5")
  })
  it("follows a value that starts undefined and is set and cleared from outside", () => {
    let set!: (value: number | undefined) => void
    function Price() {
      const [price, setPrice] = React.useState<number | undefined>(undefined)
      set = setPrice
      return <NumberInput aria-label="Price" value={price} onValueChange={(value) => setPrice(value ?? undefined)} />
    }
    const input = render(<Price />).querySelector<HTMLInputElement>("input")!
    expect(input.value).toBe("")
    act(() => set(68.5))
    expect(input.value).toBe("68.5")
    act(() => set(undefined))
    expect(input.value).toBe("")
    act(() => set(1280))
    expect(input.value).toBe("1,280")
  })
})

describe("Rating (F1-a11y-027)", () => {
  it("jumps to the first and last star with Home and End", () => {
    let value = 0
    const el = render(<Rating defaultValue={2} onValueChange={(v) => (value = v)} />)
    const group = el.querySelector("[data-slot=rating]")!
    key(group, "End")
    expect(value).toBe(5)
    key(group, "Home")
    expect(value).toBe(1)
  })
})

describe("Changes (F1-a11y-014)", () => {
  it("keeps every row a listitem, buttons and folded rows included", () => {
    const el = render(
      <Changes>
        <ChangesList foldAt={1} defaultOpen>
          {["a.ts", "b.ts", "c.ts"].map((f) => (
            <ChangesItem key={f} render={<button />}>
              <ChangesPath path={f} />
            </ChangesItem>
          ))}
        </ChangesList>
      </Changes>
    )
    const list = el.querySelector("[role=list]")!
    const owned = (node: Element): Element[] =>
      [...node.children].flatMap((c) => (["presentation", "none"].includes(c.getAttribute("role") ?? "") ? owned(c) : [c]))
    const items = owned(list)
    expect(items.map((c) => c.getAttribute("role"))).toEqual(["listitem", "listitem", "listitem"])
    expect(list.contains(el.querySelector("[data-slot=changes-toggle]"))).toBe(false)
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

describe("ClampedText (F1-api-011)", () => {
  it("takes open / onOpenChange and stays controlled", () => {
    const html = renderToStaticMarkup(
      <ClampedText open>
        <ClampedTextContent>Text</ClampedTextContent>
      </ClampedText>
    )
    expect(html).toContain("data-open")
    expect(html).toContain("self-stretch")
  })
})

describe("ColorPicker trigger name (F1-a11y-008)", () => {
  it("starts its name with the hex it shows", () => {
    const html = renderToStaticMarkup(
      <ColorPicker defaultValue="#3b82f6">
        <ColorPickerTrigger aria-label="Label colour" />
      </ColorPicker>
    )
    expect(html).toContain('aria-label="#3b82f6, Label colour"')
  })
})

describe("HtmlPreview srcdoc (F1-a11y-026)", () => {
  it("gives the page a lang and a title when it has none, and keeps the author's", () => {
    const zh = renderToStaticMarkup(
      <KitProvider locale="zh">
        <HtmlPreview>
          <HtmlPreviewContent title="Report">{"<p>hi</p>"}</HtmlPreviewContent>
        </HtmlPreview>
      </KitProvider>
    )
    expect(zh).toContain("&lt;html lang=&quot;zh&quot;&gt;&lt;title&gt;Report&lt;/title&gt;&lt;p&gt;hi")
    const own = renderToStaticMarkup(
      <HtmlPreview>
        <HtmlPreviewContent>{'<!doctype html><html lang="fr"><head><title>Mine</title></head></html>'}</HtmlPreviewContent>
      </HtmlPreview>
    )
    expect(own).toContain("lang=&quot;fr&quot;")
    expect(own).not.toContain("lang=&quot;en&quot;")
    expect(own.match(/&lt;title&gt;/g)?.length).toBe(1)
  })

  it("starts the page in the app's colour scheme, at zero specificity (F1-vis-comp-003)", () => {
    document.documentElement.classList.add("dark")
    try {
      render(
        <HtmlPreview>
          <HtmlPreviewContent>{"<html><head><style>body{color:red}</style></head></html>"}</HtmlPreviewContent>
        </HtmlPreview>
      )
      const doc = host!.querySelector("iframe")!.getAttribute("srcdoc")!
      expect(doc).toMatch(/<head><title>[^<]*<\/title><style>:where\(html\)\{color-scheme:dark;/)
      // The page's own style comes after the defaults.
      expect(doc.indexOf("color-scheme:dark")).toBeLessThan(doc.indexOf("body{color:red}"))
    } finally {
      document.documentElement.classList.remove("dark")
    }
  })
})

describe("TitleBar (F1-a11y-024)", () => {
  it("is not a banner landmark", () => {
    const html = renderToStaticMarkup(<TitleBar />)
    expect(html.startsWith("<div")).toBe(true)
  })
})

describe("Diff word marks (F1-vis-comp-013)", () => {
  it("marks a changed run of several words as one mark", () => {
    render(
      <Diff before={"function canRun(tool: string) {}\n"} after={"function canRun(tool: keyof typeof approvals) {}\n"}>
        <DiffContent />
      </Diff>
    )
    const marks = [...host!.querySelectorAll("[data-slot=diff-word]")].map((m) => m.textContent)
    expect(marks).toContain("keyof typeof approvals")
    expect(marks).not.toContain("keyof")
  })
})

// At 390 the split view wrapped `var(--muted-foreground)` every few characters; each side now keeps
// a minimum width and the pair scrolls sideways in a narrow container (V3R5-ca 390 pass).
describe("DiffContent split view", () => {
  it("gives each side a minimum width so narrow containers scroll", () => {
    const html = renderToStaticMarkup(
      <Diff before={"a\n"} after={"b\n"}>
        <DiffContent view="split" />
      </Diff>
    )
    expect(html).toContain("minmax(14rem,1fr)")
    expect(html).not.toContain("minmax(0,1fr)_auto_auto")
  })
})

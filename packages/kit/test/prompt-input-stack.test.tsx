// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import path from "node:path"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  PromptInput,
  PromptInputBody,
  PromptInputDock,
  PromptInputExtras,
  PromptInputFooter,
  PromptInputPills,
  PromptInputStack,
  PromptInputSubmit,
  PromptInputTextarea,
} from "../src/components/prompt-input"

// The floating composer (DESIGN.md §Elevation, §Shape, §Motion): capsules over the raised card,
// and a resting bar that folds the pills and the toolbar's extras away.

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const css = readFileSync(path.resolve(__dirname, "../src/styles/style-penguin.css"), "utf8")

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function Composer({ collapsed }: { collapsed: boolean }) {
  return (
    <PromptInputStack collapsed={collapsed}>
      <PromptInputPills>
        <span>docs-site</span>
      </PromptInputPills>
      <PromptInput variant="raised" onSubmit={() => {}}>
        <PromptInputBody>
          <PromptInputTextarea />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputExtras>
            <button type="button">Model</button>
          </PromptInputExtras>
          <PromptInputSubmit />
        </PromptInputFooter>
      </PromptInput>
    </PromptInputStack>
  )
}

function render(collapsed: boolean) {
  if (!host) {
    host = document.createElement("div")
    document.body.append(host)
    root = createRoot(host)
  }
  act(() => root!.render(<Composer collapsed={collapsed} />))
  return host
}

describe("the floating composer", () => {
  it("draws the pills over the raised card while open", () => {
    const el = render(false)
    expect(el.querySelector('[data-slot="prompt-input-pills"]')?.textContent).toBe("docs-site")
    expect(el.querySelector('[data-slot="prompt-input"]')?.getAttribute("data-variant")).toBe("raised")
    expect(el.querySelector('[data-slot="prompt-input"]')?.hasAttribute("data-collapsed")).toBe(false)
  })

  it("rests as a bar: the form is marked and the pills are out of sight and reach", () => {
    render(false)
    const el = render(true)
    expect(el.querySelector('[data-slot="prompt-input"]')?.hasAttribute("data-collapsed")).toBe(true)
    // The pills stay mounted, so folding and opening render nothing; CSS takes them out of the layout.
    expect(el.querySelector('[data-slot="prompt-input-stack"]')?.hasAttribute("data-resting")).toBe(true)
    expect(css).toMatch(
      /\.pk-prompt-input-stack\[data-resting\] :is\(\.pk-prompt-input-pills-frame, \.pk-prompt-input-extras\) \{[^}]*position: absolute;[^}]*visibility: hidden;/,
    )
    // The text and the controls stay mounted: what was typed and picked survives the rest.
    expect(el.querySelector("textarea")).not.toBeNull()
    expect(el.querySelector('[data-slot="prompt-input-extras"] button')).not.toBeNull()
  })

  it("mounts collapsed without animating and opens again", () => {
    const el = render(true)
    expect(el.querySelector('[data-slot="prompt-input"]')?.hasAttribute("data-collapsed")).toBe(true)
    render(false)
    expect(el.querySelector('[data-slot="prompt-input"]')?.hasAttribute("data-collapsed")).toBe(false)
    expect(el.querySelector('[data-slot="prompt-input-stack"]')?.hasAttribute("data-resting")).toBe(false)
  })

  it("marks the room a dock stands in, and measures the open composer's rise over its bar", () => {
    const observer = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    // jsdom lays nothing out: the stack is 120px open and 50px at rest.
    const rect = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function () {
      const stack = this.dataset.slot === "prompt-input-stack"
      return new DOMRect(0, 0, 100, stack ? (this.hasAttribute("data-resting") ? 50 : 120) : 0)
    }
    try {
      host = document.createElement("div")
      document.body.append(host)
      root = createRoot(host)
      const draw = (collapsed: boolean) =>
        act(() =>
          root!.render(
            <div data-prompt-input-room="">
              <PromptInputDock>
                <Composer collapsed={collapsed} />
              </PromptInputDock>
            </div>,
          ),
        )
      draw(false)
      const room = host.querySelector<HTMLElement>("[data-prompt-input-room]")!
      const dock = host.querySelector('[data-slot="prompt-input-dock"]')!
      expect(room.dataset.promptInputRoom).toBe("open")
      expect(room.style.getPropertyValue("--prompt-input-rise")).toBe("70px")
      expect(dock.hasAttribute("data-resting")).toBe(false)
      draw(true)
      expect(room.dataset.promptInputRoom).toBe("resting")
      expect(room.style.getPropertyValue("--prompt-input-rise")).toBe("70px")
      expect(dock.hasAttribute("data-resting")).toBe(true)
    } finally {
      HTMLElement.prototype.getBoundingClientRect = rect
      globalThis.ResizeObserver = observer
    }
  })

  it("keeps the recipe on the kit's elevation and spacing", () => {
    // Every part of the line is one kind of capsule, a fact or a control: the card fill, the soft
    // edge and shadow-2 (a pill's level), outside the keyboard focus ring.
    expect(css).toMatch(/& > :is\(span, button, a\) \{[^}]*background: var\(--card\);/)
    expect(css).toContain("box-shadow: 0 0 0 1px var(--edge-soft), var(--shadow-2);")
    // The bar: one grid cell, 11 units, the extras folded away.
    expect(css).toMatch(/\.pk-prompt-input\[data-collapsed\] \{\n\s*& > \.pk-prompt-input-group \{\n\s*display: grid !important;/)
    expect(css).toContain("min-height: calc(var(--spacing) * 11);")
    // The corner is half the bar's 11 units, capped by the pack's radius.
    expect(css).toContain("--bar-radius: min(calc(var(--spacing) * 5.5), calc(var(--radius) * 2.3));")
    expect(css).toContain("border-radius: var(--bar-radius);")
  })

})

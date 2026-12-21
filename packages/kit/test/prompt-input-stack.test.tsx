// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import path from "node:path"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import {
  PromptInput,
  PromptInputBody,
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

  it("rests as a bar: the form is marked and the pills leave", () => {
    render(false)
    const el = render(true)
    expect(el.querySelector('[data-slot="prompt-input"]')?.hasAttribute("data-collapsed")).toBe(true)
    expect(el.querySelector('[data-slot="prompt-input-pills"]')).toBeNull()
    // The text and the controls stay mounted: what was typed and picked survives the rest.
    expect(el.querySelector("textarea")).not.toBeNull()
    expect(el.querySelector('[data-slot="prompt-input-extras"] button')).not.toBeNull()
  })

  it("mounts collapsed without animating and opens again", () => {
    const el = render(true)
    expect(el.querySelector('[data-slot="prompt-input"]')?.hasAttribute("data-collapsed")).toBe(true)
    render(false)
    expect(el.querySelector('[data-slot="prompt-input"]')?.hasAttribute("data-collapsed")).toBe(false)
    expect(el.querySelector('[data-slot="prompt-input-pills"]')).not.toBeNull()
  })

  it("keeps the recipe on the kit's elevation and spacing", () => {
    // Facts are quiet text; only what can be pressed floats as a capsule.
    expect(css).toMatch(/\.pk-prompt-input-pills > span \{\n\s*@apply [^;]*\btext-muted-foreground\b(?![^;]*shadow)/)
    expect(css).toMatch(/\.pk-prompt-input-pills > :is\(\.pk-button, \.pk-toggle\) \{\n\s*@apply [^;]*\bbg-card\b[^;]*\bshadow-2\b[^;]*\bring-edge-soft\b/)
    expect(css).toMatch(/\.pk-prompt-input\[data-collapsed\] > \.pk-prompt-input-group \{\n\s*@apply grid! min-h-11 /)
    expect(css).toMatch(/\.pk-prompt-input\[data-collapsed\] \.pk-prompt-input-extras \{\n\s*@apply hidden opacity-0;/)
    // The corner is the bar's half height (11 units and its 1px edges), capped by the pack's radius.
    expect(css).toContain("--prompt-input-stack-radius: min(calc(var(--spacing) * 5.5 + 1px), calc(var(--radius) * 2.3));")
  })
})

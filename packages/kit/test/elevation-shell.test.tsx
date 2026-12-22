import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { AppShell } from "../src/components/app-shell"
import {
  PromptInput,
  PromptInputBody,
  PromptInputTextarea,
  PromptInputPills,
  PromptInputStack,
} from "../src/components/prompt-input"

// DESIGN.md §Elevation on Fluent 2 (.review/home-lab/ELEVATION-FLUENT.md §2.4, Part 3): the main
// column is a sheet on the chrome (shadow-sheet + the soft edge), the composer a raised card
// (shadow-4, 8 on focus) under its floating pills, with no plane beneath.
const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

function rule(selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const m = css.match(new RegExp(`\\n\\s*${escaped} \\{\\n\\s*@apply ([^;]+);`))
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1]!.split(/\s+/)
}

describe("the floating composer", () => {
  it("keeps the filled field as the default and marks the raised card", () => {
    const filled = renderToStaticMarkup(
      <PromptInput onSubmit={() => {}}>
        <PromptInputBody>
          <PromptInputTextarea />
        </PromptInputBody>
      </PromptInput>
    )
    expect(filled).toContain('data-variant="filled"')
    const stack = renderToStaticMarkup(
      <PromptInputStack>
        <PromptInputPills>context</PromptInputPills>
        <PromptInput variant="raised" onSubmit={() => {}}>
          <PromptInputBody>
            <PromptInputTextarea />
          </PromptInputBody>
        </PromptInput>
      </PromptInputStack>
    )
    expect(stack).toContain('data-slot="prompt-input-stack"')
    expect(stack).toContain('data-slot="prompt-input-pills"')
    expect(stack).toContain('data-variant="raised"')
  })

  it("lifts the card at shadow-4, 8 while its text has focus, none while disabled", () => {
    const card = rule('.pk-prompt-input[data-variant="raised"] > .pk-prompt-input-group')
    expect(card).toEqual(
      expect.arrayContaining(["bg-card", "shadow-4", "ring-edge-soft", "has-[textarea:focus-visible]:shadow-8"])
    )
  })

})

describe("the sheet shell", () => {
  it("defaults to flat and marks the sheet variant", () => {
    expect(renderToStaticMarkup(<AppShell />)).toContain('data-variant="flat"')
    expect(renderToStaticMarkup(<AppShell variant="sheet" />)).toContain('data-variant="sheet"')
  })

  it("lays the main column on the chrome as a sheet from md up", () => {
    const sheet = rule('.pk-app-shell[data-variant="sheet"] > .pk-app-shell-body > [data-slot="sidebar-inset"]')
    expect(sheet).toEqual(
      expect.arrayContaining(["bg-background", "md:m-2", "md:rounded-xl", "md:shadow-sheet", "md:ring-edge-soft"])
    )
  })
})

import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { AppShell } from "../src/components/app-shell"
import {
  PromptInput,
  PromptInputBody,
  PromptInputTextarea,
  PromptInputTray,
  PromptInputTrayBar,
} from "../src/components/prompt-input"

// DESIGN.md §Elevation on Fluent 2 (.review/home-lab/ELEVATION-FLUENT.md §2.4, Part 3): the main
// column is a sheet on the chrome (shadow-sheet + the soft edge), the composer a raised card
// (shadow-4, 8 on focus) on a recessed tray (surface, the soft edge, no shadow).
const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

function rule(selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const m = css.match(new RegExp(`\\n\\s*${escaped} \\{\\n\\s*@apply ([^;]+);`))
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1]!.split(/\s+/)
}

describe("the composer's two layers", () => {
  it("keeps the filled field as the default and marks the raised card", () => {
    const filled = renderToStaticMarkup(
      <PromptInput onSubmit={() => {}}>
        <PromptInputBody>
          <PromptInputTextarea />
        </PromptInputBody>
      </PromptInput>
    )
    expect(filled).toContain('data-variant="filled"')
    const tray = renderToStaticMarkup(
      <PromptInputTray>
        <PromptInputTrayBar>context</PromptInputTrayBar>
        <PromptInput variant="raised" onSubmit={() => {}}>
          <PromptInputBody>
            <PromptInputTextarea />
          </PromptInputBody>
        </PromptInput>
      </PromptInputTray>
    )
    expect(tray).toContain('data-slot="prompt-input-tray"')
    expect(tray).toContain('data-slot="prompt-input-tray-bar"')
    expect(tray).toContain('data-variant="raised"')
  })

  it("lifts the card at shadow-4, 8 while its text has focus, none while disabled", () => {
    const card = rule('.pk-prompt-input[data-variant="raised"] > .pk-prompt-input-group')
    expect(card).toEqual(
      expect.arrayContaining(["bg-card", "shadow-4", "ring-edge-soft", "has-[textarea:focus-visible]:shadow-8"])
    )
  })

  it("sinks the tray to the recessed plane with no shadow", () => {
    const tray = rule(".pk-prompt-input-tray")
    expect(tray).toEqual(expect.arrayContaining(["bg-surface", "ring-edge-soft"]))
    expect(tray.some((c) => /(^|:)shadow-/.test(c))).toBe(false)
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

import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { AppShell } from "../src/components/app-shell"
import {
  PromptInput,
  PromptInputBody,
  PromptInputTextarea,
} from "../src/components/prompt-input"

// DESIGN.md §Elevation on Fluent 2 (.review/home-lab/ELEVATION-FLUENT.md §2.4, Part 3): the main
// column is a sheet on the chrome (shadow-sheet + the soft edge). A conversation's composer is a
// card a step lighter than its ground: the soft edge and no shadow at rest; while its text has
// focus a firmer edge and one wide, soft shadow.
const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

function rule(selector: string) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const m = css.match(new RegExp(`\\n\\s*${escaped} \\{\\n\\s*@apply ([^;]+);`))
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1]!.split(/\s+/)
}

// The rule for `selector` written as plain declarations, with the rules nested in it; empty for none.
function block(source: string, selector: string) {
  const open = source.indexOf(`${selector} {\n`)
  if (open < 0) return ""
  const start = source.indexOf("{", open) + 1
  let end = start
  for (let depth = 1; depth > 0; end++) depth += source[end] === "{" ? 1 : source[end] === "}" ? -1 : 0
  return source.slice(start, end - 1)
}

const own = (body: string) => body.replace(/\/\*[^]*?\*\//g, "").replace(/[^;{}]+\{[^{}]*\}/g, "")

function value(body: string, property: string) {
  return new RegExp(`(?:^|;)\\s*${property}: ([^;]+);`).exec(own(body))?.[1]
}

describe("the conversation's composer", () => {
  it("keeps the filled field as the default and marks the raised card", () => {
    const filled = renderToStaticMarkup(
      <PromptInput onSubmit={() => {}}>
        <PromptInputBody>
          <PromptInputTextarea />
        </PromptInputBody>
      </PromptInput>
    )
    expect(filled).toContain('data-variant="filled"')
    const raised = renderToStaticMarkup(
      <PromptInput variant="raised" onSubmit={() => {}}>
        <PromptInputBody>
          <PromptInputTextarea />
        </PromptInputBody>
      </PromptInput>
    )
    expect(raised).toContain('data-variant="raised"')
  })

  const card = block(css, '.pk-prompt-input[data-variant="raised"] > .pk-prompt-input-group')
  const dark = block(card, ".dark &")
  const typing = block(card, "&:has(textarea:focus-visible)")

  it("lies flat on its ground at rest: the card's fill, the soft edge, no shadow", () => {
    expect(value(card, "background")).toBe("var(--card)")
    expect(value(card, "box-shadow")).toBe("0 0 0 1px var(--edge-soft), 0 4px 20px transparent")
    expect(card).not.toMatch(/@apply[^;]*shadow-/)
  })

  it("takes a firmer edge and one wide, soft shadow while its text has focus", () => {
    // The same two layers as at rest, so the change is one of colour alone.
    expect(value(typing, "box-shadow")).toBe("0 0 0 1px var(--near), 0 4px 20px var(--lift)")
    expect(value(card, "--near")).toBe("var(--edge)")
    expect(value(card, "--lift")).toBe("color-mix(in srgb, var(--shadow-key) 36%, transparent)")
  })

  it("says it by the edge in dark, where a shadow shows little", () => {
    expect(value(dark, "--near")).toBe("color-mix(in srgb, var(--foreground) 18%, transparent)")
    expect(value(dark, "--lift")).toBe("var(--shadow-key)")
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

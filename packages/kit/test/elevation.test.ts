import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

// DESIGN.md §Elevation, level 1: a card's edge is `ring-1 ring-foreground/10`, with no border and
// no shadow. EntityCard shipped with `shadow-sm` and no ring (R1-b-006).
const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

function rule(selector: string) {
  const m = css.match(new RegExp(`\\n\\s*\\${selector} \\{\\n\\s*@apply ([^;]+);`))
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1]!.split(/\s+/)
}

describe("card elevation", () => {
  it.each([".pk-card", ".pk-entity-card"])("%s has the ring and no shadow", (selector) => {
    const classes = rule(selector)
    expect(classes).toContain("ring-1")
    expect(classes).toContain("ring-foreground/10")
    expect(classes.filter((c) => /^shadow/.test(c))).toEqual([])
  })
})

// WCAG 1.4.11: a file icon is a graphic that has to reach 3:1. chart-2, chart-3 and chart-5 miss
// it in light or dark (R1-b-008), so the colour variant uses chart-1 and chart-4 only.
describe("file icon colours", () => {
  it("use only the chart steps that reach 3:1 in both modes", () => {
    const steps = [...rule(".pk-file-icon-variant-color").join(" ").matchAll(/text-chart-(\d)/g)].map((m) => m[1])
    expect(steps.length).toBeGreaterThan(0)
    expect(new Set(steps)).toEqual(new Set(["1", "4"]))
  })
})

// V3R4-ca4-005: text-pretty still left 「模型。」 alone on the last line of a Chinese alert
// description. Balanced lines leave no orphan.
describe("alert description wrapping", () => {
  it("balances its lines", () => {
    const classes = rule(".pk-alert-description")
    expect(classes).toContain("text-balance")
    expect(classes).not.toContain("text-pretty")
  })
})

// V3R6-cc-004: QuestionnaireChoiceDescription split 「什/么。」 at 390. Every multi-line
// description wraps with text-pretty (DESIGN.md §Long content).
describe("description wrapping", () => {
  it.each([".pk-questionnaire-choice-description", ".pk-floating-panel-description"])("%s wraps pretty", (selector) => {
    const list = css.match(/:is\(([^)]*)\) \{\n\s*@apply text-pretty;/)?.[1] ?? ""
    expect(list.split(/,\s*/)).toContain(selector)
  })
})

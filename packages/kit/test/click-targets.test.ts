import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

function rule(selector: string) {
  const at = css.indexOf(`\n  ${selector} {`)
  if (at < 0) throw new Error(`no rule for ${selector}`)
  return css.slice(at, css.indexOf("\n  }", at))
}

// What takes the click is 24px or more, however small the mark is drawn (DESIGN.md §Focus and state).
describe("click targets of 24px", () => {
  it("lays a 24px square around the middle of the info popover's mark, out of the flow", () => {
    expect(rule(".pk-info-popover-trigger")).toMatch(/@apply relative after:absolute after:inset-\[calc\(50%-12px\)\] /)
  })
})

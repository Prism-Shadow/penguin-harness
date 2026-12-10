import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { SubagentChip, SubagentChipDescription, SubagentChipName } from "../src/components/subagent-chip"

// At 390 the description beside the name was cut to a stub ("Readi…", 「正在读取 …」). A chip
// under 22rem wraps its row and puts the description on its own line (V3R9-cc-001).
const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")

function rule(selector: string) {
  const m = css.match(new RegExp(`\\n\\s*\\${selector} \\{\\n\\s*@apply ([^;]+);`))
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1]!.split(/\s+/)
}

describe("SubagentChip in a narrow chip", () => {
  it("is a container, and its row sits in a body that can wrap", () => {
    expect(rule(".pk-subagent-chip")).toContain("@container/subagent-chip")
    expect(rule(".pk-subagent-chip-body")).toContain("@max-[22rem]/subagent-chip:flex-wrap")
    const html = renderToStaticMarkup(
      <SubagentChip status="running">
        <SubagentChipName>Reviewer</SubagentChipName>
        <SubagentChipDescription>Reading spec</SubagentChipDescription>
      </SubagentChip>
    )
    expect(html).toMatch(/<button[^>]*pk-subagent-chip[^>]*><span data-slot="subagent-chip-body"/)
  })

  it("puts the description on a line of its own, after the status", () => {
    const classes = rule(".pk-subagent-chip-description")
    expect(classes).toContain("@max-[22rem]/subagent-chip:basis-full")
    expect(classes).toContain("@max-[22rem]/subagent-chip:order-last")
  })
})

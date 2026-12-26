import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { AgentAvatar } from "../src/components/avatar"
import { Compaction, CompactionTrigger } from "../src/components/compaction"
import {
  SubagentChip,
  SubagentChipAvatar,
  SubagentChipDescription,
  SubagentChipName,
  SubagentChipTag,
} from "../src/components/subagent-chip"
import { SubagentTree, SubagentTreeItem, SubagentTreeMeta, SubagentTreeRow } from "../src/components/subagent-tree"

// At 390 the description beside the name was cut to a stub ("Readi…", 「正在读取 …」). A chip
// under 22rem wraps its row and puts the description on its own line (V3R9-cc-001).
const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\/\s*/g, "")

function rule(selector: string) {
  const m = css.match(new RegExp(`\\n\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{\\n\\s*@apply ([^;]+);`))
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

// d2-i2-components-005: an Agent is a rounded square holding its mascot, never a disc (ruling D2).
describe("SubagentChipAvatar", () => {
  it("is a rounded square, not a disc", () => {
    const classes = rule(".pk-subagent-chip-avatar")
    expect(classes).not.toContain("rounded-full")
    expect(classes).toContain("rounded-[min(var(--radius-sm),6px)]")
  })

  it("draws the agent's mascot when given its AgentAvatar", () => {
    const html = renderToStaticMarkup(
      <SubagentChip>
        <SubagentChipAvatar>
          <AgentAvatar id="agent_reviewer" size="sm" />
        </SubagentChipAvatar>
        <SubagentChipName>Reviewer</SubagentChipName>
      </SubagentChip>
    )
    expect(html).toContain('data-slot="agent-mascot"')
    expect(html).not.toContain("lucide-bot")
  })
})

// d2-j-design-patterns-012 / d2-i2-components-029: in a tree row the tag gives way before the
// name, and the status column is as wide as the tree's widest status, not a fixed 72px.
describe("SubagentTreeRow give-way order", () => {
  const tree = renderToStaticMarkup(
    <SubagentTree defaultExpanded={["lead"]}>
      <SubagentTreeItem value="lead" status="running">
        <SubagentTreeRow>
          <SubagentChipName>Test runner</SubagentChipName>
          <SubagentChipTag>e04b</SubagentChipTag>
          <SubagentTreeMeta>$0.15</SubagentTreeMeta>
        </SubagentTreeRow>
      </SubagentTreeItem>
    </SubagentTree>
  )

  it("puts the name and its tag on one line that drops the tag whole before cutting the name", () => {
    expect(tree).toMatch(
      /data-slot="subagent-tree-name"[^>]*><span[^>]*data-slot="subagent-chip-name"[^>]*>Test runner<\/span><span[^>]*data-slot="subagent-chip-tag"/
    )
    // The meta stays outside the line that gives way.
    expect(tree).toMatch(/<\/span><\/span><span[^>]*data-slot="subagent-tree-meta"/)
    const line = rule(".pk-subagent-tree-name")
    expect(line).toEqual(expect.arrayContaining(["flex-wrap", "h-[1lh]", "overflow-hidden", "min-w-0", "shrink"]))
  })

  it("sizes the status column from the tree, not a fixed width", () => {
    const status = rule(".pk-subagent-tree-status")
    expect(status).not.toContain("w-18")
    expect(status).toContain("w-[var(--subagent-status-width,--spacing(18))]")
    expect(status).toContain("justify-end")
  })
})

// d2-i1-components-016: a failed compaction keeps its title whole and wraps the reason under it.
describe("Compaction failed line", () => {
  it("sets the reason beside the title in a line that wraps, never as a cut target", () => {
    const html = renderToStaticMarkup(
      <Compaction status="error" errorText="The summary model timed out">
        <CompactionTrigger />
      </Compaction>
    )
    expect(html).not.toContain('data-slot="trace-target"')
    expect(html).toMatch(/data-slot="compaction-text"[^>]*flex-wrap[^>]*><span[^>]*data-slot="trace-title"/)
    expect(html).toContain('data-slot="compaction-error"')
    expect(rule(".pk-compaction-error")).toContain("line-clamp-3")
  })
})

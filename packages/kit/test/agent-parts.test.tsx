// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { Compaction, CompactionContent, CompactionGroup, CompactionItem, CompactionTrigger } from "../src/components/compaction"
import { KitProvider } from "../src/components/kit-provider"
import {
  rollupSubagentStatus,
  SubagentTree,
  SubagentTreeItem,
  SubagentTreeMeta,
  SubagentTreeRow,
} from "../src/components/subagent-tree"
import { SubagentChip, SubagentChipAvatar, SubagentChipDescription, SubagentChipMeta, SubagentChipName } from "../src/components/subagent-chip"
import { Status, StatusIcon } from "../src/components/status"
import { TreeGroup } from "../src/components/tree"

// The parts of the context-pressure and sub-agent patterns: Compaction and SubagentTree.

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
  document.body.innerHTML = ""
})

function render(node: React.ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

describe("rollupSubagentStatus", () => {
  it("lets a waiting approval win over everything", () => {
    expect(rollupSubagentStatus(["done", "running", "error", "waiting"])).toBe("waiting")
  })
  it("ranks a failure over running work, and running over finished", () => {
    expect(rollupSubagentStatus(["done", "running", "error"])).toBe("error")
    expect(rollupSubagentStatus(["done", "running"])).toBe("running")
    expect(rollupSubagentStatus(["done", "stopped"])).toBe("stopped")
    expect(rollupSubagentStatus([])).toBe("done")
  })
})

function Agents({ onValueChange }: { onValueChange?: (v: string) => void }) {
  return (
    <SubagentTree defaultExpanded={["lead"]} onValueChange={onValueChange}>
      <SubagentTreeItem value="lead" status="waiting">
        <SubagentTreeRow>
          Lead
          <SubagentTreeMeta>$1.20</SubagentTreeMeta>
        </SubagentTreeRow>
        <TreeGroup>
          <SubagentTreeItem value="fixer" status="waiting">
            <SubagentTreeRow>Fixer</SubagentTreeRow>
          </SubagentTreeItem>
          <SubagentTreeItem value="tests" status="running">
            <SubagentTreeRow>Test runner</SubagentTreeRow>
          </SubagentTreeItem>
        </TreeGroup>
      </SubagentTreeItem>
    </SubagentTree>
  )
}

describe("SubagentTree", () => {
  it("is a tree named Sub-agents, with each agent's status read after its name", () => {
    const el = render(<Agents />)
    const tree = el.querySelector('[role="tree"]')!
    expect(tree.getAttribute("aria-label")).toBe("Sub-agents")
    const items = el.querySelectorAll('[role="treeitem"]')
    expect(items).toHaveLength(3)
    expect(items[0].getAttribute("data-status")).toBe("waiting")
    expect(items[1].textContent).toContain("Fixer, Waiting")
    expect(items[2].textContent).toContain("Test runner, Running")
    expect(items[2].querySelector(".animate-spin")).not.toBeNull()
    expect(items[1].querySelector('[data-slot="status-icon"][data-status="pending"]')).not.toBeNull()
  })

  it("speaks the KitProvider locale", () => {
    const el = render(
      <KitProvider locale="zh">
        <Agents />
      </KitProvider>
    )
    expect(el.querySelector('[role="tree"]')!.getAttribute("aria-label")).toBe("子 Agent")
    expect(el.querySelectorAll('[role="treeitem"]')[1].textContent).toContain("等待中")
  })

  it("shows each status as a mark and a visible word, and a parent can say how many wait", () => {
    const el = render(
      <SubagentTree>
        <SubagentTreeItem value="lead" status="waiting">
          <SubagentTreeRow statusLabel="1 waiting">Lead</SubagentTreeRow>
        </SubagentTreeItem>
        <SubagentTreeItem value="a" status="stopped">
          <SubagentTreeRow>A</SubagentTreeRow>
        </SubagentTreeItem>
        <SubagentTreeItem value="b" status="done">
          <SubagentTreeRow>B</SubagentTreeRow>
        </SubagentTreeItem>
      </SubagentTree>
    )
    const labels = [...el.querySelectorAll('[data-slot="subagent-tree-status-label"]')].map((n) => n.textContent)
    expect(labels).toEqual(["1 waiting", "Stopped"])
    const items = el.querySelectorAll('[role="treeitem"]')
    expect(items[1].querySelector("svg.lucide-circle-stop")).not.toBeNull()
    // Done shows nothing, and is still read out.
    expect(items[2].querySelector('[data-slot="subagent-tree-status"] svg')).toBeNull()
    expect(items[2].textContent).toContain("B, Completed")
  })

  it("goes to the next agent whose name starts with the letter typed, whatever stands before it", () => {
    const el = render(
      <SubagentTree>
        {["alpha", "beta", "gamma"].map((name) => (
          <SubagentTreeItem key={name} value={name} status="running">
            <SubagentTreeRow>
              <SubagentChipAvatar>B</SubagentChipAvatar>
              <SubagentChipName>{name}</SubagentChipName>
            </SubagentTreeRow>
          </SubagentTreeItem>
        ))}
      </SubagentTree>
    )
    const items = el.querySelectorAll<HTMLElement>('[role="treeitem"]')
    act(() => {
      items[0].focus()
      items[0].dispatchEvent(new KeyboardEvent("keydown", { key: "g", bubbles: true, cancelable: true }))
    })
    expect(document.activeElement).toBe(items[2])
  })

  it("stays open with no chevrons when it can't fold, so pressing a parent only selects it", () => {
    const onValueChange = vi.fn()
    const tree = (foldable: boolean) => (
      <SubagentTree foldable={foldable} defaultExpanded={["lead"]} onValueChange={onValueChange}>
        <SubagentTreeItem value="lead">
          <SubagentTreeRow>
            <SubagentChipName>Lead</SubagentChipName>
            <SubagentChipDescription>Plan the trip</SubagentChipDescription>
          </SubagentTreeRow>
          <TreeGroup>
            <SubagentTreeItem value="fixer" branch={false}>
              <SubagentTreeRow>Fixer</SubagentTreeRow>
            </SubagentTreeItem>
          </TreeGroup>
        </SubagentTreeItem>
      </SubagentTree>
    )
    const el = render(tree(false))
    expect(el.querySelector("[aria-expanded]")).toBeNull()
    expect(el.querySelector('[data-slot="tree-item-indicator"]')).toBeNull()
    act(() => el.querySelector<HTMLElement>('[data-slot="subagent-tree-row"]')!.click())
    expect(onValueChange).toHaveBeenCalledWith("lead")
    expect(el.querySelectorAll('[role="treeitem"]')).toHaveLength(2)
    // Where branches fold, a leaf keeps the chevron's room, so names line up.
    act(() => root!.unmount())
    expect(render(tree(true)).querySelectorAll('[data-slot="tree-item-indicator"]')).toHaveLength(2)
  })

  it("drills in: Enter on a row selects that agent", () => {
    const onValueChange = vi.fn()
    const el = render(<Agents onValueChange={onValueChange} />)
    const fixer = el.querySelectorAll<HTMLElement>('[role="treeitem"]')[1]
    act(() => {
      fixer.focus()
      fixer.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
    })
    expect(onValueChange).toHaveBeenCalledWith("fixer")
  })
})

describe("SubagentChip", () => {
  it("shows the status as a mark and a word, and nothing once done", () => {
    const el = render(
      <>
        <SubagentChip status="waiting">Fixer</SubagentChip>
        <SubagentChip status="running">Tests</SubagentChip>
        <SubagentChip>Done</SubagentChip>
      </>
    )
    const chips = el.querySelectorAll('[data-slot="subagent-chip"]')
    expect(chips[0].querySelector('[data-slot="subagent-chip-status"]')!.textContent).toBe("Waiting")
    expect(chips[0].querySelector('[data-slot="status-icon"][data-status="pending"]')).not.toBeNull()
    expect(chips[1].querySelector('[data-slot="subagent-chip-status"]')!.textContent).toBe("Running")
    expect(chips[2].querySelector('[data-slot="subagent-chip-status"]')).toBeNull()
  })
})

describe("Status stopped", () => {
  it("draws a square in a circle, not a bare square that reads as a checkbox", () => {
    const el = render(
      <>
        <StatusIcon status="stopped" />
        <Status status="stopped" />
      </>
    )
    const icons = el.querySelectorAll('[data-slot="status-icon"][data-status="stopped"]')
    expect(icons.length).toBe(2)
    for (const icon of icons) {
      expect(icon.getAttribute("class")).toContain("lucide-circle-stop")
      expect(icon.getAttribute("class")).not.toMatch(/lucide-square(\s|$)/)
    }
  })
})

describe("SubagentChip meta (d1 K3-01)", () => {
  it("draws the meta at the row's end, before the status, wherever it is written", () => {
    const el = render(
      <SubagentChip status="running">
        <SubagentChipMeta>$0.12</SubagentChipMeta>
        Reviewer
      </SubagentChip>
    )
    const body = el.querySelector("[data-slot=subagent-chip-body]")!
    const slots = Array.from(body.children).map((c) => c.getAttribute("data-slot"))
    expect(slots.slice(-2)).toEqual(["subagent-chip-meta", "subagent-chip-status"])
  })
})

describe("Compaction", () => {
  it("says what happened, with the figures once it is done", () => {
    const el = render(
      <Compaction before={182_000} after={24_000}>
        <CompactionTrigger />
      </Compaction>
    )
    expect(el.textContent).toContain("Compacted the context")
    expect(el.textContent).toContain("182K → 24K tokens")
  })

  it("keeps both numbers on a phone by dropping the unit, not truncating them", () => {
    const el = render(
      <Compaction before={182_000} after={24_000}>
        <CompactionTrigger />
      </Compaction>
    )
    const figures = el.querySelector("[data-slot=compaction-figures]")!
    expect(figures.getAttribute("title")).toBe("182K → 24K tokens")
    const [wide, narrow] = Array.from(figures.children)
    expect(wide.className).toContain("max-sm:hidden")
    expect(wide.textContent).toBe("182K → 24K tokens")
    expect(narrow.className).toContain("sm:hidden")
    expect(narrow.textContent).toBe("182K → 24K")
  })

  it("is plain text with no chevron when it has no content, and gives the reason it failed (d1 K3-09)", () => {
    const el = render(
      <Compaction status="error" errorText="The summary model timed out">
        <CompactionTrigger />
      </Compaction>
    )
    const line = el.querySelector("[data-slot=compaction-trigger]")!
    expect(line.tagName).toBe("DIV")
    expect(line.hasAttribute("aria-expanded")).toBe(false)
    expect(el.querySelector("[data-slot=trace-chevron]")).toBeNull()
    expect(el.querySelector("[data-slot=compaction-error]")!.textContent).toBe("The summary model timed out")
  })

  it("keeps the chevron and the button when there is content to open", () => {
    const el = render(
      <Compaction before={182_000} after={24_000}>
        <CompactionTrigger />
        <CompactionContent>
          <CompactionGroup kind="pinned">
            <CompactionItem>AGENTS.md</CompactionItem>
          </CompactionGroup>
        </CompactionContent>
      </Compaction>
    )
    const line = el.querySelector("[data-slot=compaction-trigger]")!
    expect(line.tagName).toBe("BUTTON")
    expect(el.querySelector("[data-slot=trace-chevron]")).not.toBeNull()
  })

  it("shows no figures while it runs, and says when it failed", () => {
    const running = render(
      <Compaction status="running" before={182_000}>
        <CompactionTrigger />
      </Compaction>
    )
    expect(running.textContent).toBe("Compacting the context")
    expect(running.querySelector('[data-status="running"]')).not.toBeNull()
    act(() => root!.render(
      <Compaction status="error">
        <CompactionTrigger />
      </Compaction>
    ))
    expect(running.textContent).toBe("Couldn’t compact the context")
  })

  it("opens to one group per fate, each a list named by its heading", () => {
    const el = render(
      <Compaction before={182_000} after={24_000} defaultOpen>
        <CompactionTrigger />
        <CompactionContent>
          <CompactionGroup kind="pinned">
            <CompactionItem value={1_200}>AGENTS.md</CompactionItem>
          </CompactionGroup>
          <CompactionGroup kind="dropped">
            <CompactionItem value={96_000}>npm test output</CompactionItem>
          </CompactionGroup>
        </CompactionContent>
      </Compaction>
    )
    const groups = el.querySelectorAll("section[data-slot=compaction-group]")
    expect(groups).toHaveLength(2)
    const heading = document.getElementById(groups[1].getAttribute("aria-labelledby")!)
    expect(heading?.textContent).toBe("Dropped")
    expect(groups[1].textContent).toContain("96K")
  })

  it("speaks the KitProvider locale", () => {
    const el = render(
      <KitProvider locale="zh">
        <Compaction before={182_000} after={24_000} defaultOpen>
          <CompactionTrigger />
          <CompactionContent>
            <CompactionGroup kind="summarized">
              <CompactionItem>前 40 轮对话</CompactionItem>
            </CompactionGroup>
          </CompactionContent>
        </Compaction>
      </KitProvider>
    )
    expect(el.textContent).toContain("已压缩上下文")
    expect(el.textContent).toContain("已概括")
  })
})

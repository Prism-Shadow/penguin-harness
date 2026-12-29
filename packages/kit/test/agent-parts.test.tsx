// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import {
  rollupSubagentStatus,
  SubagentTree,
  SubagentTreeItem,
  SubagentTreeMeta,
  SubagentTreeRow,
} from "../src/components/subagent-tree"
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

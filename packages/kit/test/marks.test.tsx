// @vitest-environment jsdom
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, expect, it } from "vitest"
import { Tree, TreeItem, TreeItemLabel } from "../src/components/tree"

let host: HTMLDivElement
let root: Root

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView ??= () => {}
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function show(node: ReactNode) {
  act(() => root.render(node))
}

it("moves the drop target without changing the selected row or opening a branch", () => {
  const tree = (target: string | null) => (
    <Tree defaultValue="a">
      {["a", "b"].map((item) => (
        <TreeItem key={item} value={item} branch>
          <TreeItemLabel dropTarget={target === item}>{item}</TreeItemLabel>
        </TreeItem>
      ))}
    </Tree>
  )
  show(tree("a"))
  expect(host.querySelector("[data-drop-target]")?.textContent).toBe("a")
  show(tree("b"))
  expect(host.querySelectorAll("[data-drop-target]")).toHaveLength(1)
  expect(host.querySelector("[data-drop-target]")?.textContent).toBe("b")
  expect(host.querySelector("[data-selected]")?.textContent).toBe("a")
  expect(host.querySelector('[aria-expanded="true"]')).toBeNull()
  show(tree(null))
  expect(host.querySelector("[data-drop-target]")).toBeNull()
})

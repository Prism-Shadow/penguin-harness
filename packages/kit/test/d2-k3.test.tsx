// @vitest-environment jsdom
// Content and data fixes from review round d2 (package K3).
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { CodeBlock, CodeBlockContent, CodeBlockHeader, CodeBlockTitle } from "../src/components/code-block"
import { Diff, DiffContent, DiffHeader, DiffTitle } from "../src/components/diff"
import { StatLabel } from "../src/components/stat"
import { TimelineLanes } from "../src/components/timeline"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null
const observers: (() => void)[] = []

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  // A ResizeObserver the test can fire, to stand for a box changing size.
  globalThis.ResizeObserver = class {
    callback: () => void
    constructor(callback: () => void) {
      this.callback = callback
      observers.push(callback)
    }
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
  observers.length = 0
})

function render(node: React.ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

/** Gives an element a layout jsdom does not have. */
function size(el: Element, box: { scrollWidth: number; clientWidth: number; scrollHeight?: number; clientHeight?: number }) {
  for (const [name, value] of Object.entries({ scrollHeight: 0, clientHeight: 0, ...box }))
    Object.defineProperty(el, name, { configurable: true, get: () => value })
}

const resize = () => act(() => observers.forEach((fire) => fire()))

describe("CodeBlockContent tab stop (K3-04)", () => {
  it("is no tab stop while it fits, and one while it overflows", () => {
    const el = render(
      <CodeBlock>
        <CodeBlockContent>pnpm test</CodeBlockContent>
      </CodeBlock>
    )
    const content = el.querySelector("[data-slot=code-block-content]")!
    expect(content.hasAttribute("tabindex")).toBe(false)
    expect(content.getAttribute("data-overflow")).toBe("none")
    size(content, { scrollWidth: 600, clientWidth: 300 })
    resize()
    expect(content.getAttribute("tabindex")).toBe("0")
    expect(content.getAttribute("data-overflow")).toBe("x")
  })

  it("keeps a tabIndex the caller passes", () => {
    const el = render(
      <CodeBlock>
        <CodeBlockContent tabIndex={-1}>pnpm test</CodeBlockContent>
      </CodeBlock>
    )
    expect(el.querySelector("[data-slot=code-block-content]")!.getAttribute("tabindex")).toBe("-1")
  })
})

describe("Scroll fades follow the overflow (K3-09)", () => {
  it("marks lanes with a caller's tabIndex as not overflowing once they fit again", () => {
    const el = render(<TimelineLanes tabIndex={0}>lanes</TimelineLanes>)
    const lanes = el.querySelector("[data-slot=timeline-lanes]")!
    size(lanes, { scrollWidth: 1200, clientWidth: 500 })
    resize()
    expect(lanes.getAttribute("data-overflow")).toBe("x")
    size(lanes, { scrollWidth: 500, clientWidth: 500 })
    resize()
    expect(lanes.getAttribute("data-overflow")).toBe("none")
    expect(lanes.getAttribute("tabindex")).toBe("0")
  })
})

describe("Path titles cut in the middle (K3-03)", () => {
  it("sets a path title in a middle-cut Truncate that keeps the file name", () => {
    const el = render(
      <CodeBlock>
        <CodeBlockHeader>
          <CodeBlockTitle>packages/web/src/run-command.ts</CodeBlockTitle>
        </CodeBlockHeader>
        <CodeBlockContent>x</CodeBlockContent>
      </CodeBlock>
    )
    const truncate = el.querySelector("[data-slot=code-block-title] [data-slot=truncate]")!
    expect(truncate.getAttribute("data-position")).toBe("middle")
    expect(truncate.querySelector("[data-truncate-part=tail]")!.textContent).toBe("/run-command.ts")
  })

  it("joins pieces of a path, keeps an icon before it and leaves a label alone", () => {
    const dir = "src/auth"
    const el = render(
      <>
        <Diff before="a" after="b">
          <DiffHeader>
            <DiffTitle>
              <svg data-icon="" />
              {dir}/refresh.ts
            </DiffTitle>
          </DiffHeader>
          <DiffContent />
        </Diff>
        <Diff before="a" after="b">
          <DiffHeader>
            <DiffTitle>Changes</DiffTitle>
          </DiffHeader>
        </Diff>
      </>
    )
    const [path, label] = el.querySelectorAll("[data-slot=diff-title]")
    expect(path!.firstElementChild!.tagName.toLowerCase()).toBe("svg")
    expect(path!.querySelector("[data-truncate-part=tail]")!.textContent).toBe("/refresh.ts")
    expect(label!.querySelector("[data-slot=truncate]")).toBeNull()
    expect(label!.textContent).toBe("Changes")
  })
})

describe("DiffContent split view in a narrow box (K3-01)", () => {
  it("shows a split diff as unified while two 14rem sides do not fit, and as split again once they do", () => {
    const el = render(
      <Diff before={"a\nb\n"} after={"a\nc\n"}>
        <DiffContent view="split" />
      </Diff>
    )
    const content = el.querySelector("[data-slot=diff-content]")!
    expect(content.getAttribute("data-view")).toBe("split")
    size(content, { scrollWidth: 544, clientWidth: 290 })
    resize()
    expect(content.getAttribute("data-view")).toBe("unified")
    expect(content.querySelectorAll("[data-slot=diff-line][data-side]").length).toBe(0)
    expect(content.querySelector("[data-kind=add] [data-slot=diff-sign]")!.textContent).toBe("+")
    size(content, { scrollWidth: 600, clientWidth: 600 })
    resize()
    expect(content.getAttribute("data-view")).toBe("split")
  })
})

describe("StatLabel (K3-08)", () => {
  it("wraps its text to two lines instead of cutting it to one", () => {
    const el = render(
      <StatLabel>
        <svg />
        运行时长中位数
      </StatLabel>
    )
    const text = el.querySelector("[data-slot=stat-label-text]")!
    expect(text.className).toContain("line-clamp-2")
    expect(text.className).not.toContain("truncate")
  })
})

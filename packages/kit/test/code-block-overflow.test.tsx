// @vitest-environment jsdom
// Given code or a diff wider than its box, then the keyboard can reach and scroll it; one that fits is no stop.
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { fakeResize } from "./fake-resize"
import { CodeBlock, CodeBlockContent } from "../src/components/code-block"
import { Diff, DiffContent } from "../src/components/diff"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null
let resize: () => void

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  resize = fakeResize()
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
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

describe("CodeBlockContent tab stop", () => {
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
})

describe("DiffContent split view in a narrow box", () => {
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

// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { Markdown, type MarkdownPipeline } from "../src/components/markdown"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let rootA: Root | null = null
let rootB: Root | null = null
let hostA: HTMLDivElement | null = null
let hostB: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  act(() => {
    rootA?.unmount()
    rootB?.unmount()
  })
  hostA?.remove()
  hostB?.remove()
  rootA = null
  rootB = null
  hostA = null
  hostB = null
})

describe("Markdown streaming-to-settled unification", () => {
  it("produces identical settled DOM after streaming ends as a reply loaded whole from history", () => {
    const pipeline: MarkdownPipeline = {
      remarkPlugins: [],
      rehypePlugins: [],
      streamingRehypePlugins: [],
      splitBlocks: true,
    }
    const source = [
      "First paragraph with a [reference link][docs].",
      "",
      "Second paragraph with **bold** and `code`.",
      "",
      "[docs]: https://example.com/docs",
    ].join("\n")

    hostA = document.createElement("div")
    hostB = document.createElement("div")
    document.body.append(hostA, hostB)
    rootA = createRoot(hostA)
    rootB = createRoot(hostB)

    // Host A streams progressively, then settles (`streaming: false`).
    act(() => {
      rootA!.render(
        <Markdown pipeline={pipeline} streaming>
          {source.slice(0, 48)}
        </Markdown>
      )
    })
    act(() => {
      rootA!.render(
        <Markdown pipeline={pipeline} streaming>
          {source}
        </Markdown>
      )
    })
    act(() => {
      rootA!.render(
        <Markdown pipeline={pipeline} streaming={false}>
          {source}
        </Markdown>
      )
    })

    // Host B loads the settled text straight from history.
    act(() => {
      rootB!.render(
        <Markdown pipeline={pipeline} streaming={false}>
          {source}
        </Markdown>
      )
    })

    // Both must resolve the cross-block reference link and produce identical markup.
    expect(hostA.querySelector("a")?.getAttribute("href")).toBe("https://example.com/docs")
    expect(hostA.innerHTML).toBe(hostB.innerHTML)
  })
})

// @vitest-environment jsdom
/**
 * Scenarios for incremental block-split streaming Markdown:
 * - Given a reply with cross-block reference links or GFM footnotes that streams and settles,
 *   its final DOM is identical to loading the whole reply from history.
 * - Given a split-safe reply (headings, lists including loose & mid-block lists, 4-backtick
 *   fences holding 3-backtick lines, tables, single/multi-line `$$`, HTML comments, inline code
 *   and CJK punctuation) that streams and settles, its DOM is identical to loading from history
 *   and leading blocks keep their DOM nodes mounted (no unmount/remount storm on settle).
 * - Given a streaming reply whose leading blocks have settled, extending the tail or ending the
 *   stream does not re-parse the already-settled leading blocks.
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import remarkGfm from "remark-gfm"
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

function mountPair() {
  hostA = document.createElement("div")
  hostB = document.createElement("div")
  document.body.append(hostA, hostB)
  rootA = createRoot(hostA)
  rootB = createRoot(hostB)
  return { rootA, rootB, hostA, hostB }
}

describe("Markdown streaming-to-settled unification", () => {
  it("produces identical settled DOM after streaming ends for cross-block reference links", () => {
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

    const { rootA: a, rootB: b, hostA: ha, hostB: hb } = mountPair()

    act(() => {
      a.render(
        <Markdown pipeline={pipeline} streaming>
          {source.slice(0, 48)}
        </Markdown>
      )
    })
    act(() => {
      a.render(
        <Markdown pipeline={pipeline} streaming>
          {source}
        </Markdown>
      )
    })
    act(() => {
      a.render(
        <Markdown pipeline={pipeline} streaming={false}>
          {source}
        </Markdown>
      )
    })
    act(() => {
      b.render(
        <Markdown pipeline={pipeline} streaming={false}>
          {source}
        </Markdown>
      )
    })

    expect(ha.querySelector("a")?.getAttribute("href")).toBe("https://example.com/docs")
    expect(ha.innerHTML).toBe(hb.innerHTML)
  })

  it("parses settled leading blocks once and only re-parses the growing tail", () => {
    const parsedSources: string[] = []
    const spyPlugin = () => (_tree: unknown, file: { value?: unknown }) => {
      parsedSources.push(String(file.value ?? ""))
    }
    const pipeline: MarkdownPipeline = {
      remarkPlugins: [spyPlugin],
      rehypePlugins: [],
      streamingRehypePlugins: [],
      splitBlocks: true,
    }
    const { rootA: a } = mountPair()
    const lead = "Settled leading paragraph one."
    act(() => {
      a.render(
        <Markdown pipeline={pipeline} streaming>
          {`${lead}\n\nTail start`}
        </Markdown>
      )
    })
    expect(parsedSources).toEqual([lead, "Tail start"])
    parsedSources.length = 0

    act(() => {
      a.render(
        <Markdown pipeline={pipeline} streaming>
          {`${lead}\n\nTail start extended`}
        </Markdown>
      )
    })
    expect(parsedSources).toEqual(["Tail start extended"])
    parsedSources.length = 0

    act(() => {
      a.render(
        <Markdown pipeline={pipeline} streaming={false}>
          {`${lead}\n\nTail start extended`}
        </Markdown>
      )
    })
    // Leading block must not re-parse on settle either.
    expect(parsedSources).not.toContain(lead)
  })

  it("matches whole-document rendering across nested-list definitions, HTML types 1-5, bracket math, tables, and headings", () => {
    const splitPipeline: MarkdownPipeline = {
      remarkPlugins: [remarkGfm],
      rehypePlugins: [],
      streamingRehypePlugins: [],
      splitBlocks: true,
    }
    const wholePipeline: MarkdownPipeline = {
      remarkPlugins: [remarkGfm],
      rehypePlugins: [],
      streamingRehypePlugins: [],
      splitBlocks: false,
    }
    const fixtures: Array<[string, string]> = [
      [
        "nested list with 4-space indented link definition",
        [
          "See [nested ref][nref] above.",
          "",
          "- outer item",
          "  - inner item",
          "",
          "    [nref]: https://example.com/nested",
        ].join("\n"),
      ],
      [
        "nested list with indented footnote definition",
        [
          "Claim with note[^nested].",
          "",
          "- outer item",
          "  - inner item",
          "",
          "    [^nested]: Footnote defined inside nested list.",
        ].join("\n"),
      ],
      [
        "HTML type 1-5 blocks containing blank lines",
        [
          "Before HTML.",
          "",
          "<?xml version=\"1.0\"",
          "",
          "encoding=\"utf-8\"?>",
          "",
          "<!DOCTYPE html",
          "",
          "PUBLIC>",
          "",
          "<![CDATA[",
          "line one",
          "",
          "line two",
          "]]>",
          "",
          "<pre>",
          "pre a",
          "",
          "pre b",
          "</pre>",
          "",
          "After HTML.",
        ].join("\n"),
      ],
      [
        "multi-line reference link label",
        [
          "See [multi",
          "line] link.",
          "",
          "[multi",
          "line]: https://example.com/multi",
        ].join("\n"),
      ],
      [
        "headings, tables, fences, and loose lists",
        [
          "# Main Title",
          "",
          "## Repeated",
          "",
          "## Repeated",
          "",
          "| A | B |",
          "| :--- | ---: |",
          "| 1 | 2 |",
          "",
          "1. first",
          "",
          "2. second",
        ].join("\n"),
      ],
      [
        "Unicode space-only lines mid-paragraph (U+3000 ideographic space)",
        "第一行\n\u3000\n第二行",
      ],
      [
        "standalone U+3000 ideographic space paragraph between blank lines",
        "甲\n\n\u3000\n\n乙",
      ],
      [
        "Unicode NBSP (U+00A0) mid-paragraph and standalone",
        "a\n\u00A0\nb\n\n\u00A0\n\nc",
      ],
      [
        "other Unicode spaces and ASCII form-feed/vertical-tab (CommonMark non-blank)",
        [
          "p1",
          "\u2002",
          "p1-cont",
          "",
          "\u2003",
          "",
          "p2",
          "\u2009",
          "p2-cont",
          "",
          "\u202F",
          "",
          "\u205F",
          "",
          "\uFEFF",
          "",
          "v1",
          "\v",
          "v2",
          "",
          "\f",
          "",
          "end",
        ].join("\n"),
      ],
      [
        "CRLF with U+3000 non-blank line and real CRLF blank lines",
        "第一行\r\n\u3000\r\n第二行\r\n\r\n\u3000\r\n\r\n第三行",
      ],
    ]
    const snapshotNodes = (el: Element) =>
      Array.from(el.childNodes).map((n) => [n.nodeType, n.nodeName, n.nodeType === 3 ? n.textContent : ""])
    for (const [label, source] of fixtures) {
      const { rootA: a, rootB: b, hostA: ha, hostB: hb } = mountPair()
      // 1. At rest (not streaming): splitBlocks pipeline renders whole document, identical DOM
      //    including inter-block text nodes (no normalization).
      act(() => {
        a.render(<Markdown pipeline={splitPipeline}>{source}</Markdown>)
        b.render(<Markdown pipeline={wholePipeline}>{source}</Markdown>)
      })
      const mdA = ha.querySelector('[data-slot="markdown"]')!
      const mdB = hb.querySelector('[data-slot="markdown"]')!
      expect(mdA.innerHTML, `${label} (at rest)`).toBe(mdB.innerHTML)
      expect(snapshotNodes(mdA), `${label} (at rest childNodes)`).toEqual(snapshotNodes(mdB))

      // 2. Streaming -> settled: settled DOM equals history DOM exactly (no normalization).
      act(() => {
        a.render(
          <Markdown pipeline={splitPipeline} streaming>
            {source.slice(0, Math.max(1, Math.floor(source.length / 2)))}
          </Markdown>
        )
      })
      act(() => {
        a.render(
          <Markdown pipeline={splitPipeline} streaming={false}>
            {source}
          </Markdown>
        )
      })
      expect(mdA.innerHTML, `${label} (settled vs history)`).toBe(mdB.innerHTML)
      expect(snapshotNodes(mdA), `${label} (settled childNodes)`).toEqual(snapshotNodes(mdB))

      act(() => {
        a.unmount()
        b.unmount()
      })
      ha.remove()
      hb.remove()
      rootA = null
      rootB = null
      hostA = null
      hostB = null
    }
  })
})

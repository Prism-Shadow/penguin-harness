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
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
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

  it("produces identical settled DOM for GFM footnotes across blocks", () => {
    const pipeline: MarkdownPipeline = {
      remarkPlugins: [remarkGfm],
      rehypePlugins: [],
      streamingRehypePlugins: [],
      splitBlocks: true,
    }
    const source = [
      "Claim supported by evidence[^1].",
      "",
      "More discussion here.",
      "",
      "[^1]: Primary source note.",
    ].join("\n")

    const { rootA: a, rootB: b, hostA: ha, hostB: hb } = mountPair()
    act(() => {
      a.render(
        <Markdown pipeline={pipeline} streaming>
          {source.slice(0, 40)}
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

    expect(ha.innerHTML).toContain("user-content-fn-1")
    expect(ha.innerHTML).toBe(hb.innerHTML)
  })

  it("matches history DOM and preserves leading DOM nodes on settle for split-safe replies", () => {
    const pipeline: MarkdownPipeline = {
      remarkPlugins: [remarkGfm],
      rehypePlugins: [],
      streamingRehypePlugins: [],
      splitBlocks: true,
    }
    const source = [
      "## Section 1",
      "",
      "运行 `pnpm test`。然后检查 **粗体**。",
      "",
      "Intro before list",
      "- item one",
      "",
      "- item two",
      "",
      "````md",
      "```ts",
      "const inner = 1;",
      "```",
      "````",
      "",
      "| Col A | Col B |",
      "| :--- | ---: |",
      "| x | 42 |",
      "",
      "```html",
      "<!-- comment inside code fence stays split -->",
      "<div>ok</div>",
      "```",
      "",
      "Final paragraph.",
    ].join("\n")

    const { rootA: a, rootB: b, hostA: ha, hostB: hb } = mountPair()
    const mid = source.indexOf("Final paragraph.") + 5
    act(() => {
      a.render(
        <Markdown pipeline={pipeline} streaming>
          {source.slice(0, mid)}
        </Markdown>
      )
    })
    const headingBeforeSettle = ha.querySelector("h2")
    const codeBlockBeforeSettle = ha.querySelector('[data-slot="code-block"]')
    const tableBeforeSettle = ha.querySelector("table")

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

    // Settled DOM equals history DOM, AND leading blocks were NOT unmounted/remounted on settle.
    expect(ha.innerHTML).toBe(hb.innerHTML)
    expect(ha.querySelector("h2")).toBe(headingBeforeSettle)
    expect(ha.querySelector('[data-slot="code-block"]')).toBe(codeBlockBeforeSettle)
    expect(ha.querySelector("table")).toBe(tableBeforeSettle)
    // Mid-block loose list stayed in one <ul>.
    expect(ha.querySelectorAll("ul")).toHaveLength(1)
    expect(ha.querySelectorAll("ul > li")).toHaveLength(2)
    // 4-backtick outer fence stayed one code block containing the inner 3-backtick fence,
    // and the HTML comment inside the second fence stayed split cleanly.
    expect(ha.querySelectorAll('[data-slot="code-block"]')).toHaveLength(2)
    expect(ha.querySelector('[data-slot="code-block"]')?.textContent).toContain("const inner = 1;")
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

  it("keeps streaming block splitting active when provider adds remarkPlugins (e.g. PathCapsulesProvider) and matches history DOM on settle", () => {
    const parsedSources: string[] = []
    const customPlugin = () => (_tree: unknown, file: { value?: unknown }) => {
      parsedSources.push(String(file.value ?? ""))
    }
    const providerPlugins = [customPlugin]
    const pipeline: MarkdownPipeline = {
      remarkPlugins: [],
      rehypePlugins: [],
      streamingRehypePlugins: [],
      splitBlocks: true,
    }
    const source = "Block A\n\nBlock B extended"
    const { rootA: a, rootB: b, hostA: ha, hostB: hb } = mountPair()
    // At rest: renders whole document in a single parse.
    act(() => {
      b.render(
        <Markdown pipeline={pipeline} remarkPlugins={providerPlugins}>
          {source}
        </Markdown>
      )
    })
    expect(parsedSources).toEqual([source])
    parsedSources.length = 0

    // While streaming: splits blocks so leading Block A is parsed once and stays mounted on settle.
    act(() => {
      a.render(
        <Markdown pipeline={pipeline} remarkPlugins={providerPlugins} streaming>
          {"Block A\n\nBlock B"}
        </Markdown>
      )
    })
    expect(parsedSources).toEqual(["Block A", "Block B"])
    const firstP = ha.querySelector("p")
    parsedSources.length = 0

    act(() => {
      a.render(
        <Markdown pipeline={pipeline} remarkPlugins={providerPlugins} streaming>
          {source}
        </Markdown>
      )
    })
    expect(parsedSources).toEqual(["Block B extended"])
    parsedSources.length = 0

    act(() => {
      a.render(
        <Markdown pipeline={pipeline} remarkPlugins={providerPlugins} streaming={false}>
          {source}
        </Markdown>
      )
    })
    expect(parsedSources).not.toContain("Block A")
    expect(ha.querySelector("p")).toBe(firstP)
    expect(ha.innerHTML).toBe(hb.innerHTML)
  })

  it("keeps block splitting on the default Markdown surface when caller adds remarkPlugins", () => {
    const seen: string[] = []
    const customPlugin = () => (_tree: unknown, file: { value?: unknown }) => {
      seen.push(String(file.value ?? ""))
    }
    const { rootA: a, hostA: ha } = mountPair()
    act(() => {
      a.render(<Markdown remarkPlugins={[customPlugin]}>{"one\n\ntwo"}</Markdown>)
    })
    expect(seen).toEqual(["one", "two"])
    expect(ha.innerHTML).toContain("<p>one</p><p>two</p>")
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

  it("forwards React 19 callback ref unchanged and invokes its cleanup function on unmount", () => {
    const cleanup = vi.fn()
    const calls: Array<HTMLDivElement | null> = []
    const callbackRef = (node: HTMLDivElement | null) => {
      calls.push(node)
      return cleanup
    }
    const { rootA: a } = mountPair()
    act(() => {
      a.render(<Markdown ref={callbackRef}>{"Hello **world**"}</Markdown>)
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toBeInstanceOf(HTMLDivElement)
    expect(cleanup).not.toHaveBeenCalled()

    act(() => {
      a.unmount()
    })
    rootA = null
    // React 19 invokes the returned cleanup instead of calling the callback ref again with null.
    expect(cleanup).toHaveBeenCalledTimes(1)
    expect(calls).toHaveLength(1)
  })

  it("passes the real hast element as `node` to custom components and highlights visible streaming code blocks", async () => {
    const highlighter = await import("../src/lib/highlighter")
    const highlightSpy = vi.spyOn(highlighter, "highlightCodeOffThread").mockResolvedValue([
      <span key="0" data-hl="">const x = 1</span>,
    ])
    const seenNodes: Array<{ tagName?: string; type?: string; href?: unknown }> = []
    const CustomLink = ({
      node,
      href,
      children,
    }: React.ComponentProps<"a"> & {
      node?: { type?: string; tagName?: string; properties?: Record<string, unknown> }
    }) => {
      seenNodes.push({ tagName: node?.tagName, type: node?.type, href: node?.properties?.href })
      return <a href={href} data-custom-tag={node?.tagName}>{children}</a>
    }
    try {
      const { rootA: a, hostA: ha } = mountPair()
      await act(async () => {
        a.render(
          <Markdown streaming components={{ a: CustomLink }}>
            {"Visit [Penguin](https://penguin.ooo)\n\n```ts\nconst x = 1"}
          </Markdown>
        )
        await Promise.resolve()
      })
      expect(seenNodes.length).toBeGreaterThan(0)
      expect(seenNodes[0]).toEqual({ tagName: "a", type: "element", href: "https://penguin.ooo" })
      expect(ha.querySelector("a")?.getAttribute("data-custom-tag")).toBe("a")
      // Visible code block while streaming MUST be highlighted (matching perf3-opt base).
      expect(highlightSpy).toHaveBeenCalledWith("const x = 1", "typescript")
      expect(ha.querySelector("[data-hl]")?.textContent).toBe("const x = 1")
    } finally {
      highlightSpy.mockRestore()
    }
  })

  it("keeps surviving [data-arrive] span DOM nodes stable when earlier arrivals expire", () => {
    const makeArrivalPlugin = (runs: Array<{ text: string; at?: string }>) => {
      return () => (tree: { children?: Array<{ type: string; tagName?: string; children?: unknown[] }> }) => {
        const p = tree.children?.find((n) => n.type === "element" && n.tagName === "p")
        if (!p) return
        p.children = runs.map((run) =>
          run.at === undefined
            ? { type: "text", value: run.text }
            : {
                type: "element",
                tagName: "span",
                properties: { dataArrive: run.at },
                children: [{ type: "text", value: run.text }],
              }
        )
      }
    }

    const { rootA: a, hostA: ha } = mountPair()
    // 1. Single arrival span child inside <p> (non-array child).
    act(() => {
      a.render(
        <Markdown
          streaming
          blockRehypePlugins={() => [makeArrivalPlugin([{ text: "alpha ", at: "100" }])]}
        >
          {"alpha "}
        </Markdown>
      )
    })
    const alphaNode1 = ha.querySelector('span[data-arrive="100"]')
    expect(alphaNode1).not.toBeNull()

    // 2. Second arrival span joins -> 1-to-2 transition keeps alphaNode1 mounted without remount.
    act(() => {
      a.render(
        <Markdown
          streaming
          blockRehypePlugins={() => [
            makeArrivalPlugin([
              { text: "alpha ", at: "100" },
              { text: "beta", at: "200" },
            ]),
          ]}
        >
          {"alpha beta"}
        </Markdown>
      )
    })
    expect(ha.querySelector('span[data-arrive="100"]')).toBe(alphaNode1)
    const betaNode1 = ha.querySelector('span[data-arrive="200"]')
    expect(betaNode1).not.toBeNull()

    // 3. Oldest arrival ("100") expires into plain text -> betaNode1 keeps exact DOM identity.
    act(() => {
      a.render(
        <Markdown
          streaming
          blockRehypePlugins={() => [
            makeArrivalPlugin([
              { text: "alpha " },
              { text: "beta", at: "200" },
            ]),
          ]}
        >
          {"alpha beta"}
        </Markdown>
      )
    })
    expect(ha.querySelector('span[data-arrive="100"]')).toBeNull()
    expect(ha.querySelector('span[data-arrive="200"]')).toBe(betaNode1)
  })
})

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Markdown } from "../src/components/markdown"
import { diffTexts, parsePatch } from "../src/lib/diff"

const count = (model: ReturnType<typeof diffTexts>, kind: string) =>
  model.hunks.flatMap((h) => h.lines).filter((l) => l.kind === kind).length

describe("diff", () => {
  it("counts a changed line as one removed and one added, with the changed word marked", () => {
    const model = diffTexts('deploy: "allow"\nread: "allow"\n', 'deploy: "ask"\nread: "allow"\n')
    expect(count(model, "del")).toBe(1)
    expect(count(model, "add")).toBe(1)
    const added = model.hunks[0]!.lines.find((l) => l.kind === "add")!
    expect(added.words.length).toBeGreaterThan(0)
    const [start, end] = added.words[0]!
    expect(added.text.slice(start, end)).toContain("ask")
  })

  it("has no hunks for equal texts", () => {
    expect(diffTexts("a\nb\n", "a\nb\n").hunks).toHaveLength(0)
  })

  it("counts every line end where it has to be exact", () => {
    const lines = (before: string, after: string) =>
      diffTexts(before, after, Infinity, true).hunks.flatMap((h) =>
        h.lines.map((line) => [line.kind, line.text])
      )
    expect(lines("a\nb\n", "a\nb\r\n")).toEqual([
      ["context", "a"],
      ["del", "b"],
      ["add", "b\r"],
    ])
    expect(lines("a", "a\n")).toEqual([
      ["context", "a"],
      ["add", ""],
    ])
    expect(lines("", "a\n")).toEqual([
      ["add", "a"],
      ["add", ""],
    ])
    expect(lines("a\n", "a\n")).toEqual([])
    const long = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n")
    expect(lines(long, long.replace("line 20", "line twenty"))).toHaveLength(41)
  })

  it("reads a unified patch", () => {
    const model = parsePatch("@@ -1,2 +1,2 @@\n a\n-b\n+c\n")
    expect(count(model, "del")).toBe(1)
    expect(count(model, "add")).toBe(1)
    expect(model.newSide).toEqual(["a", "c"])
  })
})

describe("Markdown", () => {
  it("keeps the punctuation after a code chip on the chip's line, ASCII and full-width", () => {
    const en = renderToStaticMarkup(<Markdown>{"It runs `pnpm test`. Then `lint`, done"}</Markdown>)
    // A span with a space flows word by word (d3 K1-04); the mark still stays on its last piece.
    expect(en).toContain('<span class="pk-markdown-code-punct"><code data-wrap="true"><span data-code-word="">pnpm</span> <span data-code-word="">test</span></code>.</span> Then')
    expect(en).toContain('<span class="pk-markdown-code-punct"><code>lint</code>,</span> done')
    const zh = renderToStaticMarkup(<Markdown>{"运行 `pnpm test`。然后"}</Markdown>)
    expect(zh).toContain('<span class="pk-markdown-code-punct"><code data-wrap="true"><span data-code-word="">pnpm</span> <span data-code-word="">test</span></code>。</span>然后')
    const plain = renderToStaticMarkup(<Markdown>{"Run `ls` now"}</Markdown>)
    expect(plain).not.toContain("pk-markdown-code-punct")
  })

  it("keeps an opening mark with the chip after it, and both sides in one run", () => {
    const en = renderToStaticMarkup(<Markdown>{"On by default (`preserveScrollOnPrepend`)."}</Markdown>)
    expect(en).toContain('default <span class="pk-markdown-code-punct">(<code>preserveScrollOnPrepend</code>)</span>.')
    const zh = renderToStaticMarkup(<Markdown>{"链接（`href`）会打开"}</Markdown>)
    expect(zh).toContain('链接<span class="pk-markdown-code-punct">（<code>href</code>）</span>会打开')
  })

  it("renders a fence that is still open while streaming as a code block", () => {
    const html = renderToStaticMarkup(<Markdown streaming>{"Text\n\n```ts\nconst a = 1"}</Markdown>)
    expect(html).toContain('data-slot="code-block"')
    expect(html).toContain("const a = 1")
    expect(html).not.toContain("```")
  })

  it("does not show half-typed emphasis markers while streaming", () => {
    const html = renderToStaticMarkup(<Markdown streaming>{"a **bold"}</Markdown>)
    expect(html).not.toContain("**")
  })

  it("turns [n] into a citation when the source exists, and leaves it as text when not", () => {
    const html = renderToStaticMarkup(
      <Markdown citations={[{ url: "https://penguin.ooo", title: "Penguin" }]}>{"Fact.[1] Other.[2]"}</Markdown>
    )
    expect(html).toContain('data-slot="citation-trigger"')
    expect(html).toContain("[2]")
  })

  it("opens external links in a new tab without a referrer", () => {
    const html = renderToStaticMarkup(<Markdown>{"[site](https://example.com)"}</Markdown>)
    expect(html).toMatch(/target="_blank"/)
    expect(html).toMatch(/rel="[^"]*noreferrer/)
  })
})

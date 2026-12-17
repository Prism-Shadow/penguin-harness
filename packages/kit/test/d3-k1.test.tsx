import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Markdown } from "../src/components/markdown"
import { InlineCode } from "../src/components/typography"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

// d3 K1-04: a code token stays one chip; a span with spaces flows with the sentence, breaking only
// at its spaces (each word moves whole, so '--repeat-each' never splits at a hyphen).
describe("inline code", () => {
  it("keeps a token as one atomic chip", () => {
    const html = renderToStaticMarkup(<InlineCode>penguin-kit</InlineCode>)
    expect(html).not.toContain("data-wrap")
    expect(html).toContain("wrap-anywhere")
    expect(html).not.toContain("data-code-word")
  })
  it("lets a span with spaces flow, word by word", () => {
    const html = renderToStaticMarkup(<InlineCode>pnpm test --repeat-each 20</InlineCode>)
    expect(html).toContain('data-wrap="true"')
    expect(html).not.toContain("wrap-anywhere")
    expect(html.match(/data-code-word/g)).toHaveLength(4)
    // The spaces stay text, so a copy reads as typed.
    expect(html.replace(/<[^>]+>/g, "")).toBe("pnpm test --repeat-each 20")
  })
  it("does the same in Markdown", () => {
    const html = renderToStaticMarkup(<Markdown>{"Run `pnpm test e2e/upload.spec.ts --repeat-each 20`, then `penguin-kit`."}</Markdown>)
    expect(html).toMatch(/<code data-wrap="true">/)
    expect(html.match(/data-code-word/g)).toHaveLength(5)
    expect(html).toContain("<code>penguin-kit</code>")
  })
})

// d5 K1-03: a mark glued to a flowing chip ('pnpm test。') stays on the chip's last word. The word
// next to the mark is plain inline text (a character boundary, where no line breaks before a closing
// mark); the words inside the chip still move whole (d3 K1-04) and the pair still lets the chip flow.
describe("a mark after a flowing chip (d5 K1-03)", () => {
  const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")
  const pair = css.slice(css.indexOf(".pk-markdown-code-punct {"), css.indexOf("/* The streaming caret"))
  it("sets the chip's first and last word inline inside a pair", () => {
    expect(pair).toMatch(/& > code\[data-wrap\] > \[data-code-word\]:is\(:first-child, :last-child\) \{\s*@apply inline;/)
  })
  it("keeps the chip flowing and its other words whole", () => {
    expect(pair).toMatch(/& > code\[data-wrap\] \{\s*@apply max-w-none;/)
    expect(css).toMatch(/:not\(pre\) > code:not\(\[data-slot\]\)\[data-wrap\] > \[data-code-word\]\) \{\s*@apply inline-block max-w-full wrap-anywhere;/)
  })
  it("wraps the chip and its mark in one pair", () => {
    const html = renderToStaticMarkup(<Markdown>{"在 `packages/core` 中运行 `pnpm test`。"}</Markdown>)
    expect(html).toMatch(/<span class="pk-markdown-code-punct"><code data-wrap="true">.*<\/code>。<\/span>/)
  })
})

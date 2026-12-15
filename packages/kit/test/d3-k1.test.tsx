import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Markdown } from "../src/components/markdown"
import { InlineCode } from "../src/components/typography"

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

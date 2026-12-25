import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { CodeBlock, CodeBlockContent } from "../src/components/code-block"

const draw = (content: React.ReactElement) => renderToStaticMarkup(<CodeBlock>{content}</CodeBlock>)

it("words that are no code wear the page's font and wrap, and are not told as code", () => {
  const html = draw(<CodeBlockContent prose>Write a note.</CodeBlockContent>)
  expect(html).toContain("font-sans")
  expect(html).not.toContain("font-mono")
  expect(html).toContain('data-wrap="true"')
  expect(html).not.toContain("<code")
})

it("code stays code", () => {
  const html = draw(<CodeBlockContent>pnpm lint</CodeBlockContent>)
  expect(html).toContain("font-mono")
  expect(html).not.toContain("data-wrap=")
  expect(html).toContain("<code")
})

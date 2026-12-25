import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { CodeBlock, CodeBlockContent, CodeBlockLine, CodeBlockMark } from "../src/components/code-block"

it("CodeBlockMark stands in a line of code", () => {
  const html = renderToStaticMarkup(
    <CodeBlock>
      <CodeBlockContent>
        <CodeBlockLine>
          rm <CodeBlockMark>U+202E</CodeBlockMark>
        </CodeBlockLine>
      </CodeBlockContent>
    </CodeBlock>
  )
  expect(html).toMatch(/data-slot="code-block-mark"[^>]*>U\+202E</)
})

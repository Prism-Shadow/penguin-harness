import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import { describe, expect, it } from "vitest"

import { Markdown } from "../src/index"

type Tree = { type: string }

/** What the plugins after the parser get for each block, and what the parser itself makes of its source. */
function trees(source: string, streaming: boolean) {
  let seen: { tree: Tree; source: string }[] = []
  const look = () => (tree: Tree, file: { value: unknown }) => {
    seen.push(JSON.parse(JSON.stringify({ tree, source: String(file.value) })))
  }
  renderToStaticMarkup(
    <Markdown streaming={streaming} remarkPlugins={[look]}>
      {source}
    </Markdown>
  )
  const got = seen
  seen = []
  const math = [remarkMath, { singleDollarTextMath: false }] as [typeof remarkMath, object]
  for (const block of got) ReactMarkdown({ remarkPlugins: [remarkGfm, math, look], children: block.source })
  return { got, real: seen }
}

const BODY = 'const a = "**not bold**"\n\n  indented\n\ttab [1] $$x$$\n``` no close\n# not a heading\n<b>&amp;</b>\n'

const FENCES: Record<string, string> = {
  "being written": "```ts\n" + BODY + "const b",
  "being written, at the end of a line": "```ts\nconst b = 1\n\nconst c = 2",
  closed: "```ts\n" + BODY + "```",
  "closed by a longer line": "```ts\nconst b\n   `````  ",
  "with a title": '```ts title="a.ts" {1,3} &amp; \\*\nconst b',
  "without a language": "```\nconst b",
  tildes: "~~~~js `x`\nconst b\n~~~\n~~~~",
  "an empty first line": "```ts\n\n\nconst b\n\n```",
  "only empty lines": "```ts\n\n\n```",
  "closed at once": "```ts\n```",
  "just begun": "```ts\n",
  "no line yet": "```ts",
  "not a fence": "```a`b\ntext",
  "text after it": "```ts\nconst b\n```\nMore **bold** text",
  "two fences": "```ts\nconst b\n```\n```js\nconst c\n```",
  "a fence in a list": "- one\n\n  ```ts\n  const b\n  ```\n\n- two\n  ```ts\n  const c",
  "a fence in a quote": "> ```ts\n> const b",
  "an indented fence": "  ```ts\n    const b\n  ```",
}

describe("a Markdown block that is one fence", () => {
  for (const [name, source] of Object.entries(FENCES)) {
    it(`gives the parser's own tree: ${name}`, () => {
      for (const streaming of [false, true]) {
        const { got, real } = trees(source, streaming)
        expect(got.map((block) => block.source).join("\n").trimEnd()).toBe(source.trimEnd())
        expect(got).toEqual(real)
      }
    })
  }

  it("gives it for every length of a block being written", () => {
    const source = "```ts\n" + BODY + "```"
    for (let end = 3; end <= source.length; end++) {
      const part = source.slice(0, end).trimEnd()
      const { got, real } = trees(part, true)
      expect(got, JSON.stringify(part.slice(-12))).toEqual(real)
    }
  })

  it("goes through few lines however long the code is", () => {
    let lines = 0
    const count = function (this: unknown) {
      const data = (this as { data(): { fromMarkdownExtensions?: object[] } }).data()
      ;(data.fromMarkdownExtensions ??= []).push({ enter: { lineEnding: () => void lines++ } })
    }
    const html = renderToStaticMarkup(
      <Markdown streaming remarkPlugins={[count]}>
        {"```ts\n" + "harbour.find(crate)\n".repeat(400)}
      </Markdown>
    )
    expect(html.match(/harbour/g)).toHaveLength(400)
    expect(lines).toBeLessThan(5)
  })
})

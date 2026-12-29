// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import { describe, expect, it, vi } from "vitest"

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
  "a line separator before a fence": "~~~\n\u2028~~~",
  "a paragraph separator before a fence": "```ts\na\u2029```",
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
        // While it streams, a block's open ends are closed first (repairTail).
        if (!streaming) expect(got.map((block) => block.source).join("\n").trimEnd()).toBe(source.trimEnd())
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

  // Of a fence being written only the new end is looked at (openFence, openSplit): the same must
  // come out as from the whole text, which it is looked at in after another open fence.
  it("goes on from the last text as if it had read all of it", () => {
    const draw = (text: string) => renderToStaticMarkup(<Markdown streaming>{text}</Markdown>)
    const text =
      "Intro\n\n- item\n\n  ```js\n  const a\n\n  ~~~\n  ```\n- next\n\n~~~ts\n" +
      BODY +
      "~~\n ~~~ \n~~~~x\n   ~~~~\nAfter **it**\n\n````\n```\nx\n```\n[a]: b\n````\n\n```\nlast"
    for (let end = 1; end <= text.length; end++) {
      const grown = draw(text.slice(0, end))
      draw("```\nanother\nfence")
      expect(draw(text.slice(0, end)), JSON.stringify(text.slice(Math.max(0, end - 12), end))).toBe(grown)
      draw("```\nanother\nfence")
      draw(text.slice(0, end))
    }
  }, 30_000)

  it("shows and copies the code as it was written", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }))
    const host = document.body.appendChild(document.createElement("div"))
    const root = createRoot(host)
    const lines = () => [...host.querySelectorAll('[data-slot="code-block-line"]')].map((line) => line.textContent)
    const code = BODY.replace(/\n$/, "")
    const shown = code.split("\n").map((line) => line || "\n")
    await act(async () => root.render(<Markdown streaming>{'```ts title="a.ts"\n' + code}</Markdown>))
    const block = host.querySelector('[data-slot="code-block"]')
    expect(lines()).toEqual(shown)
    await act(async () => root.render(<Markdown>{'```ts title="a.ts"\n' + code + "\n```"}</Markdown>))
    expect(lines()).toEqual(shown)
    expect(host.querySelector('[data-slot="code-block"]'), "the block stays the same one").toBe(block)
    expect(host.querySelector('[data-slot="code-block-title"]')?.textContent).toBe("ts")
    await act(async () => host.querySelector<HTMLElement>('[data-slot="code-block-copy-button"]')!.click())
    expect(writeText).toHaveBeenCalledWith(code)
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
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

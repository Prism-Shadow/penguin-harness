import assert from "node:assert/strict"
import { test } from "node:test"

import { mdxToMarkdown } from "./agent-docs.mjs"

// An example's source reaches the Markdown as written: the prose passes (dropping JSX tags, smart
// quotes) must not touch it.
test("an example's source keeps its elements and straight quotes", () => {
  const md = mdxToMarkdown('Say "hi".\n\n<ComponentPreview name="button-demo" />\n')
  assert.match(md, /Say “hi”\./)
  assert.match(md, /```tsx title="button-demo\.tsx"/)
  assert.match(md, /import \{ Button \} from "@prismshadow\/penguin-kit"/)
  assert.match(md, /<Button variant="outline">/)
  assert.doesNotMatch(md, /\u0000/)
})

test("{{origin}} in a fence becomes the site's URL", () => {
  const md = mdxToMarkdown("```text\nRead {{origin}}/llms.txt.\n```\n", { origin: "https://example.test" })
  assert.match(md, /Read https:\/\/example\.test\/llms\.txt\./)
})

test("a tag in a code span stays, one in prose goes", () => {
  const md = mdxToMarkdown("Put `<Toaster />` in ``a ` <Fold>`` and <Mark>read</Mark> on: `<KitProvider strings={{ a: 1 }}>`.\n")
  assert.equal(md, "Put `<Toaster />` in ``a ` <Fold>`` and read on: `<KitProvider strings={{ a: 1 }}>`.")
})

test("left-out code leaves no heading without a text", () => {
  const page = 'Text.\n\n## Code\n\n<PatternCode example="button-demo" />\n'
  assert.equal(mdxToMarkdown(page, { examples: "omit" }), "Text.")
  assert.match(mdxToMarkdown(page), /^Text\.\n\n## Code\n\n```tsx title="button-demo\.tsx"/)
})

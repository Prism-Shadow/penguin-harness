import assert from "node:assert/strict"
import fs from "node:fs"
import { test } from "node:test"

// A name in the row under the message box with no step to go at keeps its width: at 390 px with the
// largest text the button after it ended outside the page.
const blocks = new URL("../../src/blocks/", import.meta.url)
const rows = fs.readdirSync(blocks).flatMap((name) => {
  const source = fs.readFileSync(new URL(name, blocks), "utf8")
  return [...source.matchAll(/<PromptInputDetails>([\s\S]*?)<\/PromptInputDetails>/g)].map(([, row]) => [name, row])
})

test("each name beside an icon in the row under the message box can give way", () => {
  assert.ok(rows.length > 0)
  for (const [name, row] of rows) {
    const named = [...row.matchAll(/<\w+Icon aria-hidden \/>\s*(<span[^>]*>)/g)].map(([, span]) => span)
    assert.ok(named.length > 0, name)
    for (const span of named) assert.match(span, /data-leave="\d"/, `${name}: ${span}`)
  }
})

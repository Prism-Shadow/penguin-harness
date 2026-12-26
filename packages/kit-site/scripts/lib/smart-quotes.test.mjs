// node --test scripts/lib/smart-quotes.test.mjs (part of the site's `test` script)
import assert from "node:assert/strict"
import { test } from "node:test"
import { smartQuotes, smartQuotesFrontmatter, smartQuotesMarkdown } from "./smart-quotes.mjs"

test("double quotes open and close around words", () => {
  assert.equal(smartQuotes('Click "Allow" to go on.'), "Click “Allow” to go on.")
})

test("a quote after a dash opens before a word", () => {
  assert.equal(smartQuotes('a pause—"wait"'), "a pause—“wait”")
  assert.equal(smartQuotes('range 1–"n"'), "range 1–“n”")
})

test("a quote after a dash closes before punctuation, a space or the end", () => {
  assert.equal(smartQuotes('The percentage reads "–".'), "The percentage reads “–”.")
  assert.equal(smartQuotes('An empty cell is "-", never blank.'), "An empty cell is “-”, never blank.")
  assert.equal(smartQuotes('It shows "—" here'), "It shows “—” here")
  assert.equal(smartQuotes('It shows "—"'), "It shows “—”")
})

test("apostrophes and single quotes", () => {
  assert.equal(smartQuotes("the agent's run"), "the agent’s run")
  assert.equal(smartQuotes("say 'yes' or '–'."), "say ‘yes’ or ‘–’.")
})

test("an ellipsis becomes one character", () => {
  assert.equal(smartQuotes("Loading..."), "Loading…")
})

test("Chinese text is left alone", () => {
  assert.equal(smartQuotes('显示 "–"。'), '显示 "–"。')
})

test("Markdown keeps code spans and link targets", () => {
  assert.equal(smartQuotesMarkdown('Pass `"a"` and read "–".'), 'Pass `"a"` and read “–”.')
  assert.equal(smartQuotesMarkdown('See ["it"](/a"b).'), 'See [“it”](/a"b).')
})

test("front matter keeps its quoting", () => {
  assert.equal(smartQuotesFrontmatter("description: It's done."), "description: It’s done.")
  assert.equal(smartQuotesFrontmatter('description: "It shows \'–\'."'), "description: \"It shows ‘–’.\"")
})

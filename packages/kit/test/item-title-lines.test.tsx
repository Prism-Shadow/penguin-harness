/** An Item's title: cut after one line, or after two where it is a sentence. */
import { expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { ItemTitle } from "../src"

it("cuts a title after one line, and after two from the start of the line when asked to", () => {
  expect(renderToStaticMarkup(<ItemTitle>A name</ItemTitle>)).toMatch(/<span class="[^"]*\btruncate\b[^"]*">A name</)
  const sentence = renderToStaticMarkup(<ItemTitle lines={2}>A sentence</ItemTitle>)
  expect(sentence).toMatch(/<span class="[^"]*\bline-clamp-2\b[^"]*\btext-start\b[^"]*">A sentence</)
  expect(sentence).not.toMatch(/\btruncate\b/)
})

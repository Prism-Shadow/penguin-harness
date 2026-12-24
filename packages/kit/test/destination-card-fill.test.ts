/**
 * What a destination card costs under the pointer (style-penguin.css). A custom property set on the
 * card is handed to every element of its icon's drawing, which is then restyled with it; and a fill
 * or a shadow that fades is painted again in each frame, for every card a scroll moves past the
 * pointer. So the card holds still, and its icon answers with opacity and scale alone.
 */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")
const rules = [...css.matchAll(/^ {2}((?:[^\n]*,\n {2})*[^\n]*\.pk-destination-card(?!-title|-badge)[^\n]*) \{\n([\s\S]*?)\n {2}\}/gm)]

it("answers the pointer with opacity and scale alone, and restyles nothing in a card", () => {
  const selectors = rules.map(([, selector]) => selector).join()
  expect(selectors).toContain(":hover")
  expect(selectors).toContain(".pk-destination-card-icon")
  expect(selectors).toContain(".pk-app-icon::before")
  for (const [, selector, body] of rules) {
    expect(body, selector).not.toMatch(/^\s*--/m)
    const moves = body!.match(/transition: ([^;]*)/)?.[1] ?? ""
    for (const move of moves.split(/, (?=[a-z])/).filter(Boolean)) expect(move, selector).toMatch(/^(opacity|scale) /)
    if (selector!.includes(":hover")) expect(body, selector).not.toMatch(/background|shadow|outline/)
  }
})

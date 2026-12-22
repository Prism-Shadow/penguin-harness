/**
 * What a destination card costs under the pointer (style-penguin.css). A custom property set on the
 * card is handed to every element of its icon's drawing, which is then restyled with it; and a fill
 * that fades is painted again in each frame, for every card a scroll moves past the pointer.
 */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")
const rules = [...css.matchAll(/^ {2}(.*\.pk-destination-card(?!-).*) \{\n([\s\S]*?)\n {2}\}/gm)]

it("a card under the pointer changes its own fill at once, and restyles nothing in it", () => {
  expect(rules.map(([, selector]) => selector).join()).toContain(":hover")
  for (const [, selector, body] of rules) {
    expect(body, selector).not.toMatch(/^\s*--/m)
    expect(body, selector).not.toMatch(/transition:[^;]*background/)
  }
})

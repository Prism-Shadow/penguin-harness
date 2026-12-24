/**
 * A sidebar row answers while it is held down. Hover and pressed weigh the same in the cascade, so
 * the later one wins: a variant that fills its hover again, after the rows' own pressed wash, takes
 * the wash away from every row of that variant, and nothing answers a press until it is released.
 */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")
const recipes = [...css.matchAll(/^ {2}(\.pk-sidebar-menu-(?:sub-)?button(?:-variant-\w+)?) \{\n([\s\S]*?)\n {2}\}/gm)]

it("a sidebar row that fills on hover has a pressed fill after it", () => {
  const fills = recipes.filter(([, , body]) => /(?:^|[\s:])hover:(?:[\w-]+:)*bg-/.test(body!))
  expect(fills.map(([, name]) => name)).toContain(".pk-sidebar-menu-button")
  for (const [, name, body] of fills) expect(body, name).toMatch(/\sactive:bg-/)
})

it("a sidebar row keeps its fill while the menu it opened is there", () => {
  const button = recipes.find(([, name]) => name === ".pk-sidebar-menu-button")
  expect(button?.[2]).toMatch(/\sdata-popup-open:bg-sidebar-accent\s/)
})

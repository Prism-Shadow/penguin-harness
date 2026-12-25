/**
 * The sizes for an icon alone are square: as wide as they are high, whatever scale the bar around
 * them sets. A size that only had a height would be as wide as its icon and its padding.
 */
import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { Toggle } from "../src/index"

const recipes = readFileSync(new URL("../src/styles/style-penguin.css", import.meta.url), "utf8")

it.each(["icon", "icon-sm"] as const)("size=%s is square", (size) => {
  const html = renderToStaticMarkup(<Toggle size={size} aria-label="Star" />)
  const classes = /<button[^>]* class="([^"]*)"/.exec(html)![1]!.split(" ")
  expect(classes).toContain(`pk-toggle-size-${size}`)
  const rule = recipes.split(`.pk-toggle-size-${size} {`)[1]!.split("}")[0]!
  const [width, height] = ["width", "height"].map((side) => rule.match(new RegExp(`^\\s*${side}: (.*);`, "m"))![1])
  expect(width).toBeTruthy()
  expect(height).toBe(width)
})

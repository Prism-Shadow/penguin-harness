/**
 * A row's focus ring is drawn inside the row, and the card cuts what reaches into its corners: the
 * first and the last row have the card's radius there, set after the rule that squares all rows. A
 * footer that is not shown is not the last.
 */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

const css = readFileSync(fileURLToPath(new URL("../src/styles/style-penguin.css", import.meta.url)), "utf8")
const card = css.match(/\.pk-inset-group-content \{[^}]*border-radius: ([^;]+);/)?.[1]
const square = css.search(/\.pk-inset-group-content > \.pk-item \{\s*@apply [^;]*\brounded-none\b/)

it.each([
  [".pk-item:first-child", "start"],
  [".pk-item:nth-last-child(1 of :not([hidden]))", "end"],
])("%s has the card's corners", (row, side) => {
  const at = css.indexOf(`.pk-inset-group-content > ${row},`)
  expect(square).toBeGreaterThan(0)
  expect(at).toBeGreaterThan(square)
  const body = css.slice(at, css.indexOf("}", at))
  expect(card).toBeTruthy()
  for (const end of ["start", "end"]) expect(body).toContain(`border-${side}-${end}-radius: ${card};`)
})

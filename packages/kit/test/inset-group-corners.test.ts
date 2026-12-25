/**
 * A row's focus ring is drawn inside the row, and the card cuts what reaches into its corners: the
 * first and the last row have the card's radius there, set after the rule that squares all rows. A
 * footer that is not shown is not the last. The hairline over the row would lie on the ring, so it is
 * away while the row has the focus. And where a row's own controls stand on a phone.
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

it("a focused row has no hairline over its ring", () => {
  const line = css.indexOf(".pk-inset-group-content > :not(:first-child)::before {")
  const away = css.search(/\.pk-inset-group-content > :is\(:focus-visible, [^{]*::before \{\s*content: none;/)
  expect(line).toBeGreaterThan(0)
  expect(away).toBeGreaterThan(line)
})

it("compact actions stay beside the text on a phone, down to the width large type leaves", () => {
  const phone = css.slice(css.indexOf("@container (width < 28rem)"), css.indexOf("@container (width < 20rem)"))
  const large = css.slice(css.indexOf("@container (width < 20rem)")).slice(0, 700)
  const rows = phone.split("\n").filter((line) => line.includes(".pk-item-actions:") && line.includes(":has("))
  expect(rows.length).toBeGreaterThan(0)
  for (const line of rows) expect(line).toContain(":not([data-compact])")
  expect(large).toMatch(/\.pk-item-actions\[data-compact\] \{\s*flex-basis: 100%;/)
})

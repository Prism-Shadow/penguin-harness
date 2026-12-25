// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { Checkbox } from "../src/components/checkbox"
import { Item } from "../src/components/item"
import { RadioGroup, RadioGroupItem } from "../src/components/radio-group"

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8")
const css = read("../src/styles/style-penguin.css")
/** The rule that dims what is off in a row that is a label. */
const dims = /^ {2}(label\.pk-item \[data-disabled\].*) \{$/m.exec(css)![1]

const dimmed = (row: React.ReactElement) => {
  document.body.innerHTML = renderToStaticMarkup(row)
  return [...document.querySelectorAll(dims)].map((e) => e.getAttribute("data-slot"))
}

it("dims a chosen box that is off once, not its tick again", () => {
  expect(dimmed(<Item render={<label />}><Checkbox disabled defaultChecked /></Item>)).toEqual(["checkbox"])
})

it("dims each dot of a group that is off as a whole", () => {
  const row = (value: string) => <Item render={<label />}><RadioGroupItem value={value} /></Item>
  expect(dimmed(<RadioGroup disabled>{row("a")}{row("b")}</RadioGroup>)).toEqual(["radio-group-item", "radio-group-item"])
})

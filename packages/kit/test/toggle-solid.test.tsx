/**
 * A solid toggle that is on keeps its fill under the pointer. The toggle's shared hover fill is a
 * utility and wins over every recipe, so it may be there only for a toggle that is off: else it
 * puts the light grey under the light text of an item that is on.
 */
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { Toggle, ToggleGroup, ToggleGroupItem } from "../src/index"

it.each([
  ["Toggle", <Toggle variant="solid" defaultPressed>Mon</Toggle>],
  [
    "ToggleGroupItem",
    <ToggleGroup multiple variant="solid" defaultValue={["mon"]}>
      <ToggleGroupItem value="mon">Mon</ToggleGroupItem>
    </ToggleGroup>,
  ],
])("a solid %s that is on takes no hover fill", (_name, element) => {
  const [button] = renderToStaticMarkup(element).match(/<button[^>]*>/)!
  expect(button).toContain('aria-pressed="true"')
  const classes = / class="([^"]*)"/.exec(button)![1]!.replaceAll("&amp;", "&").split(" ")
  expect(classes).toContain("pk-toggle-variant-solid")
  expect(classes.filter((name) => /hover:bg-/.test(name))).toEqual(["not-aria-pressed:hover:bg-muted"])
})

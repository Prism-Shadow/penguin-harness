/**
 * A solid toggle that is on keeps its fill under the pointer. The toggle's shared hover fill is a
 * utility and wins over every recipe, so left in place it would put the light grey under the light
 * text of an item that is on.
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
])("a solid %s takes the hover fill of its own variant, not the shared one", (_name, element) => {
  const [button] = renderToStaticMarkup(element).match(/<button[^>]*>/)!
  expect(button).toContain('aria-pressed="true"')
  expect(button).toContain("hover:bg-(--toggle-hover)")
  expect(button).not.toContain("hover:bg-muted")
})

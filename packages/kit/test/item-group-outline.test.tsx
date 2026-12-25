import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { Item, ItemGroup } from "../src/components/item"

it("a framed ItemGroup stays a list of its Items", () => {
  const html = renderToStaticMarkup(
    <ItemGroup variant="outline" className="max-h-40">
      <Item>a</Item>
    </ItemGroup>
  )
  expect(html).toContain("pk-item-group-variant-outline")
  expect(html).toMatch(/^<div role="list"/)
  expect(html).toContain('role="listitem"')
})

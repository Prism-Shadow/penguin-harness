/** A card of things of one kind is a list to a screen reader; a card of settings is none. */
import { expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { InsetGroupContent, Item } from "../src"

it("makes its Items list items when it is a list, and leaves them alone when it is not", () => {
  const rows = [<Item key="a">A</Item>, <Item key="b" render={<button type="button" />}>B</Item>]
  const list = renderToStaticMarkup(<InsetGroupContent role="list">{rows}</InsetGroupContent>)
  expect(list.match(/role="listitem"/g)).toHaveLength(2)
  expect(list).toMatch(/<div role="listitem"[^>]*><button/)
  expect(renderToStaticMarkup(<InsetGroupContent>{rows}</InsetGroupContent>)).not.toMatch(/listitem/)
})

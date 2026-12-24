import { renderToStaticMarkup } from "react-dom/server"
import { expect, test } from "vitest"

import { FieldSeparator } from "../src"

test("the words of a FieldSeparator stand between two lines and bring no ground of their own", () => {
  const html = renderToStaticMarkup(<FieldSeparator>or</FieldSeparator>)
  expect(html).not.toContain("bg-background")
  expect(html.match(/data-slot="separator"/g)).toHaveLength(2)
  // One divider for a screen reader, not two.
  expect(html.match(/data-slot="separator"[^>]*aria-hidden="true"|aria-hidden="true"[^>]*data-slot="separator"/g)).toHaveLength(1)
})

test("without words it is one line", () => {
  const html = renderToStaticMarkup(<FieldSeparator />)
  expect(html.match(/data-slot="separator"/g)).toHaveLength(1)
})

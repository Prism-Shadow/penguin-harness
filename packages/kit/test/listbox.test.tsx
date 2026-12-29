import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { Input } from "../src/components/input"
import { Listbox, listboxField } from "../src/components/listbox"

it("with nothing to choose it is no listbox: an empty one is invalid", () => {
  expect(renderToStaticMarkup(<Listbox empty aria-label="Models">Nothing found</Listbox>)).not.toMatch(/role=|aria-label/)
})

it("a field says which list it drives and which line is lit", () => {
  const html = renderToStaticMarkup(<Input {...listboxField("models", "models-3")} />)
  expect(html).toMatch(/role="combobox"/)
  expect(html).toMatch(/aria-controls="models"/)
  expect(html).toMatch(/aria-activedescendant="models-3"/)
})

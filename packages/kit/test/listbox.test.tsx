import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { Input } from "../src/components/input"
import { Listbox, listboxField, ListboxLabel, ListboxOption } from "../src/components/listbox"

it("a line says which it is of how many, though the others are not on the page", () => {
  const html = renderToStaticMarkup(
    <Listbox aria-label="Models">
      <ListboxLabel top="0rem" height="1.75rem">
        DeepSeek
      </ListboxLabel>
      <ListboxOption place={120} of={400} selected top="30rem" height="2rem">
        One
      </ListboxOption>
    </Listbox>
  )
  expect(html).toMatch(/^<div data-slot="listbox" role="listbox" aria-label="Models"/)
  expect(html).toMatch(/role="option"[^>]*aria-selected="true" aria-posinset="120" aria-setsize="400"/)
  expect(html).toMatch(/style="top:30rem;height:2rem"/)
  expect(html).toContain('role="presentation"')
})

it("with nothing to choose it is no listbox: an empty one is invalid", () => {
  expect(renderToStaticMarkup(<Listbox empty aria-label="Models">Nothing found</Listbox>)).not.toMatch(/role=|aria-label/)
})

it("a highlight of its own leaves the choice unlit", () => {
  const html = renderToStaticMarkup(<ListboxOption place={1} of={1} selected highlighted={false} />)
  expect(html).not.toContain("data-highlighted=")
  expect(html).not.toContain("aria-selected:bg-highlight")
})

it("a field says which list it drives and which line is lit", () => {
  const html = renderToStaticMarkup(<Input {...listboxField("models", "models-3")} />)
  expect(html).toMatch(/role="combobox"/)
  expect(html).toMatch(/aria-controls="models"/)
  expect(html).toMatch(/aria-activedescendant="models-3"/)
})

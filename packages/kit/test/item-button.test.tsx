import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { ItemButton, ItemContent, ItemGroup, ItemTitle } from "../src/components/item"

it("is one button inside its list item, which never submits a form", () => {
  const out = renderToStaticMarkup(
    <ItemGroup>
      <ItemButton size="sm" className="w-80" aria-expanded={false}>
        <ItemContent>
          <ItemTitle>Fix the sign-in page</ItemTitle>
        </ItemContent>
      </ItemButton>
    </ItemGroup>
  )
  const [, before, button] = /^(.*)(<button[^>]*>)/.exec(out)!
  expect(before).toMatch(/role="listitem"[^>]*>$/)
  expect(button).toContain('type="button"')
  expect(button).toContain('aria-expanded="false"')
  expect(button).toMatch(/class="[^"]*w-80/)
  expect(button).toContain('data-slot="item"')
  // The button takes no role of a list's row.
  expect(button).not.toContain("role=")
})

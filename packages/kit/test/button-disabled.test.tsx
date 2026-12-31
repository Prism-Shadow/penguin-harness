import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Button } from "../src/components/button"

// A button disabled but kept focusable (so its tooltip can say why) carries aria-disabled, not the
// native attribute; it must still look disabled (patterns/disabled-and-read-only, rule 3).
describe("Button disabled but focusable", () => {
  it("keeps its tab stop and the disabled look", () => {
    const html = renderToStaticMarkup(
      <Button disabled focusableWhenDisabled>
        Upload
      </Button>
    )
    expect(html).toContain('aria-disabled="true"')
    expect(html).not.toMatch(/\sdisabled=""/)
    expect(html).toContain("aria-disabled:opacity-50")
  })
})

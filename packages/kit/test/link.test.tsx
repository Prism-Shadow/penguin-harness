import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Link } from "../src/components/link"

describe("Link", () => {
  it("takes the failure's colour only when asked, also as a button", () => {
    expect(renderToStaticMarkup(<Link href="#a">Docs</Link>)).not.toContain("destructive")
    const report = renderToStaticMarkup(
      <Link tone="destructive" render={<button type="button" />}>
        Report
      </Link>
    )
    expect(report).toMatch(/^<button/)
    expect(report).toContain("pk-link-tone-destructive")
    // The prop is ours: it must not reach the element.
    expect(report).not.toContain("tone=")
  })
})

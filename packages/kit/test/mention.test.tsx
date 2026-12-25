import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Mention } from "../src/components/mention"

const html = (node: React.ReactElement) => renderToStaticMarkup(node)

describe("Mention", () => {
  it("is a span in the sentence that says which kind it is", () => {
    expect(html(<Mention>@Ada</Mention>)).toMatch(/^<span[^>]*data-slot="mention"[^>]*>@Ada<\/span>$/)
    expect(html(<Mention variant="you">@Ada</Mention>)).toContain('data-variant="you"')
  })

  it("takes no width behind a text box, whose lines have to break at the same places", () => {
    const className = /class="([^"]*)"/.exec(html(<Mention variant="backdrop">@Ada</Mention>))![1]!
    expect(className).not.toMatch(/(^|\s)(p[xyse]?-|m[xyse]?-|border|font-)/)
  })

  it("keeps what the caller sets", () => {
    const out = html(<Mention data-token="agent:ada" className="me-1" render={<b />}>@Ada</Mention>)
    expect(out).toMatch(/^<b/)
    expect(out).toContain('data-token="agent:ada"')
    expect(out).toContain("me-1")
  })
})

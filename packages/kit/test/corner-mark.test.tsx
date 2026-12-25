import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { CornerCount, CornerDot, CornerMark, cappedCount } from "../src/components/corner-mark"
import { StatusIcon } from "../src/components/status"

describe("corner marks", () => {
  it("say nothing to a screen reader: what wears them does", () => {
    for (const mark of [<CornerCount count={3} />, <CornerDot />, <CornerMark><StatusIcon status="pending" /></CornerMark>])
      expect(renderToStaticMarkup(mark)).toMatch(/^<span aria-hidden="true"/)
  })

  it("show a count in full up to the most there is room for", () => {
    expect(renderToStaticMarkup(<CornerCount count={9} max={9} />)).toContain(">9<")
    expect(renderToStaticMarkup(<CornerCount count={10} max={9} />)).toContain(">9+<")
    expect(cappedCount(100)).toBe("99+")
  })

  it("start a count at the icon's corner, so that a longer one grows away from the icon", () => {
    const html = renderToStaticMarkup(<CornerCount count={120} />)
    expect(html).toContain("start-[calc(50%+var(--spacing))]")
    expect(html).not.toMatch(/[ "]-?end-/)
  })

  it("sit in the corner that is asked for", () => {
    expect(renderToStaticMarkup(<CornerMark corner="bottom-start" />)).toMatch(/start-0 bottom-0/)
  })
})

it("on a folded row, a mark and a dot stand at the icon's height, inside the row's corner", () => {
  for (const html of [renderToStaticMarkup(<CornerMark on="row" />), renderToStaticMarkup(<CornerDot on="row" />)]) {
    expect(html).toContain("top-[calc(50%-var(--spacing)*2.75)]")
    expect(html).not.toContain("top-0 ")
  }
})

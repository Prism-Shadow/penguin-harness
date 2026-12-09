import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Calendar } from "../src/components/calendar"
import { KitProvider } from "../src/components/kit-provider"

// date-fns zhCN captions read 「2026年12月」. The glossary wants a half-width space between
// Chinese and digits, so the kit formats the caption and the month dropdown itself (V3R3-ca-001).
const month = new Date(2026, 11, 1)

function zh(node: React.ReactNode) {
  return renderToStaticMarkup(<KitProvider locale="zh">{node}</KitProvider>)
}

describe("Calendar in zh", () => {
  it("spaces the caption between Chinese and digits", () => {
    const html = zh(<Calendar defaultMonth={month} />)
    // The visible caption; aria-labels keep date-fns' own wording.
    expect(html).toMatch(/rdp-caption_label"[^>]*>2026 年 12 月</)
    expect(html).not.toMatch(/>2026年12月</)
  })

  it("spaces the month and year dropdown options", () => {
    const html = zh(<Calendar defaultMonth={month} captionLayout="dropdown" />)
    expect(html).toContain(">12 月<")
    expect(html).toContain(">2026 年<")
    expect(html).not.toMatch(/>\d+月</)
  })

  it("leaves English captions alone", () => {
    const html = renderToStaticMarkup(<Calendar defaultMonth={month} />)
    expect(html).toContain("December 2026")
  })
})

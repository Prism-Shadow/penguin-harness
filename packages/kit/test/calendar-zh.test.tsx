import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Calendar, calendarDayLabel } from "../src/components/calendar"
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
})

// A custom day button (the cost under each day) adds its content to the day's name in the page's
// language, after the date and before "selected" (V3R5-ca-004).
describe("calendarDayLabel", () => {
  const day = new Date(2026, 11, 8)

  it("names the day in Chinese with full-width commas", () => {
    expect(calendarDayLabel("zh", day, { today: true, selected: true }, "$4")).toBe("今天，2026年12月8日 星期二，$4，已选择")
  })
})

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

// A custom day button (the cost under each day) adds its content to the day's name in the page's
// language, after the date and before "selected" (V3R5-ca-004).
describe("calendarDayLabel", () => {
  const day = new Date(2026, 11, 8)

  it("names the day in English, with the detail before selected", () => {
    expect(calendarDayLabel("en", day, { today: true, selected: true }, "$4")).toBe(
      "Today, Tuesday, December 8, 2026, $4, selected"
    )
    expect(calendarDayLabel("en", day, {})).toBe("Tuesday, December 8, 2026")
  })

  it("names the day in Chinese with full-width commas", () => {
    expect(calendarDayLabel("zh", day, { today: true, selected: true }, "$4")).toBe("今天，2026年12月8日 星期二，$4，已选择")
  })

  it("is the label the zh Calendar gives its own days", () => {
    const html = zh(<Calendar mode="single" defaultMonth={month} selected={day} />)
    expect(html).toContain(`aria-label="${calendarDayLabel("zh", day, { selected: true })}"`)
  })
})

// Fields and pickers fixes from review round d2 (package K4).
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { DatePicker } from "../src/components/date-picker"
import { ModelSelector, ModelSelectorTrigger } from "../src/components/model-selector"
import { formatDateRange } from "../src/lib/date-time"

describe("formatDateRange", () => {
  const d = (y: number, m: number, day: number) => new Date(y, m - 1, day)
  // ICU sets the dash between thin spaces; compare with plain spaces.
  const en = (from: Date, to: Date) => formatDateRange(from, to, "en-US").replace(/\s/g, " ")

  it("writes the shared year and month once in English", () => {
    expect(en(d(2026, 6, 24), d(2026, 6, 30))).toBe("Jun 24 – 30, 2026")
    expect(en(d(2026, 6, 30), d(2026, 7, 7))).toBe("Jun 30 – Jul 7, 2026")
  })

  it("writes the shared year and month once in Chinese", () => {
    expect(formatDateRange(d(2026, 6, 24), d(2026, 6, 30), "zh-CN")).toBe("2026 年 6 月 24 日至 30 日")
    expect(formatDateRange(d(2026, 6, 30), d(2026, 7, 7), "zh-CN")).toBe("2026 年 6 月 30 日至 7 月 7 日")
    expect(formatDateRange(d(2025, 12, 30), d(2026, 1, 7), "zh-CN")).toBe("2025 年 12 月 30 日至 2026 年 1 月 7 日")
  })

  it("writes one day once", () => {
    expect(formatDateRange(d(2026, 6, 24), d(2026, 6, 24), "zh-CN")).toBe("2026 年 6 月 24 日")
  })
})

describe("DatePicker", () => {
  it("shows a range with its shared parts written once", () => {
    const html = renderToStaticMarkup(
      <DatePicker mode="range" defaultValue={{ from: "2026-06-24", to: "2026-06-30" }} />
    )
    expect(html.replace(/\s/g, " ")).toContain("Jun 24 – 30, 2026")
  })

  it("takes the toolbar size", () => {
    const html = renderToStaticMarkup(<DatePicker size="sm" />)
    expect(html).toMatch(/data-slot="date-picker-trigger"[^>]*data-size="sm"|data-size="sm"[^>]*data-slot="date-picker-trigger"/)
    expect(html).toContain("pk-button-size-sm")
  })

  it("marks the field size by default", () => {
    const html = renderToStaticMarkup(<DatePicker />)
    expect(html).toContain('data-size="default"')
  })
})

describe("ModelSelectorTrigger", () => {
  it("names its variant, so the outline form field takes the select recipe", () => {
    const html = renderToStaticMarkup(
      <ModelSelector>
        <ModelSelectorTrigger variant="outline" size="default">GPT</ModelSelectorTrigger>
      </ModelSelector>
    )
    expect(html).toContain('data-variant="outline"')
  })
})

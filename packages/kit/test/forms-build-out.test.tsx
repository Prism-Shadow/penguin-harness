import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { DatePicker } from "../src/components/date-picker"
import { acceptsFile } from "../src/components/file-upload"
import { KitProvider } from "../src/components/kit-provider"
import { TagInput } from "../src/components/tag-input"
import { clampValue, dateValue, parseDate, parseDateTime, parseTime } from "../src/lib/date-time"

describe("date-time values", () => {
  it("parses and writes the native input formats", () => {
    expect(dateValue(parseDate("2026-12-09")!)).toBe("2026-12-09")
    expect(parseDate("2026-02-30")).toBeUndefined()
    expect(parseTime("09:05")).toEqual({ hour: 9, minute: 5 })
    expect(parseTime("24:00")).toBeUndefined()
    expect(parseDateTime("2026-12-09T21:45")?.time).toEqual({ hour: 21, minute: 45 })
  })
  it("holds a value inside its bounds as text", () => {
    expect(clampValue("08:00", "09:00", "17:00")).toBe("09:00")
    expect(clampValue("18:00", "09:00", "17:00")).toBe("17:00")
    expect(clampValue("12:00", "09:00", "17:00")).toBe("12:00")
  })
})

describe("FileUpload", () => {
  it("checks a file against accept", () => {
    const png = new File(["x"], "shot.PNG", { type: "image/png" })
    expect(acceptsFile("image/*", png)).toBe(true)
    expect(acceptsFile(".png,.pdf", png)).toBe(true)
    expect(acceptsFile("application/pdf", png)).toBe(false)
    expect(acceptsFile(undefined, png)).toBe(true)
  })
})

describe("rendering", () => {
  it("TagInput names each remove button after its tag, in the provider's language", () => {
    const html = renderToStaticMarkup(
      <KitProvider locale="zh">
        <TagInput defaultValue={["kit"]} />
      </KitProvider>
    )
    expect(html).toContain('aria-label="移除「kit」"')
  })
  it("DatePicker shows its placeholder while empty and posts its value", () => {
    const empty = renderToStaticMarkup(<DatePicker mode="time" />)
    expect(empty).toContain("Pick a time")
    const range = renderToStaticMarkup(
      <DatePicker mode="range" name="period" defaultValue={{ from: "2026-11-01", to: "2026-11-16" }} />
    )
    expect(range).toContain('value="2026-11-01..2026-11-16"')
  })
})

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { Checkbox } from "../src/components/checkbox"
import { hexToHsv, hsvToHex, normalizeHex } from "../src/components/color-picker"
import { DatePicker } from "../src/components/date-picker"
import { acceptsFile, FileUpload, FileUploadOverlay } from "../src/components/file-upload"
import { formatHotkey } from "../src/components/hotkey-input"
import { InputGroup } from "../src/components/input-group"
import { KitProvider } from "../src/components/kit-provider"
import { Segmented, SegmentedItem } from "../src/components/segmented"
import { Separator } from "../src/components/separator"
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

describe("ColorPicker maths", () => {
  it("round-trips hex through HSV", () => {
    for (const hex of ["#000000", "#ffffff", "#3b82f6", "#10b981", "#ef4444"]) {
      expect(hsvToHex(hexToHsv(hex)!)).toBe(hex)
    }
    expect(normalizeHex("ABC")).toBe("#aabbcc")
    expect(normalizeHex("#12")).toBeNull()
  })
})

describe("HotkeyInput", () => {
  it("prints mod as ⌘ on Apple devices and Ctrl elsewhere", () => {
    expect(formatHotkey("mod+shift+k", { apple: true })).toEqual(["⌘", "⇧", "K"])
    expect(formatHotkey("mod+shift+k", { apple: false })).toEqual(["Ctrl", "Shift", "K"])
    expect(formatHotkey("", { apple: false })).toEqual([])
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
  it("Segmented marks only the chosen option checked", () => {
    const html = renderToStaticMarkup(
      <Segmented defaultValue="b" aria-label="Pick">
        <SegmentedItem value="a">A</SegmentedItem>
        <SegmentedItem value="b">B</SegmentedItem>
      </Segmented>
    )
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1)
    expect(html).toContain('data-slot="segmented"')
  })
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

describe("FileUploadOverlay", () => {
  it("renders nothing until files are dragged, unless open says so", () => {
    const closed = renderToStaticMarkup(
      <FileUpload>
        <FileUploadOverlay title="Attach to message" />
      </FileUpload>
    )
    expect(closed).not.toContain("file-upload-overlay")
    // A drag the caller tracks itself: no FileUpload around it.
    const open = renderToStaticMarkup(<FileUploadOverlay open title="Attach to message" />)
    expect(open).toContain('data-slot="file-upload-overlay"')
    expect(open).toContain("Attach to message")
  })

  it("frame puts its icon and label on one line, the veil stacks them", () => {
    const card = (html: string) => /class="([^"]*pk-file-upload-overlay-card[^"]*)"/.exec(html)![1]
    expect(card(renderToStaticMarkup(<FileUploadOverlay open variant="frame" title="src" />))).not.toContain("flex-col")
    expect(card(renderToStaticMarkup(<FileUploadOverlay open title="src" />))).toContain("flex-col")
  })
})

describe("d1 K5 control contracts", () => {
  it("marks a vertical Separator that carries its own height, so it centres on its row", () => {
    const sized = (className?: string, style?: React.CSSProperties) =>
      renderToStaticMarkup(<Separator orientation="vertical" className={className} style={style} />).includes("data-sized")
    expect(sized("h-4")).toBe(true)
    expect(sized("data-[orientation=vertical]:h-4")).toBe(true)
    expect(sized("mx-2 h-[18px]")).toBe(true)
    expect(sized("size-4")).toBe(true)
    expect(sized(undefined, { height: 12 })).toBe(true)
    expect(sized()).toBe(false)
    expect(sized("h-full")).toBe(false)
    expect(sized("mx-2 shrink-0")).toBe(false)
    expect(renderToStaticMarkup(<Separator className="h-4" />)).not.toContain("data-sized")
  })
  it("draws a dash, not a check, in an indeterminate Checkbox", () => {
    const html = renderToStaticMarkup(<Checkbox indeterminate aria-label="Select all" />)
    expect(html).toContain('aria-checked="mixed"')
    expect(html).toContain("data-indeterminate")
    expect(html).toContain('data-slot="checkbox-dash"')
  })
  it("passes the InputGroup size to the recipe", () => {
    expect(renderToStaticMarkup(<InputGroup size="sm" />)).toContain('data-size="sm"')
    expect(renderToStaticMarkup(<InputGroup />)).toContain('data-size="default"')
  })
})

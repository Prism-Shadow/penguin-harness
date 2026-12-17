import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Countdown, ElapsedTime, formatDuration } from "../src/components/elapsed-time"
import { KitProvider } from "../src/components/kit-provider"
import { fileKind } from "../src/components/file-icon"
import { formatTokenCount } from "../src/lib/format"
import { StagedProgress, StagedProgressStage } from "../src/components/staged-progress"
import { Stat } from "../src/components/stat"
import { Stepper, StepperIndicator, StepperItem } from "../src/components/stepper"
import { Status } from "../src/components/status"
import { Toc, TocItem, TocLink, TocList } from "../src/components/toc"

// data display build-out

describe("formatDuration", () => {
  it("shows whole seconds while live and tenths once settled", () => {
    expect(formatDuration(4_560, "short", { live: true })).toBe("4s")
    expect(formatDuration(4_560)).toBe("4.5s")
    expect(formatDuration(65_000)).toBe("1m 05s")
    expect(formatDuration(3_725_000, "clock")).toBe("1:02:05")
    expect(formatDuration(-5)).toBe("0ms")
  })

  it("writes Chinese units in zh", () => {
    expect(formatDuration(412, "short", { locale: "zh" })).toBe("412 毫秒")
    expect(formatDuration(12_340, "short", { locale: "zh" })).toBe("12.3 秒")
    expect(formatDuration(68_000, "short", { locale: "zh" })).toBe("1 分 08 秒")
    expect(formatDuration(3_840_000, "short", { locale: "zh" })).toBe("1 小时 04 分")
    expect(formatDuration(3_725_000, "clock", { locale: "zh" })).toBe("1:02:05")
  })

  it("ElapsedTime takes the KitProvider locale", () => {
    const html = renderToStaticMarkup(
      <KitProvider locale="zh">
        <ElapsedTime startTime={0} endTime={68_000} />
      </KitProvider>
    )
    expect(html).toContain("1 分 08 秒")
  })
})

describe("Countdown", () => {
  it("aligns a clock to the end and a short reading to the start", () => {
    const to = Date.now() + 9_000
    expect(renderToStaticMarkup(<Countdown to={to} />)).toContain("text-end")
    const short = renderToStaticMarkup(<Countdown to={to} format="short" />)
    expect(short).toContain("text-start")
    expect(short).not.toContain("text-end")
  })
})

describe("fileKind", () => {
  it("reads the kind from the name, special files first", () => {
    expect(fileKind("index.tsx")).toBe("code")
    expect(fileKind("pnpm-lock.yaml")).toBe("lock")
    expect(fileKind("README.md")).toBe("markdown")
    expect(fileKind("photo.JPG")).toBe("image")
    expect(fileKind("no-extension")).toBe("file")
  })
})

describe("Stepper", () => {
  it("derives each step's status from value and marks the current one", () => {
    const html = renderToStaticMarkup(
      <Stepper value={1}>
        <StepperItem><StepperIndicator /></StepperItem>
        <StepperItem><StepperIndicator /></StepperItem>
        <StepperItem status="error"><StepperIndicator /></StepperItem>
      </Stepper>
    )
    const statuses = [...html.matchAll(/data-status="(\w+)"/g)].map((m) => m[1])
    expect(statuses).toEqual(["complete", "current", "error"])
    expect(html.match(/aria-current="step"/g)).toHaveLength(1)
    // A separator between steps, none after the last.
    expect(html.match(/data-slot="stepper-separator"/g)).toHaveLength(2)
  })
})

describe("StagedProgress", () => {
  it("weights stages into one value", () => {
    const html = renderToStaticMarkup(
      <StagedProgress value={1} stageValue={0.5} aria-label="Install">
        <StagedProgressStage />
        <StagedProgressStage weight={2} />
        <StagedProgressStage />
      </StagedProgress>
    )
    // (1 + 2 * 0.5) / 4
    expect(html).toContain('aria-valuenow="50"')
  })

  it("leaves the value out while the stage's amount is unknown", () => {
    const html = renderToStaticMarkup(
      <StagedProgress value={0} aria-label="Install">
        <StagedProgressStage />
      </StagedProgress>
    )
    expect(html).not.toContain("aria-valuenow")
  })

  it("keeps a failed stage's fill and marks the stage failed, apart from a stopped one", () => {
    const html = renderToStaticMarkup(
      <StagedProgress value={1} stageValue={0.62} status="failed" aria-label="Install">
        <StagedProgressStage />
        <StagedProgressStage />
        <StagedProgressStage />
      </StagedProgress>
    )
    expect(html).toContain('data-status="failed"')
    expect(html).toContain('data-state="failed"')
    expect(html).toContain("scaleX(0.62)")
    expect(html).not.toContain('data-state="stopped"')
  })
})

describe("formatTokenCount", () => {
  it("writes a count one way in every part and language", () => {
    expect(formatTokenCount(850)).toBe("850")
    expect(formatTokenCount(1_800)).toBe("1.8K")
    expect(formatTokenCount(6_400)).toBe("6.4K")
    expect(formatTokenCount(24_000)).toBe("24K")
    expect(formatTokenCount(61_000)).toBe("61K")
    expect(formatTokenCount(182_400)).toBe("182K")
    expect(formatTokenCount(200_000)).toBe("200K")
    expect(formatTokenCount(1_000_000)).toBe("1M")
    expect(formatTokenCount(4_390_000)).toBe("4.4M")
  })

  it("never rounds up to a thousand of a unit", () => {
    expect(formatTokenCount(999)).toBe("999")
    expect(formatTokenCount(9_960)).toBe("10K")
    expect(formatTokenCount(999_600)).toBe("1M")
  })

  it("reads a missing or negative count as zero", () => {
    expect(formatTokenCount(Number.NaN)).toBe("0")
    expect(formatTokenCount(-5)).toBe("0")
  })
})

describe("Status", () => {
  it("says the state in words by default", () => {
    expect(renderToStaticMarkup(<Status status="error" />)).toContain("Failed")
  })
})

describe("Toc", () => {
  it("marks the controlled section as current", () => {
    const html = renderToStaticMarkup(
      <Toc value="b">
        <TocList>
          <TocItem><TocLink href="#a">A</TocLink></TocItem>
          <TocItem><TocLink href="#b">B</TocLink></TocItem>
        </TocList>
      </Toc>
    )
    expect(html.match(/aria-current="location"/g)).toHaveLength(1)
    expect(html).toMatch(/href="#b"[^>]*aria-current="location"/)
  })
})

describe("Stat", () => {
  // A stat is a size container, which has no intrinsic width: without a floor it collapses to zero
  // in a shrink-to-fit parent and its value draws over the next stat (v3r1-cc-019).
  it("has a minimum width, not min-w-0", () => {
    const html = renderToStaticMarkup(<Stat>x</Stat>)
    expect(html).toContain("min-w-24")
    expect(html).not.toMatch(/class="[^"]*\bmin-w-0\b/)
  })
})

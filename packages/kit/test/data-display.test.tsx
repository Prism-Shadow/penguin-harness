import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { formatDuration } from "../src/components/elapsed-time"
import { formatTokenCount } from "../src/lib/format"
import { StagedProgress, StagedProgressStage } from "../src/components/staged-progress"
import { Stepper, StepperIndicator, StepperItem } from "../src/components/stepper"

// data display build-out

describe("formatDuration", () => {
  it("shows whole seconds while live and tenths once settled", () => {
    expect(formatDuration(4_560, "short", { live: true })).toBe("4s")
    expect(formatDuration(4_560)).toBe("4.5s")
    expect(formatDuration(65_000)).toBe("1m 05s")
    expect(formatDuration(3_725_000, "clock")).toBe("1:02:05")
    expect(formatDuration(-5)).toBe("0ms")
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
})

import { describe, expect, it } from "vitest"
import { formatDuration } from "../src/components/elapsed-time"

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

// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import { CrashBoundary } from "../src/components/crash-boundary"

it("reports a panel crash only on demand and recovers when its key changes", () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const host = document.createElement("div")
  const root = createRoot(host)
  const error = new Error("bad document")
  function Broken(): never {
    throw error
  }
  const report = { label: "Report", onOpen: vi.fn() }
  const props = { title: "Cannot display this file", reloadLabel: "Reload", report }
  vi.spyOn(console, "error").mockImplementation(() => {})
  act(() =>
    root.render(
      <CrashBoundary resetKey="a" {...props}>
        <Broken />
      </CrashBoundary>
    )
  )
  expect(report.onOpen).not.toHaveBeenCalled()
  host.querySelector<HTMLButtonElement>("[data-report-issue]")!.click()
  expect(report.onOpen).toHaveBeenCalledWith(error, expect.stringContaining("Broken"))
  act(() =>
    root.render(
      <CrashBoundary resetKey="b" {...props}>
        Ready
      </CrashBoundary>
    )
  )
  expect(host.textContent).toBe("Ready")
  act(() => root.unmount())
  vi.restoreAllMocks()
})

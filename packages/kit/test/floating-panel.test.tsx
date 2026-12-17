// @vitest-environment jsdom
import { describe, expect, it } from "vitest"

describe("FloatingPanelContent", () => {
  it("portals into the given container", async () => {
    const React = await import("react")
    const { act } = React
    const { createRoot } = await import("react-dom/client")
    const { FloatingPanel, FloatingPanelContent, FloatingPanelTitle } = await import("../src/components/floating-panel")
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const stage = document.createElement("div")
    const host = document.createElement("div")
    document.body.append(stage, host)
    const root = createRoot(host)
    await act(async () => {
      root.render(
        <FloatingPanel defaultOpen>
          <FloatingPanelContent container={stage} className="absolute">
            <FloatingPanelTitle>Side question</FloatingPanelTitle>
          </FloatingPanelContent>
        </FloatingPanel>
      )
    })
    const panel = stage.querySelector("[data-slot=floating-panel-content]")
    expect(panel).not.toBeNull()
    expect(panel!.className).toContain("absolute")
    expect(panel!.className).not.toMatch(/(^|\s)fixed(\s|$)/)
    act(() => root.unmount())
  })
})

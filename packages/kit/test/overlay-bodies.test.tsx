// @vitest-environment jsdom
import { describe, expect, it } from "vitest"

async function mount(node: React.ReactNode) {
  const React = await import("react")
  const { createRoot } = await import("react-dom/client")
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  await React.act(async () => root.render(node))
  return () => React.act(() => root.unmount())
}

describe("overlay bodies and placement", () => {
  it("DialogContent pins its top edge with placement=top and centres by default", async () => {
    const { Dialog, DialogContent, DialogTitle } = await import("../src/components/dialog")
    const unmount = await mount(
      <>
        <Dialog defaultOpen>
          <DialogContent placement="top" id="top">
            <DialogTitle>Add a machine</DialogTitle>
          </DialogContent>
        </Dialog>
      </>
    )
    const top = document.getElementById("top")!
    expect(top.dataset.placement).toBe("top")
    expect(top.className).not.toMatch(/-translate-y-1\/2/)
    unmount()
    const again = await mount(
      <Dialog defaultOpen>
        <DialogContent id="center">
          <DialogTitle>Rename</DialogTitle>
        </DialogContent>
      </Dialog>
    )
    const center = document.getElementById("center")!
    expect(center.dataset.placement).toBe("center")
    expect(center.className).toMatch(/top-1\/2/)
    again()
  })

  it("SheetBody and DrawerBody render their slots", async () => {
    const { Sheet, SheetBody, SheetContent, SheetTitle } = await import("../src/components/sheet")
    const unmount = await mount(
      <Sheet defaultOpen>
        <SheetContent side="bottom">
          <SheetTitle>Sessions</SheetTitle>
          <SheetBody>rows</SheetBody>
        </SheetContent>
      </Sheet>
    )
    expect(document.querySelector("[data-slot=sheet-body]")?.className).toContain("pk-sheet-body")
    unmount()
    const { DrawerBody } = await import("../src/components/drawer")
    const again = await mount(<DrawerBody>form</DrawerBody>)
    expect(document.querySelector("[data-slot=drawer-body]")?.className).toContain("pk-drawer-body")
    again()
  })

  it("FloatingPanel focuses the panel itself on open, not its scroll body", async () => {
    const { FloatingPanel, FloatingPanelBody, FloatingPanelContent, FloatingPanelTitle } = await import(
      "../src/components/floating-panel"
    )
    const unmount = await mount(
      <FloatingPanel defaultOpen>
        <FloatingPanelContent>
          <FloatingPanelTitle>Side question</FloatingPanelTitle>
          <FloatingPanelBody tabIndex={0}>long answer</FloatingPanelBody>
        </FloatingPanelContent>
      </FloatingPanel>
    )
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(document.activeElement?.getAttribute("data-slot")).not.toBe("floating-panel-body")
    unmount()
  })
})

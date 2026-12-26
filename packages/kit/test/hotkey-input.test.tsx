// @vitest-environment jsdom
import { describe, expect, it } from "vitest"

describe("HotkeyInput", () => {
  async function record(init: KeyboardEventInit) {
    const React = await import("react")
    const { act } = React
    const { createRoot } = await import("react-dom/client")
    const { HotkeyInput } = await import("../src/components/hotkey-input")
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    const values: string[] = []
    await act(async () => {
      root.render(<HotkeyInput onValueChange={(v) => values.push(v)} />)
    })
    const box = host.querySelector("button")!
    await act(async () => box.focus())
    await act(async () => {
      box.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }))
    })
    act(() => root.unmount())
    return values
  }

  it("refuses Shift and a letter, which only types a capital", async () => {
    expect(await record({ key: "A", code: "KeyA", shiftKey: true })).toEqual([])
  })

  it("records Ctrl+Shift+K and a bare function key", async () => {
    expect(await record({ key: "K", code: "KeyK", ctrlKey: true, shiftKey: true })).toEqual(["mod+shift+k"])
    expect(await record({ key: "F5", code: "F5" })).toEqual(["f5"])
  })
})

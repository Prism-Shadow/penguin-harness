// @vitest-environment jsdom
import { describe, expect, it } from "vitest"

describe("EditableText", () => {
  it("sizes the box from a copy of the text, so a Chinese title is edited whole", async () => {
    const React = await import("react")
    const { act } = React
    const { createRoot } = await import("react-dom/client")
    const { EditableText } = await import("../src/components/editable-text")
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    const saved: string[] = []
    await act(async () => {
      root.render(<EditableText defaultValue="重构设置表单" onValueChange={(v) => saved.push(v)} />)
    })
    await act(async () => host.querySelector("button")!.click())
    const box = host.querySelector<HTMLInputElement>('[data-slot="editable-text-input"]')!
    const mirror = host.querySelector('[data-slot="editable-text-mirror"]')!
    expect(box.value).toBe("重构设置表单")
    // No character count: the box takes the grid cell the mirror's rendered text sets.
    expect(box.size).toBe(1)
    expect(mirror.textContent).toBe("重构设置表单 ")
    expect(mirror.getAttribute("aria-hidden")).toBe("true")

    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
    await act(async () => {
      setValue.call(box, "重构设置表单与权限规则")
      box.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(mirror.textContent).toBe("重构设置表单与权限规则 ")
    await act(async () => {
      box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })
    expect(saved).toEqual(["重构设置表单与权限规则"])
    expect(host.querySelector('[data-slot="editable-text-mirror"]')).toBeNull()
    act(() => root.unmount())
  })
})

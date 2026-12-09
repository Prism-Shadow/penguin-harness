// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it } from "vitest"

import { KitProvider } from "../src/components/kit-provider"
import { PasswordInput } from "../src/components/password-input"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root | null = null
let host: HTMLDivElement | null = null

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollIntoView ??= () => {}
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function render(node: React.ReactNode) {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
  return host
}

describe("PasswordInput", () => {
  it("reveals and hides the text, naming what a press does", () => {
    const el = render(<PasswordInput id="pw" defaultValue="secret" />)
    const input = el.querySelector("input")!
    const toggle = el.querySelector<HTMLButtonElement>('[data-slot="password-input-toggle"]')!
    expect(input.type).toBe("password")
    expect(input.autocomplete).toBe("current-password")
    expect(toggle.getAttribute("aria-label")).toBe("Show password")
    expect(toggle.getAttribute("aria-controls")).toBe("pw")
    act(() => toggle.click())
    expect(input.type).toBe("text")
    expect(toggle.getAttribute("aria-label")).toBe("Hide password")
  })

  it("follows a controlled visible prop and reports presses", () => {
    const calls: boolean[] = []
    const el = render(
      <KitProvider locale="zh">
        <PasswordInput visible={false} onVisibleChange={(v) => calls.push(v)} />
      </KitProvider>
    )
    const toggle = el.querySelector<HTMLButtonElement>('[data-slot="password-input-toggle"]')!
    act(() => toggle.click())
    expect(calls).toEqual([true])
    expect(el.querySelector("input")!.type).toBe("password")
    expect(toggle.getAttribute("aria-label")).toBe("显示密码")
  })

  it("keeps focus in the field when the eye is pressed with a pointer", () => {
    const el = render(<PasswordInput defaultValue="secret" />)
    const toggle = el.querySelector<HTMLButtonElement>('[data-slot="password-input-toggle"]')!
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true })
    toggle.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
  })
})

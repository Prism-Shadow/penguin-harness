// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { createPortal } from "react-dom"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import { InputGroup, InputGroupAddon, InputGroupInput } from "../src/components/input-group"

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let cleanup: (() => void)[] = []
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn()
})

function mount(node: React.ReactNode) {
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  act(() => root.render(node))
  cleanup.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return host
}

describe("a click on an input group's addon", () => {
  it("never focuses a select's hidden input, and ignores clicks bubbled from a portalled popup", () => {
    const popup = document.createElement("div")
    document.body.append(popup)
    cleanup.push(() => popup.remove())
    const host = mount(
      <InputGroup>
        <textarea data-testid="field" />
        <InputGroupAddon align="block-end">
          <span data-testid="blank">blank</span>
          {/* Base UI Select's hidden input: focusing it hands focus to the trigger with a ring. */}
          <input data-testid="hidden" aria-hidden="true" tabIndex={-1} readOnly />
          {createPortal(<span data-testid="segment" role="radio" aria-checked="false" />, popup)}
        </InputGroupAddon>
      </InputGroup>
    )
    const hidden = host.querySelector<HTMLInputElement>("[data-testid=hidden]")!
    const onFocus = vi.fn()
    hidden.addEventListener("focus", onFocus)
    act(() => popup.querySelector<HTMLElement>("[data-testid=segment]")!.click())
    act(() => host.querySelector<HTMLElement>("[data-testid=blank]")!.click())
    expect(onFocus).not.toHaveBeenCalled()
    expect(document.activeElement).not.toBe(hidden)
  })

  it("still focuses a real field when its addon is clicked", () => {
    const host = mount(
      <InputGroup>
        <InputGroupInput data-testid="field" />
        <InputGroupAddon>
          <span data-testid="icon">icon</span>
        </InputGroupAddon>
      </InputGroup>
    )
    act(() => host.querySelector<HTMLElement>("[data-testid=icon]")!.click())
    expect(document.activeElement).toBe(host.querySelector("[data-testid=field]"))
  })
})

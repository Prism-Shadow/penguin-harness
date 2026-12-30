// @vitest-environment jsdom
import * as React from "react"
import { act } from "react"
import { flushSync } from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { kitStrings } from "../src/components/kit-provider"
import { PromptInput, PromptInputSubmit, PromptInputTextarea } from "../src/components/prompt-input"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

describe("kit strings (F1-api-017)", () => {
  it("has every key in Chinese too", () => {
    expect(Object.keys(kitStrings.zh).sort()).toEqual(Object.keys(kitStrings.en).sort())
  })
})

// F1-api-013: PromptInput's send path (Enter, Shift+Enter, IME, empty text, clearing).
describe("PromptInput", () => {
  let root: Root | null = null
  let host: HTMLDivElement | null = null

  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    // jsdom has no requestSubmit before v22 in some setups; route it through a submit event.
    HTMLFormElement.prototype.requestSubmit ??= function (this: HTMLFormElement) {
      this.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    }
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
    return host.querySelector("textarea")!
  }

  function type(textarea: HTMLTextAreaElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
    act(() => {
      setter.call(textarea, value)
      textarea.dispatchEvent(new Event("input", { bubbles: true }))
    })
  }

  function press(textarea: HTMLTextAreaElement, init: KeyboardEventInit & { keyCode?: number }) {
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init })
    if (init.keyCode) Object.defineProperty(event, "keyCode", { value: init.keyCode })
    act(() => {
      textarea.dispatchEvent(event)
    })
  }

  function composer(onSubmit: (m: { text: string }) => void) {
    return (
      <PromptInput onSubmit={onSubmit}>
        <PromptInputTextarea aria-label="Message" />
        <PromptInputSubmit />
      </PromptInput>
    )
  }

  it("sends on Enter with the text, then clears an uncontrolled textarea", async () => {
    const onSubmit = vi.fn()
    const textarea = render(composer(onSubmit))
    type(textarea, "run the tests")
    press(textarea, {})
    await act(async () => {})
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit.mock.calls[0][0].text).toBe("run the tests")
    expect(textarea.value).toBe("")
  })

  it("does not send on Shift+Enter", () => {
    const onSubmit = vi.fn()
    const textarea = render(composer(onSubmit))
    type(textarea, "line one")
    press(textarea, { shiftKey: true })
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it("does not send on the Enter that confirms an IME composition", () => {
    const onSubmit = vi.fn()
    const textarea = render(composer(onSubmit))
    type(textarea, "你好")
    press(textarea, { isComposing: true })
    press(textarea, { keyCode: 229 })
    expect(onSubmit).not.toHaveBeenCalled()
    expect(textarea.value).toBe("你好")
  })

  it("stops without sending the text, when the page is ready again within the press", () => {
    const onSubmit = vi.fn()
    const onStop = vi.fn()
    function Page() {
      const [running, setRunning] = React.useState(true)
      return (
        <PromptInput onSubmit={onSubmit}>
          <PromptInputTextarea aria-label="Message" />
          <PromptInputSubmit
            status={running ? "streaming" : "ready"}
            // A browser lets React draw before it comes to the click's own action. jsdom doesn't.
            onStop={() => flushSync(() => (onStop(), setRunning(false)))}
          />
        </PromptInput>
      )
    }
    const textarea = render(<Page />)
    type(textarea, "a lighthouse at dusk")
    const button = host!.querySelector<HTMLButtonElement>("[data-slot=prompt-input-submit]")!
    act(() => button.click())
    expect(button.type).toBe("submit")
    expect(onStop).toHaveBeenCalledTimes(1)
    expect(onSubmit).not.toHaveBeenCalled()
    act(() => button.click())
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it("does not send whitespace alone", () => {
    const onSubmit = vi.fn()
    const textarea = render(composer(onSubmit))
    type(textarea, "   ")
    press(textarea, {})
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

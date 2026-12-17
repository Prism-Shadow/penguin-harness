// @vitest-environment jsdom
import fs from "node:fs"
import path from "node:path"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { KitProvider, kitStrings } from "../src/components/kit-provider"
import { PromptInput, PromptInputSubmit, PromptInputTextarea } from "../src/components/prompt-input"
import { QRCode, QRCodeOverlay } from "../src/components/qr-code"
import { Status } from "../src/components/status"

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

describe("kit strings (F1-api-017)", () => {
  const components = path.resolve(__dirname, "../src/components")
  const sources = fs
    .readdirSync(components)
    .filter((f) => f.endsWith(".tsx") && f !== "kit-provider.tsx")
    .map((f) => fs.readFileSync(path.join(components, f), "utf8"))
    .join("\n")

  it("has no key that no component reads", () => {
    // A key is read as `t.key`, `strings.key`, or named as a string ("statusSuccess" in a map).
    const unused = Object.keys(kitStrings.en).filter(
      (k) => !new RegExp(`\\.${k}\\b|["'\`]${k}["'\`]`).test(sources)
    )
    expect(unused).toEqual([])
  })

  it("has every key in Chinese too", () => {
    expect(Object.keys(kitStrings.zh).sort()).toEqual(Object.keys(kitStrings.en).sort())
  })

  it("uses typographic quotes in English (DESIGN.md §Voice)", () => {
    // Every en value is UI text, never code: a straight mark in one reaches the screen.
    const straight = Object.entries(kitStrings.en).filter(([, v]) => /['"]/.test(v))
    expect(straight).toEqual([])
  })

  it("uses one English word per run state", () => {
    expect(kitStrings.en.statusSuccess).toBe(kitStrings.en.toolCompleted)
    expect(kitStrings.en.stepCompleted).toBe(kitStrings.en.toolCompleted)
    expect(kitStrings.en.statusError).toBe(kitStrings.en.toolError)
    expect(kitStrings.zh.statusError).toBe(kitStrings.zh.toolError)
  })

  it("QRCodeOverlay says the code expired when given nothing else, in the kit's language", () => {
    const en = renderToStaticMarkup(
      <QRCode value="https://example.com">
        <QRCodeOverlay />
      </QRCode>
    )
    expect(en).toContain(kitStrings.en.qrCodeExpired)
    const zh = renderToStaticMarkup(
      <KitProvider locale="zh">
        <QRCode value="https://example.com">
          <QRCodeOverlay />
        </QRCode>
      </KitProvider>
    )
    expect(zh).toContain(kitStrings.zh.qrCodeExpired)
    const custom = renderToStaticMarkup(
      <QRCode value="https://example.com">
        <QRCodeOverlay>Refreshing</QRCodeOverlay>
      </QRCode>
    )
    expect(custom).not.toContain(kitStrings.en.qrCodeExpired)
  })

  it("Status success reads Completed", () => {
    expect(renderToStaticMarkup(<Status status="success" />)).toContain("Completed")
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

  it("does not send whitespace alone", () => {
    const onSubmit = vi.fn()
    const textarea = render(composer(onSubmit))
    type(textarea, "   ")
    press(textarea, {})
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

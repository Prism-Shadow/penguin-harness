// @vitest-environment jsdom
import type * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeAll, expect, it } from "vitest"
import { KitProvider } from "../src/components/kit-provider"
import { TagInput } from "../src/components/tag-input"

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

const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }))
  })

it("reaches any tag with ArrowLeft, removes it with Delete and announces it", () => {
  const el = render(<TagInput defaultValue={["frontend", "kit"]} />)
  const input = el.querySelector<HTMLInputElement>("[data-slot=tag-input-input]")!
  act(() => input.focus())
  key(input, "ArrowLeft")
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove kit")
  key(document.activeElement!, "ArrowLeft")
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove frontend")
  key(document.activeElement!, "Delete")
  const tags = [...el.querySelectorAll("[data-slot=tag-input-item]")].map((t) => t.textContent)
  expect(tags).toEqual(["kit"])
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove kit")
  expect(el.querySelector("[role=status]")?.textContent).toBe("Removed frontend")
  key(document.activeElement!, "ArrowRight")
  expect(document.activeElement).toBe(input)
})

it("names each remove button after its tag, in the provider's language", () => {
  const html = renderToStaticMarkup(
    <KitProvider locale="zh">
      <TagInput defaultValue={["kit"]} />
    </KitProvider>
  )
  expect(html).toContain('aria-label="移除「kit」"')
})

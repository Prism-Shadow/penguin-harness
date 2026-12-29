// @vitest-environment jsdom
// Given a text that is changed in place, then Enter keeps the new words, and Escape gives the old ones
// back and tells nobody.
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { EditableText } from "../src/components/editable-text"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
const changed = vi.fn()

beforeEach(async () => {
  changed.mockClear()
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  await act(async () => root.render(<EditableText defaultValue="Plan" onValueChange={changed} aria-label="Title" />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})

async function typeThen(key: string) {
  await act(async () => host.querySelector("button")!.click())
  const input = host.querySelector("input")!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Budget")
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })))
}
const shown = () => host.querySelector('[data-slot="editable-text-preview"]')!.textContent

it("gives the old text back on Escape", async () => {
  await typeThen("Escape")
  expect(shown()).toContain("Plan")
  expect(changed).not.toHaveBeenCalled()
})

it("keeps the new text on Enter", async () => {
  await typeThen("Enter")
  expect(shown()).toContain("Budget")
  expect(changed).toHaveBeenCalledExactlyOnceWith("Budget")
})

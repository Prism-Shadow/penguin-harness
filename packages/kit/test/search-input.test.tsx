// @vitest-environment jsdom
/** SearchInput is an InputGroup under its own slot name: what the group does for its control, it does too. */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, expect, test } from "vitest"

import { SearchInput } from "../src/components/search-input"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
})

test("the field shows its focus ring while the caret is in it", () => {
  const box = document.body.appendChild(document.createElement("div"))
  root = createRoot(box)
  act(() => root!.render(<SearchInput aria-label="Search" />))
  const field = box.querySelector<HTMLElement>("[data-slot=search-input]")!
  const input = field.querySelector("input")!
  act(() => input.focus())
  expect(field.hasAttribute("data-control-focus-visible")).toBe(true)
  act(() => input.blur())
  expect(field.hasAttribute("data-control-focus-visible")).toBe(false)
})
